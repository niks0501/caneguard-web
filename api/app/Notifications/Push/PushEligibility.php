<?php

namespace App\Notifications\Push;

use App\Actions\Notifications\NotificationInbox;
use App\Models\NotificationDevice;
use App\Models\Report;
use App\Models\User;
use App\Models\UserNotification;
use App\Notifications\CaseAttentionNotification;
use App\Notifications\NotificationPreferences;
use App\Notifications\NotificationTaxonomy;
use App\Security\DistrictAccess;
use App\Security\FarmerCaseAccess;

/**
 * One rule for "may this item reach a phone", asked twice: when the item is
 * created and again at send time, because preferences, devices and access can
 * change in between.
 */
final class PushEligibility
{
    public function enabled(): bool
    {
        return (bool) config('services.expo.enabled');
    }

    /** At creation: the same case-access gate the database channel applies. */
    public function forNew(User $user, CaseAttentionNotification $notification): bool
    {
        if (! $this->enabled() || ! NotificationTaxonomy::isPushEvent($notification->eventType)) {
            return false;
        }
        $category = NotificationTaxonomy::classify($notification->eventType)['category'];
        if (! NotificationPreferences::allowsPush($user, $category)
            || ! NotificationDevice::query()->where('user_id', $user->getKey())->exists()) {
            return false;
        }
        $report = Report::query()->where('uuid', $notification->reportUuid)->first();

        return $report !== null && $this->mayReceive($user, $report, $notification->eventType);
    }

    /** Inspector or office access, or a farmer's own gate for the two events a farmer may receive. */
    private function mayReceive(User $user, Report $report, ?string $eventType): bool
    {
        return app(DistrictAccess::class)->report($user, $report, true)
            || FarmerCaseAccess::allowsEvent($user, $report, $eventType);
    }

    /**
     * At send time: the stored item, still visible to this user, unread and
     * not archived, and everything in {@see forNew} still true. Null if not.
     */
    public function stillDeliverable(User $user, string $notificationId): ?UserNotification
    {
        if (! $this->enabled()) {
            return null;
        }
        /** @var UserNotification|null $item */
        $item = app(NotificationInbox::class)->scoped($user)
            ->whereKey($notificationId)->whereNull('read_at')->whereNull('archived_at')->first();
        if ($item === null || ! NotificationTaxonomy::isPushEvent($item->data['event_type'] ?? null)) {
            return null;
        }
        if (! NotificationPreferences::allowsPush($user, (string) $item->category)) {
            return null;
        }
        $report = Report::query()->where('uuid', $item->data['report_uuid'] ?? '')->first();

        return $report !== null && $this->mayReceive($user, $report, $item->data['event_type'] ?? null) ? $item : null;
    }
}
