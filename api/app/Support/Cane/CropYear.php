<?php

namespace App\Support\Cane;

use Carbon\CarbonInterface;

/** SRA crop year: September to August. 2026 means September 2026 to August 2027. */
final class CropYear
{
    public static function forDate(CarbonInterface $date): int
    {
        return $date->month >= 9 ? $date->year : $date->year - 1;
    }

    public static function label(int $cropYear): string
    {
        return $cropYear.'–'.($cropYear + 1);
    }

    public static function startsOn(int $cropYear): string
    {
        return sprintf('%d-09-01', $cropYear);
    }

    public static function endsOn(int $cropYear): string
    {
        return sprintf('%d-08-31', $cropYear + 1);
    }
}
