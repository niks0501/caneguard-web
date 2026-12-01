<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** The district's lead time for the follow-up effectiveness reminder (Beat 2). */
final class FollowUpReminderSettings
{
    public const DEFAULT_LEAD_HOURS = 24;

    public const MIN_LEAD_HOURS = 1;

    public const MAX_LEAD_HOURS = 168;

    public const UNIT_HOURS = 'hours';

    public const UNIT_DAYS = 'days';

    /** Canonical hours the scheduler uses; 24 until an admin sets another value. */
    public static function leadHours(int|string|null $districtId): int
    {
        return (int) (self::row($districtId)?->follow_up_reminder_lead_hours ?? self::DEFAULT_LEAD_HOURS);
    }

    /** @return array{value: int, unit: string, lead_hours: int, is_default: bool} */
    public static function describe(int|string|null $districtId): array
    {
        $row = self::row($districtId);
        $hours = (int) ($row?->follow_up_reminder_lead_hours ?? self::DEFAULT_LEAD_HOURS);
        $custom = $row?->follow_up_reminder_lead_hours !== null;

        return [
            'value' => (int) ($row?->follow_up_reminder_lead_value ?? ($custom ? $hours : 1)),
            'unit' => (string) ($row?->follow_up_reminder_lead_unit ?? ($custom ? self::UNIT_HOURS : self::UNIT_DAYS)),
            'lead_hours' => $hours,
            'is_default' => ! $custom,
        ];
    }

    public static function toHours(int $value, string $unit): int
    {
        return $unit === self::UNIT_DAYS ? $value * 24 : $value;
    }

    private static function row(int|string|null $districtId): ?object
    {
        if ($districtId === null || ! Schema::hasColumn('district_reporting_settings', 'follow_up_reminder_lead_hours')) {
            return null;
        }

        return DB::table('district_reporting_settings')->where('district_id', $districtId)->first();
    }
}
