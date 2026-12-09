<?php

namespace App\Notifications\Push;

use App\Jobs\FlushPendingPushes;
use App\Models\NotificationDevice;
use App\Models\PendingPush;
use App\Models\User;
use App\Models\UserNotification;
use App\Notifications\NotificationPreferences;
use App\Notifications\NotificationTaxonomy;
use App\Support\FarmerNotificationCopy;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * Turns a user's due pending pushes into Expo messages: quiet hours hold,
 * a held batch of several becomes one summary, and same-type events inside the
 * burst window become one grouped push. Lock-screen text never carries names,
 * places or free text.
 */
final class PushDispatcher
{
    public const BATCH_SIZE = 100;

    private const PRIORITY_RANK = ['urgent' => 3, 'high' => 2, 'normal' => 1, 'low' => 0];

    public function __construct(private readonly PushEligibility $eligibility) {}

    public function flush(int $userId): void
    {
        $lock = Cache::lock('push-flush:'.$userId, 120);
        if (! $lock->get()) {
            return;
        }

        try {
            $this->flushLocked($userId);
        } finally {
            $lock->release();
        }
    }

    private function flushLocked(int $userId): void
    {
        $due = PendingPush::query()->where('user_id', $userId)->where('release_at', '<=', now())->orderBy('id')->get();
        if ($due->isEmpty()) {
            return;
        }
        $user = User::query()->find($userId);
        if ($user === null) {
            PendingPush::query()->whereKey($due->modelKeys())->delete();

            return;
        }

        // Quiet hours may have started since this was queued, or been changed: hold, never drop.
        $quietEnd = NotificationPreferences::quietHoursEnd($user, CarbonImmutable::now());
        if ($quietEnd !== null) {
            PendingPush::query()->whereKey($due->modelKeys())->update(['held' => true, 'release_at' => $quietEnd]);
            FlushPendingPushes::dispatch($userId)->delay($quietEnd);

            return;
        }

        $items = $due->mapWithKeys(function (PendingPush $row) use ($user): array {
            $item = $this->eligibility->stillDeliverable($user, $row->notification_id);

            return $item === null ? [] : [$row->notification_id => [$item, $row->held]];
        });

        $messages = $items->isEmpty() ? [] : $this->messages($items, $user);
        if ($messages !== []) {
            $this->send($user, $messages);
        }
        PendingPush::query()->whereKey($due->modelKeys())->delete();
    }

    /**
     * @param  Collection<string, array{0: UserNotification, 1: bool}>  $items
     * @return array<int, array<string, mixed>>
     */
    private function messages(Collection $items, User $user): array
    {
        $held = $items->filter(fn (array $pair): bool => $pair[1])->map(fn (array $pair): UserNotification => $pair[0]);
        $rest = $items->filter(fn (array $pair): bool => ! $pair[1] || $held->count() === 1)
            ->map(fn (array $pair): UserNotification => $pair[0]);

        $messages = [];
        if ($held->count() > 1) {
            $messages[] = $this->summary($held, $user);
        }
        foreach ($rest->groupBy(fn (UserNotification $n): string => (string) $n->data['event_type']) as $eventType => $group) {
            $messages[] = $group->count() === 1 ? $this->single($group->first(), $user) : $this->group((string) $eventType, $group, $user);
        }

        return $messages;
    }

    /** @return array<string, mixed> */
    private function single(UserNotification $item, User $user): array
    {
        $eventType = (string) $item->data['event_type'];
        $copy = $user->role === User::ROLE_FARMER
            ? FarmerNotificationCopy::push($eventType, $user, $item->data['reference_code'] ?? null)
            : NotificationTaxonomy::pushCopy($eventType, $item->data['reference_code'] ?? null);
        $data = array_filter([
            'kind' => 'single',
            'type' => $eventType === 'farmer_broadcast' ? 'farmer_broadcast' : null,
            'notification_id' => $item->id,
            'event_type' => $eventType,
            'category' => $item->category,
            'broadcast_uuid' => $item->data['broadcast_uuid'] ?? null,
            'inquiry_uuid' => $item->data['inquiry_uuid'] ?? null,
            'case_uuid' => $item->data['report_uuid'] ?? null,
            'assignment_uuid' => $item->data['assignment_uuid'] ?? null,
            'action_id' => NotificationTaxonomy::primaryActionId($eventType),
        ], fn ($value): bool => $value !== null);

        return $this->message($copy['title'], $copy['body'], $data, (string) $item->category, [$item->priority], (string) $item->group_key);
    }

