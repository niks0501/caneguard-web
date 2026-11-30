<?php

namespace App\Support\Cane;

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

            return $this->block([], $this->unavailable($reason), $reference);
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

    /** @param list<int> $surveyIds */
    private function block(array $surveyIds, array $result, array $reference): array
    {
        sort($surveyIds);

        return [
            'area_source' => 'confirmed_field_maps',
            'field_survey_ids' => array_values($surveyIds),
            'estimated_yield' => $result['estimated_yield'],
            'exposure' => $result['exposure'],
            'actual_loss' => ['status' => 'not_recorded'],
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
