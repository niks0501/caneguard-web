<?php

namespace App\Notifications\Push;

use App\Jobs\FlushPendingPushes;
use App\Models\PendingPush;
use App\Models\User;
use App\Notifications\NotificationPreferences;
use Carbon\CarbonImmutable;
use Illuminate\Notifications\Notification;

/**
 * Does not call Expo itself: it records the push as pending and schedules a
 * flush. The flush applies the burst window and quiet hours, then sends.
 */
final class ExpoPushChannel
{
    public function send(object $notifiable, Notification $notification): void
    {
        if (! $notifiable instanceof User || ! (bool) config('services.expo.enabled') || ! is_string($notification->id)) {
            return;
        }

        $now = CarbonImmutable::now();
        $quietEnd = NotificationPreferences::quietHoursEnd($notifiable, $now);
        $releaseAt = $quietEnd ?? $now->addSeconds(max(0, (int) config('services.expo.burst_window_seconds')));

        $pending = PendingPush::query()->firstOrCreate(
            ['notification_id' => $notification->id],
            ['user_id' => $notifiable->getKey(), 'held' => $quietEnd !== null, 'release_at' => $releaseAt],
        );
        if (! $pending->wasRecentlyCreated) {
            return;
        }

        FlushPendingPushes::dispatch($notifiable->getKey())->delay($releaseAt)->afterCommit();
    }
}
