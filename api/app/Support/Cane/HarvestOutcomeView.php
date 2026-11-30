<?php

namespace App\Support\Cane;

use App\Models\FieldHarvestOutcome;

/**
 * Office-facing form of one recorded harvest, with the shortfall against the estimate.
 *
 * Harvested tonnes never change after recording (truckloads were converted with the stored
 * truckload value). The estimate is the recorded plot times the live reference yield, so the
 * shortfall can move when an admin changes the reference; the harvest itself cannot.
 * A negative shortfall means the harvest came in above the estimate.
 */
final class HarvestOutcomeView
{
    public const CAPTION = 'Weather, variety and ratoon age also affect harvest';

    public static function make(FieldHarvestOutcome $outcome, ?CaneReferenceSet $set, ?int $sourceSurveyId = null): array
    {
        $plotHectares = $outcome->plot_units === null || $outcome->plot_units <= 0 ? null : $outcome->plot_units / EstimateCaneValue::UNITS_PER_HECTARE;
        $yield = $set?->yieldTonnesPerHectare();
        $estimated = $plotHectares !== null && $yield !== null && $yield > 0 ? $plotHectares * $yield : null;
        $perHectare = $outcome->tonnesPerHectare();

        return [
            'id' => (int) $outcome->getKey(),
            'field_survey_id' => $sourceSurveyId ?? (int) $outcome->lineage_root_id,
            'lineage_root_id' => (int) $outcome->lineage_root_id,
            'version' => (int) $outcome->version,
            'crop_year' => $outcome->crop_year,
            'crop_year_label' => CropYear::label($outcome->crop_year),
            'tonnes' => round($outcome->harvested_tonnes, 4),
            'tonnes_per_hectare' => $perHectare === null ? null : round($perHectare, 4),
            'entered_unit' => $outcome->entered_unit,
            'entered_amount' => round($outcome->entered_amount, 4),
            'truckload_t' => $outcome->truckload_t === null ? null : round($outcome->truckload_t, 4),
            'harvest_date' => $outcome->harvest_date->format('Y-m-d'),
            'source' => $outcome->source,
            'note' => $outcome->note,
            'plot_hectares' => $plotHectares,
            'estimated_tonnes' => $estimated === null ? null : round($estimated, 4),
            'shortfall_tonnes' => $estimated === null ? null : round($estimated - $outcome->harvested_tonnes, 4),
            'recorded_by' => $outcome->recorder === null ? null : ['name' => $outcome->recorder->name],
            'recorded_at' => $outcome->recorded_at->utc()->format('Y-m-d\TH:i:s.v\Z'),
        ];
    }
}
