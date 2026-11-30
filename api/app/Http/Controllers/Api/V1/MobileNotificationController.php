<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Notifications\NotificationInbox;
use App\Actions\Notifications\ScopeNotifications;
use App\Http\Controllers\Controller;
use App\Http\Requests\MobileNotificationMutationRequest;
use App\Http\Requests\MobileNotificationRequest;
use App\Http\Requests\MobileReadAllNotificationsRequest;
use App\Http\Requests\MobileUpdateNotificationRequest;
use App\Http\Resources\MobileNotificationResource;
use App\Models\Report;
use App\Models\User;
use App\Support\MobileFeedVersion;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Notifications\DatabaseNotification;
use Illuminate\Support\Facades\DB;

class MobileNotificationController extends Controller
{
    /** Unread items plus this many days of history are served. */
    public const FEED_WINDOW_DAYS = 60;

    /** Hard ceiling on rows in one feed window, newest first. */
    public const FEED_MAX_ROWS = 500;

    /** `sync.mode`: the phone keeps its snapshot; no rows are sent. */
    public const MODE_UNCHANGED = 'unchanged';

    /** `sync.mode`: a page with more to come; the snapshot is not complete yet. */
    public const MODE_PARTIAL = 'partial';

    /** `sync.mode`: this response completes the window, authoritative even with zero rows. */
    public const MODE_FULL_SNAPSHOT = 'full_snapshot';

    public function __invoke(
        MobileNotificationRequest $request,
    ): AnonymousResourceCollection|JsonResponse {
        $syncBefore = CarbonImmutable::parse(
            $request->validated('sync_before') ?? now(),
        )->utc();
        if ($request->validated('sync_before') === null) {
            // Database timestamps may truncate the instant used for the
            // checkpoint. The ceiling keeps a just-created item in this feed.
            $syncBefore = $syncBefore->addSecond();
        }

        $user = $request->user();
        $window = app(ScopeNotifications::class)->handle($user->notifications(), $user)
            // Archived items leave the window. That changes the digest below,
            // so a phone holding one refreshes and drops it on its next sync.
            ->whereNull('archived_at')
            ->where('created_at', '<=', $syncBefore)
            // Anchored to the pinned checkpoint so every page of one sync
            // sees the same window.
            ->where(function ($query) use ($syncBefore): void {
                $query->whereNull('read_at')
                    ->orWhere('created_at', '>=', $syncBefore->subDays(self::FEED_WINDOW_DAYS));
            });

        // The version covers the whole served window, serialized exactly as the
        // phone receives it, so a new, read or aged-out item moves it.
        $total = (clone $window)->count();
        $truncated = $total > self::FEED_MAX_ROWS;
        $stamp = MobileFeedVersion::digest(
            (clone $window)
                ->orderByDesc('created_at')
                ->orderByDesc('id')
                ->limit(self::FEED_MAX_ROWS)
                ->get()
                ->map(fn ($item): array => (new MobileNotificationResource($item))->resolve($request)),
            ['total' => $total, 'truncated' => $truncated],
        );
        $cursor = $request->validated('cursor');
        if ($cursor !== null && $request->validated('sync_version') !== $stamp['version']) {
            return response()->json([
                'message' => 'The notification window changed during the download. Start the feed again.',
                'code' => 'SYNC_RESTART',
                'sync' => [
                    'before' => $syncBefore->toISOString(),
                    'version' => $stamp['version'],
                    'total' => $total,
                    'truncated' => $truncated,
                    'unchanged' => false,
                ],
            ], 409);
        }

        $unchanged = $cursor === null
            && $request->validated('since') === $stamp['version'];

        $oldest = (clone $window)
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->offset(self::FEED_MAX_ROWS - 1)
            ->limit(1)
            ->first(['id', 'created_at']);
        if ($oldest !== null) {
            $window->where(function ($query) use ($oldest): void {
                $query->where('created_at', '>', $oldest->created_at)
                    ->orWhere(function ($tie) use ($oldest): void {
                        $tie->where('created_at', $oldest->created_at)
                            ->where('id', '>=', $oldest->id);
                    });
            });
        }

        if ($unchanged) {
            $window->whereRaw('1 = 0');
        }

        $items = $window
            ->orderBy('created_at')
            ->orderBy('id')
            ->cursorPaginate((int) ($request->validated('per_page') ?? 100))
            ->withQueryString()
            ->appends([
                'sync_before' => $syncBefore->toISOString(),
                'sync_version' => $stamp['version'],
            ]);

        // Declared explicitly because an authoritative empty window (the last
        // item was archived) has no row to carry the signal.
        $mode = match (true) {
            $unchanged => self::MODE_UNCHANGED,
            $items->hasMorePages() => self::MODE_PARTIAL,
            default => self::MODE_FULL_SNAPSHOT,
        };

        return MobileNotificationResource::collection($items)->additional([
            'sync' => [
                'before' => $syncBefore->toISOString(),
                'version' => $stamp['version'],
                'total' => $total,
                'truncated' => $truncated,
                'unchanged' => $unchanged,
                'mode' => $mode,
            ],
        ]);
    }

