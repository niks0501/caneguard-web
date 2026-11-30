<?php

namespace App\Support;

use App\Models\User;
use App\Security\DistrictAccess;

/**
 * What a farmer's Mobile token may do. Farmers never receive an inspector
 * capability: these abilities only reach the farmer's own requests and the
 * advisories the office chose to publish.
 */
final class FarmerAccess
{
    public const ACCOUNT_SECURITY = 'account:security';

    public const INQUIRY = 'farmer:inquiry';

    public const ADVISORY = 'farmer:advisory';

    /** Read the advice and review updates for cases the office linked this farmer to. */
    public const NOTIFICATION = 'farmer:notification';

    public static function inquiriesEnabled(): bool
    {
        return (bool) config('caneguard.farmer.inquiries_enabled');
    }

    public static function advisoriesEnabled(): bool
    {
        return (bool) config('caneguard.farmer.advisories_enabled');
    }

    public static function notificationsEnabled(): bool
    {
        return (bool) config('caneguard.farmer.notifications_enabled');
    }

    /** @return array<int, string> */
    public static function abilities(): array
    {
        return [
            self::ACCOUNT_SECURITY,
            DistrictAccess::DEVICE_WRITE,
            ...(self::inquiriesEnabled() ? [self::INQUIRY] : []),
            ...(self::advisoriesEnabled() ? [self::ADVISORY] : []),
            ...(self::notificationsEnabled() ? [self::NOTIFICATION] : []),
        ];
    }

    /** Feature capabilities reported to the phone, without the security ability every token holds. */
    public static function capabilities(User $user): array
    {
        return $user->role === User::ROLE_FARMER
            ? array_values(array_diff(self::abilities(), [self::ACCOUNT_SECURITY, DistrictAccess::DEVICE_WRITE]))
            : [];
    }
}
