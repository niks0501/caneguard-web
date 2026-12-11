<?php

namespace App\Notifications\Push;

use App\Actions\Notifications\NotificationInbox;
use App\Models\FarmerAdvisoryBroadcast;
use App\Models\FarmerInquiry;
use App\Models\NotificationDevice;
use App\Models\Report;
use App\Models\User;
use App\Models\UserNotification;
use App\Notifications\CaseAttentionNotification;
use App\Notifications\FarmerInquiryFollowupNotification;
use App\Notifications\FarmerInquiryReplyNotification;
use App\Notifications\NotificationPreferences;
use App\Notifications\NotificationTaxonomy;
use App\Security\DistrictAccess;
use App\Security\FarmerCaseAccess;
use App\Support\FarmerAccess;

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

    /** At creation for a barangay broadcast: no Report row is involved. */
    public function forNewBroadcast(User $user): bool
    {
        if (! $this->enabled() || ! NotificationTaxonomy::isPushEvent('farmer_broadcast')) {
            return false;
        }
        $category = NotificationTaxonomy::classify('farmer_broadcast')['category'];

        return NotificationPreferences::allowsPush($user, $category)
            && NotificationDevice::query()->where('user_id', $user->getKey())->exists();
    }

    /** Inquiry alerts follow owner access and the farmer notification switch. */
    public function forNewInquiryReply(User $user, string $inquiryUuid): bool
    {
        return $this->enabled()
            && FarmerAccess::notificationsEnabled()
            && FarmerCaseAccess::isEligibleFarmer($user)
            && FarmerInquiry::query()->where('uuid', $inquiryUuid)->where('user_id', $user->getKey())->exists()
            && NotificationPreferences::allowsPush($user, NotificationTaxonomy::classify(FarmerInquiryReplyNotification::EVENT_TYPE)['category'])
            && NotificationDevice::query()->where('user_id', $user->getKey())->exists();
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
        $item = UserNotification::query()
            ->where('notifiable_type', $user->getMorphClass())
            ->where('notifiable_id', $user->getKey())
            ->whereKey($notificationId)
            ->whereNull('read_at')
            ->whereNull('archived_at')
            ->first();
        if ($item === null || ! NotificationTaxonomy::isPushEvent($item->data['event_type'] ?? null)) {
            return null;
        }
        if (! NotificationPreferences::allowsPush($user, (string) $item->category)) {
            return null;
        }
        $eventType = $item->data['event_type'] ?? null;
        if ($eventType === 'farmer_broadcast') {
            $broadcast = FarmerAdvisoryBroadcast::query()
                ->where('uuid', $item->data['broadcast_uuid'] ?? '')
                ->first();

            return $broadcast !== null && $this->mayReceiveBroadcast($user, $broadcast) ? $item : null;
        }
        $scoped = app(NotificationInbox::class)->scoped($user)
            ->whereKey($notificationId)->whereNull('read_at')->whereNull('archived_at')->first();
        if ($scoped === null) {
            return null;
        }
        if (in_array($eventType, [FarmerInquiryReplyNotification::EVENT_TYPE, FarmerInquiryFollowupNotification::EVENT_TYPE], true)) {
            return $this->forNewInquiryReply($user, (string) ($item->data['inquiry_uuid'] ?? '')) ? $item : null;
        }
        $report = Report::query()->where('uuid', $item->data['report_uuid'] ?? '')->first();

        return $report !== null && $this->mayReceive($user, $report, $eventType) ? $item : null;
    }

    private function mayReceiveBroadcast(User $user, FarmerAdvisoryBroadcast $broadcast): bool
    {
        if ($user->role !== User::ROLE_FARMER || ! $user->is_active || $user->email_verified_at === null) {
            return false;
        }
        if ($broadcast->retired_at !== null || $broadcast->expires_at->isPast()) {
            return false;
        }
        if ($broadcast->barangays === null) {
            return true;
        }

        return $user->barangay !== null && in_array($user->barangay, $broadcast->barangays, true);
    }
}
