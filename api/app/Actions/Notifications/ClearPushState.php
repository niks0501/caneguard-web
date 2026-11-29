<?php

namespace App\Actions\Notifications;

use App\Models\NotificationDevice;
use App\Models\PendingPush;
use App\Models\User;

final class ClearPushState
{
    /** Remove every registered phone and any push still waiting for this user. */
    public static function devices(User $user): void
    {
        NotificationDevice::query()->where('user_id', $user->getKey())->delete();
        PendingPush::query()->where('user_id', $user->getKey())->delete();
    }
}
