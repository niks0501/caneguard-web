<?php

namespace App\Support\Cane;

use App\Models\FieldHarvestOutcome;
use App\Models\FieldSurvey;
use App\Models\Report;

/**
 * The `cane_value` block of one case, from its office-confirmed field maps only.
 * A map the phone attached but the office has not confirmed is never used.
 * Shape: api/docs/report-cane-value-v1.md.
 */
final class BuildCaseCaneValue
{
    public const REASON_FIELD_NOT_CONFIRMED = 'field_not_confirmed';

    public const REASON_NO_FIELD_MAP = 'no_field_map';

    public function __construct(
        private readonly ResolveMeasuredGround $ground,
        private readonly EstimateCaneValue $estimate,
    ) {}

    /** Needs `affectedFieldSurveys` loaded; `attachedFieldSurvey` tells waiting from absent. */
    public function handle(Report $report, ?CaneReferenceSet $set = null): array
    {
        $set ??= CaneReferenceSet::current();
        $reference = [
            'version' => $set->version,
            'recorded_at' => $set->recordedAt?->utc()->format('Y-m-d\TH:i:s.v\Z'),
        ];
        $lineages = $this->ground->lineages($report->affectedFieldSurveys);

        if ($lineages === []) {
            $reason = $report->relationLoaded('attachedFieldSurvey') && $report->attachedFieldSurvey !== null
                ? self::REASON_FIELD_NOT_CONFIRMED
                : self::REASON_NO_FIELD_MAP;

            return $this->block([], $this->unavailable($reason), $reference, [], []);
        }

        $plot = 0;
        $plotKnown = true;
        $affected = 0;
        $affectedKnown = true;
        foreach ($lineages as $lineage) {
            $lineage['plot_units'] === null ? $plotKnown = false : $plot += $lineage['plot_units'];
            $lineage['affected_units'] === null ? $affectedKnown = false : $affected += $lineage['affected_units'];
        }
        $result = $this->estimate->handle($plotKnown ? $plot : null, $affectedKnown ? $affected : null, $set);
        $result['estimated_yield'] = $this->rounded($result['estimated_yield']);
        $result['exposure'] = $this->rounded($result['exposure']);

        return $this->block(
            array_map(fn (array $lineage) => $lineage['source_survey_id'], $lineages),
            $result,
            $reference,
            $this->fields($lineages, $report->affectedFieldSurveys, $set),
            $this->harvests($lineages, $set),
        );
    }

    private function unavailable(string $reason): array
    {
        return [
            'estimated_yield' => ['status' => 'not_estimated', 'reason' => $reason, 'plot_hectares' => null, 'tonnes' => null, 'truckloads' => null],
            'exposure' => ['status' => 'not_estimated', 'reason' => $reason, 'affected_hectares' => null, 'tonnes' => null, 'php_low' => null, 'php_high' => null],
            'missing_keys' => [],
        ];
    }

    /**
     * One entry per confirmed plot lineage: where a harvest is recorded, and what the farmer told
     * the inspector the plot usually fills (the newest survey that carries one). The farmer's
     * figure is stated, never weighed, and is shown beside the estimate only.
     *
     * @param  list<array<string, mixed>>  $lineages
     * @param  iterable<FieldSurvey>  $surveys
     * @return list<array<string, mixed>>
     */
    private function fields(array $lineages, iterable $surveys, CaneReferenceSet $set): array
    {
        $byId = collect($surveys)->keyBy(fn ($survey) => (int) $survey->getKey());

        return array_map(function (array $lineage) use ($byId, $set) {
            $stated = collect($lineage['survey_ids'])->sortDesc()
                ->map(fn (int $id) => $byId->get($id))
                ->first(fn ($survey) => $survey !== null && $survey->farmer_reported_truckloads !== null);
            $truckload = $stated === null ? null : $this->truckloadFor($stated->cane_reference_version, $set);

            return [
                'lineage_root_id' => $lineage['lineage_root_id'],
                'field_survey_id' => $lineage['source_survey_id'],
                'plot_hectares' => $lineage['plot_units'] === null ? null : $lineage['plot_units'] / EstimateCaneValue::UNITS_PER_HECTARE,
                'farmer_reported' => $stated === null ? null : [
                    'truckloads' => (int) $stated->farmer_reported_truckloads,
                    'tonnes' => $truckload === null ? null : round($stated->farmer_reported_truckloads * $truckload, 4),
                    'field_survey_id' => (int) $stated->getKey(),
                ],
            ];
        }, $lineages);
    }

    /** The truckload size the phone showed when the farmer answered; the current one for older phones. */
    private function truckloadFor(?int $version, CaneReferenceSet $current): ?float
    {
        $set = $version === null || $version === $current->version ? $current : (CaneReferenceSet::atVersion($version) ?? $current);
        $truck = $set->truckloadTonnes();

        return $truck !== null && $truck > 0 ? $truck : null;
    }

    /**
     * The latest crop year's harvest of each field. A harvest belongs to the field, so every
     * case on that field shows the same one.
     *
     * @param  list<array<string, mixed>>  $lineages
     * @return list<array<string, mixed>>
     */
    private function harvests(array $lineages, CaneReferenceSet $set): array
    {
        $sources = [];
        foreach ($lineages as $lineage) {
            $sources[$lineage['lineage_root_id']] = $lineage['source_survey_id'];
        }
        $rows = FieldHarvestOutcome::query()->with('recorder')->whereIn('lineage_root_id', array_keys($sources))
            ->orderByDesc('crop_year')->orderByDesc('id')->get()->unique('lineage_root_id')->sortBy('lineage_root_id');

        return $rows->map(fn (FieldHarvestOutcome $row) => HarvestOutcomeView::make($row, $set, $sources[$row->lineage_root_id]))->values()->all();
    }

    /**
     * @param  list<int>  $surveyIds
     * @param  list<array<string, mixed>>  $fields
     * @param  list<array<string, mixed>>  $harvests
     */
    private function block(array $surveyIds, array $result, array $reference, array $fields, array $harvests): array
    {
        sort($surveyIds);

        return [
            'area_source' => 'confirmed_field_maps',
            'field_survey_ids' => array_values($surveyIds),
            'estimated_yield' => $result['estimated_yield'],
            'exposure' => $result['exposure'],
            'fields' => $fields,
            'actual_loss' => $harvests === []
                ? ['status' => 'not_recorded']
                : [
                    'status' => 'recorded',
                    'measure' => 'shortfall_against_estimate',
                    'caption' => HarvestOutcomeView::CAPTION,
                    'harvests' => $harvests,
                ],
            'reference_set' => $reference,
            'missing_keys' => $result['missing_keys'],
        ];
    }

    /** Whole-peso cents and 4-decimal tonnes keep the payload stable; display rounding stays on the web. */
    private function rounded(array $part): array
    {
        foreach ($part as $key => $value) {
            if (is_float($value)) {
                $part[$key] = str_starts_with($key, 'php_') ? round($value, 2) : round($value, 4);
            }
        }

        return $part;
    }
}
