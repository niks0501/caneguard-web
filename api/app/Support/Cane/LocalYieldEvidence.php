<?php

namespace App\Support\Cane;

use App\Models\FieldHarvestOutcome;
use App\Models\FieldSurvey;

/**
 * Yield evidence from this district's own recorded harvests, for the Settings page.
 *
 * Only weighed harvests (weight ticket or mill record) can suggest a reference yield, and only
 * from fields where no affected area was found. A farmer's own figure is kept in a separate
 * group and never counts toward the suggestion. Nothing is applied automatically: an admin
 * decides, with step-up, and that appends a new reference set.
 */
final class LocalYieldEvidence
{
    /** Weighed harvests from unaffected fields needed before a reference yield is suggested. */
    public const MIN_FOR_SUGGESTION = 10;

    public function __construct(private readonly int $minForSuggestion = self::MIN_FOR_SUGGESTION) {}

    /** @param  array{min: int|float, max: int|float}  $yieldBounds typo guard of the reference yield */
    public function handle(array $yieldBounds): array
    {
        $harvests = FieldHarvestOutcome::query()->get(['source', 'crop_year', 'harvested_tonnes', 'plot_units', 'affected_units']);

        $unaffected = [];
        $affected = [];
        $unclassified = 0;
        $farmer = [];
        $years = [];
        foreach ($harvests as $harvest) {
            $perHectare = $harvest->tonnesPerHectare();
            if ($perHectare === null) {
                continue;
            }
            if (! $harvest->isWeighed()) {
                $farmer[] = $perHectare;

                continue;
            }
            if ($harvest->affected_units === null) {
                $unclassified++;
            } elseif ($harvest->affected_units === 0) {
                $unaffected[] = $perHectare;
                $years[] = $harvest->crop_year;
            } else {
                $affected[] = $perHectare;
            }
        }

        return [
            'weighed' => [
                'unaffected' => self::group($unaffected),
                'affected' => self::group($affected),
                'unclassified' => $unclassified,
            ],
            'farmer_stated' => [
                'harvests' => self::group($farmer),
                'survey_truckloads' => $this->surveyTruckloads(),
            ],
            'suggestion' => $this->suggestion($unaffected, $years, $yieldBounds),
        ];
    }

    /**
     * Farmer-stated t/ha from surveys: truckloads told to the inspector times the truckload size the phone
     * showed (see TruckloadConversion), over the plot. One value per plot lineage, newest survey. A survey
     * whose named version cannot be resolved is counted in `withheld`, never converted with today's size;
     * one with no version is converted with the current size and counted in `approximate`.
     *
     * @return array{n: int, median_t_per_ha: ?float, approximate: int, withheld: int}
     */
    private function surveyTruckloads(): array
    {
        $surveys = FieldSurvey::query()->where('farmer_reported_truckloads', '>', 0)->where('area_sqm', '>', 0)
            ->orderByDesc('id')->get();
        if ($surveys->isEmpty()) {
            return [...self::group([]), 'approximate' => 0, 'withheld' => 0];
        }
        $conversion = new TruckloadConversion(CaneReferenceSet::current());
        $values = [];
        $approximate = 0;
        $withheld = 0;
        foreach ((new ResolveMeasuredGround)->lineages($surveys) as $lineage) {
            $survey = $surveys->firstWhere('id', max($lineage['survey_ids']));
            $converted = $conversion->for($survey->cane_reference_version === null ? null : (int) $survey->cane_reference_version);
            if ($converted['tonnes_per_load'] === null) {
                $withheld++;

                continue;
            }
            if ($lineage['plot_units'] === null) {
                continue;
            }
            $converted['basis'] === TruckloadConversion::APPROXIMATE && $approximate++;
            $values[] = $survey->farmer_reported_truckloads * $converted['tonnes_per_load'] / ($lineage['plot_units'] / EstimateCaneValue::UNITS_PER_HECTARE);
        }

        return [...self::group($values), 'approximate' => $approximate, 'withheld' => $withheld];
    }

    /** @param list<float> $values */
    public static function group(array $values): array
    {
        return ['n' => count($values), 'median_t_per_ha' => self::median($values)];
    }

    /** @param list<float> $values */
    public static function median(array $values): ?float
    {
        if ($values === []) {
            return null;
        }
        sort($values);
        $count = count($values);
        $mid = intdiv($count, 2);
        $median = $count % 2 === 1 ? $values[$mid] : ($values[$mid - 1] + $values[$mid]) / 2;

        return round($median, 4);
    }

    /**
     * @param  list<float>  $unaffected
     * @param  list<int>  $years
     */
    private function suggestion(array $unaffected, array $years, array $yieldBounds): array
    {
        $n = count($unaffected);
        $median = self::median($unaffected);
        $base = ['available' => false, 'minimum' => $this->minForSuggestion, 'n' => $n];
        if ($n < $this->minForSuggestion || $median === null) {
            return $base;
        }
        $value = round($median, 1);
        if ($value < $yieldBounds['min'] || $value > $yieldBounds['max']) {
            return $base;
        }
        $first = min($years);
        $last = max($years);
        $span = $first === $last ? CropYear::label($first) : CropYear::label($first).' to '.CropYear::label($last);

        return [
            ...$base,
            'available' => true,
            'yield_t_per_ha' => $value,
            'source_kind' => 'office_record',
            'source_year' => (int) now('Asia/Manila')->year,
            'citation' => "Median of {$n} weighed harvests (weight tickets and mill records) from fields with no affected area found, crop years {$span}, recorded in CaneGuard.",
            'sample_note' => "{$n} weighed harvests",
        ];
    }
}
