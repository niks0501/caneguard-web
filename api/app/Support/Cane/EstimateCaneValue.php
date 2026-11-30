<?php

namespace App\Support\Cane;

/**
 * Pure estimate of cane on a field and the value of cane on its affected ground.
 *
 * Inputs are hectare figures in integer 0.0001 ha units plus a reference set. Nothing else:
 * no model output, no percentages, no database. The result is unrounded; only display rounds.
 *
 * Exposure is the value of cane growing on the measured affected area, the most that is at
 * stake there. It is not a loss.
 */
final class EstimateCaneValue
{
    public const UNITS_PER_HECTARE = 10000.0;

    public const REASON_PLOT_NOT_MEASURED = 'plot_not_measured';

    public const REASON_AFFECTED_NOT_MEASURED = 'affected_not_measured';

    public const REASON_REFERENCE_INCOMPLETE = 'reference_incomplete';

    /**
     * @param  ?int  $plotUnits  whole plot, null when not measured
     * @param  ?int  $affectedUnits  affected ground, null when not measured (a measured zero is 0)
     * @return array{
     *   estimated_yield: array{status: string, reason: ?string, plot_hectares: ?float, tonnes: ?float, truckloads: ?float},
     *   exposure: array{status: string, reason: ?string, affected_hectares: ?float, tonnes: ?float, php_low: ?float, php_high: ?float},
     *   missing_keys: list<string>
     * }
     */
    public function handle(?int $plotUnits, ?int $affectedUnits, CaneReferenceSet $set): array
    {
        $missing = $set->missingKeys();
        $yieldPerHa = $set->yieldTonnesPerHectare();
        $truck = $set->truckloadTonnes();
        $rateLow = $set->ratePerTonneLow();
        $rateHigh = $set->ratePerTonneHigh();

        if ($missing !== []) {
            return [
                'estimated_yield' => $this->noYield(self::REASON_REFERENCE_INCOMPLETE),
                'exposure' => $this->noExposure(self::REASON_REFERENCE_INCOMPLETE),
                'missing_keys' => $missing,
            ];
        }

        if ($plotUnits === null || $plotUnits <= 0) {
            $yield = $this->noYield(self::REASON_PLOT_NOT_MEASURED);
        } else {
            $tonnes = $plotUnits / self::UNITS_PER_HECTARE * $yieldPerHa;
            $yield = [
                'status' => 'estimated',
                'reason' => null,
                'plot_hectares' => $plotUnits / self::UNITS_PER_HECTARE,
                'tonnes' => $tonnes,
                'truckloads' => $tonnes / $truck,
            ];
        }

        if ($affectedUnits === null) {
            $exposure = $this->noExposure(self::REASON_AFFECTED_NOT_MEASURED);
        } else {
            $units = max(0, $plotUnits !== null && $plotUnits > 0 ? min($affectedUnits, $plotUnits) : $affectedUnits);
            $tonnes = $units / self::UNITS_PER_HECTARE * $yieldPerHa;
            $exposure = [
                'status' => 'estimated',
                'reason' => null,
                'affected_hectares' => $units / self::UNITS_PER_HECTARE,
                'tonnes' => $tonnes,
                'php_low' => $tonnes * $rateLow,
                'php_high' => $tonnes * $rateHigh,
            ];
        }

        return ['estimated_yield' => $yield, 'exposure' => $exposure, 'missing_keys' => []];
    }

    private function noYield(string $reason): array
    {
        return ['status' => 'not_estimated', 'reason' => $reason, 'plot_hectares' => null, 'tonnes' => null, 'truckloads' => null];
    }

    private function noExposure(string $reason): array
    {
        return ['status' => 'not_estimated', 'reason' => $reason, 'affected_hectares' => null, 'tonnes' => null, 'php_low' => null, 'php_high' => null];
    }
}
