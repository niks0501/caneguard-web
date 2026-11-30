<?php

namespace App\Support\Cane;

use App\Models\FieldSurvey;

/**
 * Exposure of validated cases for one reporting period, de-duplicated (plan section 08).
 *
 * The caller passes only validated, non-duplicate cases with the disease staff classified.
 * Per disease, a plot lineage counts once at its largest measured affected area and a survey
 * shared by several cases counts once. The all-disease line takes each lineage's maximum across
 * every disease, so a plot with mixed infections is not counted twice. Integer 0.0001 ha units
 * are summed first and priced once; nothing already rounded is ever added.
 */
final class AggregateCaneExposure
{
    public function __construct(
        private readonly ResolveMeasuredGround $ground,
        private readonly EstimateCaneValue $estimate,
    ) {}

    /**
     * @param  list<array{disease: string, surveys: iterable<FieldSurvey>}>  $cases  validated cases only
     * @param  list<string>  $diseases  disease keys to report, in order
     * @return array{by_disease: list<array<string, mixed>>, all_diseases: array<string, mixed>, not_included: array<string, int>}
     */
    public function handle(array $cases, array $diseases, CaneReferenceSet $set): array
    {
        $byDisease = [];
        foreach ($diseases as $key) {
            $mine = array_values(array_filter($cases, fn (array $case) => $case['disease'] === $key));
            $byDisease[] = ['key' => $key] + $this->line($mine, $set);
        }
        $reported = array_values(array_filter($cases, fn (array $case) => in_array($case['disease'], $diseases, true)));
        $all = $this->line($reported, $set);

        return [
            'by_disease' => $byDisease,
            'all_diseases' => $all,
            'not_included' => [
                'validated_cases' => count($reported),
                'no_confirmed_field_map' => $all['excluded']['no_confirmed_field_map'],
                'affected_not_measured' => $all['excluded']['affected_not_measured'],
            ],
        ];
    }

    /** @param list<array{disease: string, surveys: iterable<FieldSurvey>}> $cases */
    private function line(array $cases, CaneReferenceSet $set): array
    {
        $surveys = [];
        $included = 0;
        $noMap = 0;
        $unmeasured = 0;
        foreach ($cases as $case) {
            $own = collect($case['surveys'])->values();
            if ($own->isEmpty()) {
                $noMap++;

                continue;
            }
            if ($own->contains(fn (FieldSurvey $survey) => ResolveMeasuredGround::affectedUnits($survey) !== null)) {
                $included++;
            } else {
                $unmeasured++;
            }
            foreach ($own as $survey) {
                $surveys[] = $survey;
            }
        }
        $lineages = array_values(array_filter(
            $this->ground->lineages($surveys),
            fn (array $lineage) => $lineage['affected_units'] !== null,
        ));
        $units = array_sum(array_map(fn (array $lineage) => $lineage['affected_units'], $lineages));
        $exposure = $this->estimate->handle(null, $units, $set)['exposure'];

        return [
            'cases' => $included,
            'lineages' => count($lineages),
            'affected_units' => $units,
            'ground_hectares' => round($units / EstimateCaneValue::UNITS_PER_HECTARE, 4),
            'status' => $exposure['status'],
            'reason' => $exposure['reason'],
            'tonnes' => $exposure['tonnes'] === null ? null : round($exposure['tonnes'], 4),
            'php_low' => $exposure['php_low'] === null ? null : round($exposure['php_low'], 2),
            'php_high' => $exposure['php_high'] === null ? null : round($exposure['php_high'], 2),
            'excluded' => ['no_confirmed_field_map' => $noMap, 'affected_not_measured' => $unmeasured],
        ];
    }
}
