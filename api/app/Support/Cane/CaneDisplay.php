<?php

namespace App\Support\Cane;

/**
 * Print and export display rules, the same as the web app's: pesos to 3 significant figures,
 * tonnes to 1 decimal (2 below 1 t, "<0.01" for anything smaller but positive). Values are
 * rounded here, at display, and never before they are summed.
 */
final class CaneDisplay
{
    public static function pesos(float $value): string
    {
        return $value == 0.0 ? '₱0' : '₱'.number_format((float) sprintf('%.3g', $value), 0);
    }

    public static function pesoRange(float $low, float $high): string
    {
        return self::pesos($low).' – '.self::pesos($high);
    }

    public static function tonnes(float $tonnes): string
    {
        return match (true) {
            $tonnes == 0.0 => '0 t',
            $tonnes >= 1 => number_format($tonnes, 1).' t',
            $tonnes >= 0.01 => number_format($tonnes, 2).' t',
            default => '<0.01 t',
        };
    }

    /** CSV cell: plain number, no unit or thousands separator. */
    public static function tonnesPlain(float $tonnes): string
    {
        return match (true) {
            $tonnes == 0.0 => '0',
            $tonnes >= 1 => number_format($tonnes, 1, '.', ''),
            $tonnes >= 0.01 => number_format($tonnes, 2, '.', ''),
            default => '<0.01',
        };
    }

    /** CSV cell: "26700 to 33300", or "0" for a measured zero. */
    public static function pesoRangePlain(float $low, float $high): string
    {
        $plain = fn (float $value): string => number_format((float) sprintf('%.3g', $value), 0, '.', '');

        return $high == 0.0 ? '0' : $plain($low).' to '.$plain($high);
    }
}