    /**
     * @param  Collection<int|string, UserNotification>  $group
     * @return array<string, mixed>
     */
    private function group(string $eventType, Collection $group, User $user): array
    {
        $category = (string) $group->first()->category;

        return $this->message(
            'CaneGuard',
            $user->role === User::ROLE_FARMER
                ? FarmerNotificationCopy::pushGroup($eventType, $user, $group->count())
                : NotificationTaxonomy::pushGroupBody($eventType, $group->count()),
            ['kind' => 'group', 'count' => $group->count(), 'event_type' => $eventType, 'category' => $category],
            $category,
            $group->pluck('priority')->all(),
            'event:'.$eventType,
        );
    }

    /**
     * @param  Collection<string, UserNotification>  $held
     * @return array<string, mixed>
     */
    private function summary(Collection $held, User $user): array
    {
        // Most pressing category, so the OS channel matches the most important thing held.
        $category = (string) $held
            ->sortBy(fn (UserNotification $n): int => (int) array_search($n->category, NotificationTaxonomy::CATEGORIES, true))
            ->first()->category;

        return $this->message(
            'CaneGuard',
            $user->role === User::ROLE_FARMER
                ? FarmerNotificationCopy::pushSummary($user, $held->count())
                : $held->count().' updates while you were away',
            ['kind' => 'summary', 'count' => $held->count(), 'category' => $category],
            $category,
            $held->pluck('priority')->all(),
            'summary',
        );
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array<int, ?string>  $priorities
     * @return array<string, mixed>
     */
    private function message(string $title, string $body, array $data, string $category, array $priorities, string $thread): array
    {
        $top = max(array_map(fn (?string $p): int => self::PRIORITY_RANK[$p ?? 'normal'] ?? 1, $priorities));

        return [
            'title' => $title,
            'body' => $body,
            'data' => $data,
            'sound' => 'default',
            'priority' => $top >= self::PRIORITY_RANK['high'] ? 'high' : 'default',
            'channelId' => $category,
            'threadId' => $thread,
        ];
    }

    /** @param  array<int, array<string, mixed>>  $messages */
    private function send(User $user, array $messages): void
    {
        $devices = NotificationDevice::query()->where('user_id', $user->getKey())->get();
        $outbound = [];
        foreach ($messages as $message) {
            foreach ($devices as $device) {
                $outbound[] = [$device, [...$message, 'to' => $device->expo_push_token]];
            }
        }

        foreach (array_chunk($outbound, self::BATCH_SIZE) as $batch) {
            $request = Http::acceptJson()->asJson()->timeout(15);
            $accessToken = config('services.expo.access_token');
            if (is_string($accessToken) && $accessToken !== '') {
                $request = $request->withToken($accessToken);
            }

            // A failed request throws; the pending rows stay and the next flush retries.
            $response = $request->post((string) config('services.expo.url'), array_column($batch, 1))->throw();
            foreach ((array) $response->json('data') as $index => $ticket) {
                if (($ticket['status'] ?? null) !== 'error') {
                    continue;
                }
                /** @var NotificationDevice|null $device */
                $device = $batch[$index][0] ?? null;
                $error = $ticket['details']['error'] ?? 'unknown';
                if ($device !== null && $error === 'DeviceNotRegistered') {
                    $device->delete();
                } else {
                    // Never log the token or the message.
                    Log::warning('Expo push ticket error', ['device_id' => $device?->getKey(), 'error' => $error]);
                }
            }
        }
    }
}