    /**
     * Acknowledge one owner-scoped notification. Loads the item through the
     * authenticated user's notifications relation so another account's
     * notification can never be read or acknowledged.
     */
    public function markRead(
        MobileNotificationMutationRequest $request,
        DatabaseNotification $notification,
    ): MobileNotificationResource {
        $user = $request->user();
        $owned = app(ScopeNotifications::class)->handle($user->notifications(), $user)
            ->whereKey($notification->getKey())
            ->firstOrFail();

        $owned->newQuery()->whereKey($owned->getKey())->whereNull('read_at')->update(['read_at' => now()]);

        $this->acknowledgeAdvice($user, $owned->refresh());

        return (new MobileNotificationResource($owned->refresh()))->additional([
            'meta' => [
                'unread_count' => app(ScopeNotifications::class)->handle($user->unreadNotifications(), $user)->whereNull('archived_at')->count(),
            ],
        ]);
    }

    /**
     * Partial, idempotent update of one owner-scoped notification. Reading an
     * advisory is still the Seen event; archiving changes the sync window.
     */
    public function update(
        MobileUpdateNotificationRequest $request,
        NotificationInbox $inbox,
        string $notification,
    ): MobileNotificationResource {
        $user = $request->user();
        $item = $inbox->update(
            $inbox->find($user, $notification),
            $request->has('is_read') ? $request->boolean('is_read') : null,
            $request->has('archived') ? $request->boolean('archived') : null,
        );
        if ($request->has('is_read') && $request->boolean('is_read')) {
            $this->acknowledgeAdvice($user, $item);
        }

        return (new MobileNotificationResource($item))->additional([
            'meta' => ['unread_count' => $inbox->unreadCounts($user)['total']],
        ]);
    }

    /** Acknowledge unread notifications owned by the signed-in inspector. */
    public function markAllAsRead(
        MobileReadAllNotificationsRequest $request,
        NotificationInbox $inbox,
    ): JsonResponse {
        $user = $request->user();
        $markedCount = $inbox->markAllRead(
            $user,
            $request->filled('before') ? CarbonImmutable::parse($request->validated('before')) : null,
            $request->validated('category'),
        );

        $this->acknowledgeAdvice($user);

        return response()->json([
            'data' => [],
            'meta' => [
                'marked_count' => $markedCount,
                'unread_count' => $inbox->unreadCounts($user)['total'],
            ],
        ]);
    }

    /**
     * Seen event: reading an owned advisory notification moves that case's
     * still-delivered advice to acknowledged and stamps the notification's read
     * time. A notification only counts for the selection it announced: a
     * different advisory UUID or an earlier selection generation (the same
     * advisory selected again) acknowledges nothing. Notifications sent before
     * the generation marker existed carry none and their advisory timestamp
     * must be at or after the current selection time.
     * Pass one notification to limit the check to it; otherwise every read
     * advisory notification of the user is considered.
     */
    private function acknowledgeAdvice(User $user, ?DatabaseNotification $only = null): void
    {
        // Inspector-only: the Seen event is the inspector's. A farmer opening advice must
        // never move the inspector's advisory_delivery_state or acknowledgement.
        if ($user->role !== User::ROLE_FIELD_REPORTER) {
            return;
        }

        $data = $only !== null && is_array($only->data) ? $only->data : [];
        if ($only !== null && (($data['event_type'] ?? null) !== 'advisory_available' || empty($data['report_uuid']))) {
            return;
        }

        $query = Report::query()->visibleTo($user)
            ->whereBelongsTo($user, 'reporter')
            ->where('advisory_delivery_state', Report::ADVISORY_DELIVERY_DELIVERED)
            ->with('advisory:id,uuid');
        if ($only !== null) {
            $query->where('reports.uuid', $data['report_uuid']);
        }

        $query->chunkById(100, function ($chunk) use ($user, $only): void {
            $reports = $chunk->keyBy('uuid');
            $seenAt = [];
            $match = function ($candidates) use ($reports, &$seenAt): void {
                foreach ($candidates as $notification) {
                    $data = is_array($notification->data) ? $notification->data : [];
                    $report = $reports->get($data['report_uuid'] ?? null);
                    $legacyTime = $data['advisory']['selected_at'] ?? null;
                    $legacyGeneration = is_string($legacyTime) && CarbonImmutable::hasFormat($legacyTime, 'Y-m-d\TH:i:s.u\Z')
                        ? Report::selectionGeneration(CarbonImmutable::parse($legacyTime))
                        : null;
                    if ($report === null
                        || $notification->read_at === null
                        || ($data['event_type'] ?? null) !== 'advisory_available'
                        || ($data['advisory_uuid'] ?? null) !== $report->advisory?->uuid
                        || (($data['selection_generation'] ?? null) !== null
                            ? $data['selection_generation'] !== Report::selectionGeneration($report->advisory_selected_at)
                            : ($report->advisory_selected_at === null
                                || $legacyGeneration === null
                                || $legacyGeneration < Report::selectionGeneration($report->advisory_selected_at)))
                    ) {
                        continue;
                    }

                    $seenAt[$report->uuid] = isset($seenAt[$report->uuid])
                        ? min($seenAt[$report->uuid], $notification->read_at)
                        : $notification->read_at;
                }
            };

            if ($only !== null) {
                $match([$only]);
            } else {
                $user->notifications()
                    ->where('data->event_type', 'advisory_available')
                    ->whereNotNull('read_at')
                    ->whereIn('data->report_uuid', $reports->keys()->all())
                    ->chunkById(100, $match);
            }

            if ($seenAt === []) {
                return;
            }

            $cases = [];
            $caseBindings = [];
            $conditions = [];
            $conditionBindings = [];
            foreach ($seenAt as $uuid => $readAt) {
                $report = $reports->get($uuid);
                $cases[] = 'WHEN ? THEN ?';
                array_push($caseBindings, $report->getKey(), $readAt->format('Y-m-d H:i:s.u'));
                $selectedAt = $report->getRawOriginal('advisory_selected_at');
                $conditions[] = '(id = ? AND advisory_id = ? AND advisory_selected_at '.($selectedAt === null ? 'IS NULL' : '= ?').')';
                array_push($conditionBindings, $report->getKey(), $report->advisory_id);
                if ($selectedAt !== null) {
                    $conditionBindings[] = $selectedAt;
                }
            }

            DB::update(
                'UPDATE reports SET advisory_delivery_state = ?, advisory_acknowledged_at = CASE id '.implode(' ', $cases).' END, updated_at = ? WHERE advisory_delivery_state = ? AND ('.implode(' OR ', $conditions).')',
                [Report::ADVISORY_DELIVERY_ACKNOWLEDGED, ...$caseBindings, now()->format('Y-m-d H:i:s.v'), Report::ADVISORY_DELIVERY_DELIVERED, ...$conditionBindings],
            );
        }, 'reports.id', 'id');
    }
}
