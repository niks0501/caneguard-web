<?php

namespace App\Actions\Reports;

use App\Models\District;
use App\Models\Report;
use App\Support\Cane\AggregateCaneExposure;
use App\Support\Cane\CaneReferenceSet;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Validation\ValidationException;

/** The only aggregation source for official weekly versions; previews are separate. */
final class BuildWeeklyReportContent
{
    public const DISEASES = ['healthy' => 'Healthy', 'rssi' => 'RSSI', 'mosaic' => 'Sugarcane Mosaic', 'rust' => 'Sugarcane Rust', 'smut' => 'Sugarcane Smut'];

    public const CONTRACT = 'weekly-report-content-v3';

    /**
     * Sealed v1 and v2 versions stay readable and are never rewritten. v2 added the comparison block;
     * v3 adds exposure by disease and the sealed reference set it was priced with.
     */
    public const CONTRACTS = ['weekly-report-content-v1', 'weekly-report-content-v2', self::CONTRACT];

    /** Diseases that can carry exposure. Healthy cases have no affected ground to price. */
    public const EXPOSURE_DISEASES = ['rssi', 'mosaic', 'rust', 'smut'];

    public const FIRST_CASE_LOOKBACK_WEEKS = 4;

    /** Areas accumulate in these integer units per hectare: the 4 decimals the reports table stores. */
    private const AREA_UNITS_PER_HECTARE = 10000;

    public function period(string $week): array
    {
        if (! preg_match('/^(\d{4})-W(\d{2})$/', $week, $parts)) {
            throw ValidationException::withMessages(['week' => 'Use a valid ISO week (YYYY-Www).']);
        }
        $start = CarbonImmutable::now('Asia/Manila')->setISODate((int) $parts[1], (int) $parts[2], 1)->startOfDay();
        if ($start->format('o-\WW') !== $week) {
            throw ValidationException::withMessages(['week' => 'The selected ISO week does not exist.']);
        }

        return ['start' => $start, 'end' => $start->addWeek()];
    }

    public function query(int $districtId, CarbonImmutable $start): Builder
    {
        return Report::query()->where('district_id', $districtId)
            ->where('submitted_at', '>=', $start->utc())->where('submitted_at', '<', $start->addWeek()->utc());
    }

    public function lateQuery(int $districtId, CarbonImmutable $start): Builder
    {
        return Report::query()->where('district_id', $districtId)->where('submitted_at', '>=', $start->addWeek()->utc())
            ->where(function ($query) use ($start): void {
                $query->where(fn ($q) => $q->where('observed_at', '>=', $start->utc())->where('observed_at', '<', $start->addWeek()->utc()))
                    ->orWhere(fn ($q) => $q->whereNull('observed_at')->where('captured_at', '>=', $start->utc())->where('captured_at', '<', $start->addWeek()->utc()));
            });
    }

    public function handle(District $district, string $week, bool $appendix = false): array
    {
        $period = $this->period($week);
        $reference = CaneReferenceSet::current();
        $query = $this->query($district->id, $period['start']);
        $rows = (clone $query)->orderBy('id')->get();
        $cases = $rows->whereNull('canonical_report_id');
        $diseases = [];
        $area = [];
        foreach (self::DISEASES as $key => $label) {
            $diseases[$key] = ['key' => $key, 'label' => $label, 'suspected' => 0, 'under_review' => 0, 'confirmed' => 0];
            $area[$key] = ['key' => $key, 'overlap_controlled_estimate' => 0, 'sum_of_reported_areas_may_overlap' => 0, 'unique_geometric' => null];
        }
        $unclassified = ['mixed_or_multiple' => 0, 'unable_to_classify' => 0, 'none' => 0];
        $status = ['open' => 0, 'closed' => 0];
        $barangays = $farmers = $groups = $actions = $late = $points = $appendixRows = [];
        $namedReports = $excluded = $unlocated = 0;
        $validatedCases = [];
        foreach ($cases as $report) {
            // Historical Downy mildew is outside this document, including fallback AI labels.
            if ($report->authority_classified_condition === 'downy_mildew' || $report->predicted_label === 'downy_mildew') {
                $excluded++;

                continue;
            }
            [$disease, $state] = $this->classify($report);
            $barangay = trim((string) $report->barangay) ?: 'Not recorded';
            $bkey = $this->normalize($barangay);
            $barangays[$bkey] ??= ['barangay' => $barangay, 'cases' => 0, 'confirmed_by_disease' => array_fill_keys(array_keys(self::DISEASES), 0), 'hectares_by_disease' => []];
            $barangays[$bkey]['cases']++;
            if ($disease !== null) {
                $diseases[$disease][$state]++;
                if ($state === 'confirmed') {
                    $barangays[$bkey]['confirmed_by_disease'][$disease]++;
                    $validatedCases[] = $report;
                }
            } else {
                $unclassified[$state]++;
            }
            $status[$report->case_state === 'closed' ? 'closed' : 'open']++;
            $name = $this->normalize((string) $report->farmer_or_farm_owner_name);
            if ($name !== '') {
                $farmers[json_encode([$bkey, $name], JSON_THROW_ON_ERROR)] = true;
                $namedReports++;
            }
            // Only a measured area counts. A not-measured row is unknown, not zero,
            // and must not enter either the estimate or the overlapping sum.
            // Areas accumulate as integer ten-thousandths of a hectare (the stored
            // 4 decimals) and are divided down once, so a 40 m2 patch is kept.
            if ($disease !== null && $report->affected_area_hectares !== null
                && $report->affectedAreaMeasurement() === Report::MEASUREMENT_MEASURED) {
                $units = max(0, (int) round((float) $report->affected_area_hectares * self::AREA_UNITS_PER_HECTARE));
                $area[$disease]['sum_of_reported_areas_may_overlap'] += $units;
                $barangays[$bkey]['hectares_by_disease'][$disease] ??= ['estimate' => 0, 'sum_may_overlap' => 0];
                $barangays[$bkey]['hectares_by_disease'][$disease]['sum_may_overlap'] += $units;
                // An unnamed farm cannot establish an overlap-controlled group. Do not invent one.
                if ($name !== '') {
                    $gkey = json_encode([$bkey, $name, $disease], JSON_THROW_ON_ERROR);
                    $groups[$gkey] = ['barangay' => $bkey, 'disease' => $disease, 'max' => max($groups[$gkey]['max'] ?? 0, $units)];
                }
            }
            if (in_array($report->action_taken, ['advisory_provided', 'technical_assistance_provided', 'no_further_action_required'], true)) {
                $actions[$report->action_taken] = ($actions[$report->action_taken] ?? 0) + 1;
            }
            $observed = $report->observed_at ?? $report->captured_at;
            if ($observed && $observed->lessThan($period['start']->utc())) {
                $prior = $observed->timezone('Asia/Manila')->format('o-\WW');
                $late[$prior] = ($late[$prior] ?? 0) + 1;
            }
            if ($report->final_latitude !== null && $report->final_longitude !== null) {
                // Coarse map clusters, never exact farm coordinates or identities in the body.
                $pkey = sprintf('%.2f,%.2f', $report->final_longitude, $report->final_latitude);
                $points[$pkey] ??= ['longitude' => round((float) $report->final_longitude, 2), 'latitude' => round((float) $report->final_latitude, 2), 'cases' => 0];
                $points[$pkey]['cases']++;
            } else {
                $unlocated++;
            }
            if ($appendix) {
                $appendixRows[] = ['reference' => $report->reference_code, 'barangay' => $barangay, 'farmer_or_farm_reference' => $report->farmer_or_farm_owner_name, 'disease' => $disease, 'status' => $state];
            }
        }
        foreach ($groups as $group) {
            $area[$group['disease']]['overlap_controlled_estimate'] += $group['max'];
            $barangays[$group['barangay']]['hectares_by_disease'][$group['disease']]['estimate'] += $group['max'];
        }
        foreach ($area as &$item) {
            $item['overlap_controlled_estimate'] /= self::AREA_UNITS_PER_HECTARE;
            $item['sum_of_reported_areas_may_overlap'] /= self::AREA_UNITS_PER_HECTARE;
        }
        unset($item);
        foreach ($barangays as &$barangay) {
            ksort($barangay['hectares_by_disease']);
            foreach ($barangay['hectares_by_disease'] as &$hectares) {
                $hectares['estimate'] /= self::AREA_UNITS_PER_HECTARE;
                $hectares['sum_may_overlap'] /= self::AREA_UNITS_PER_HECTARE;
            }
            unset($hectares);
        }
        unset($barangay);
        ksort($barangays);
        ksort($actions);
        ksort($late);
        ksort($points);

        return [
            'contract' => self::CONTRACT,
            'district' => ['code' => $district->code, 'name' => $district->name],
            'period' => ['type' => 'weekly', 'week' => $week, 'from' => $period['start']->toDateString(), 'to' => $period['end']->subDay()->toDateString(), 'timezone' => 'Asia/Manila', 'boundary_basis' => 'submitted_at'],
            'case_universe' => ['cases' => $cases->count() - $excluded, 'source_reports' => $rows->count(), 'duplicate_linked_excluded' => $rows->count() - $cases->count(), 'out_of_scope_excluded' => $excluded],
            'diseases' => array_values($diseases), 'unclassified' => $unclassified, 'status' => $status,
            'barangays' => array_values($barangays),
            'farmers' => ['named_unique' => count($farmers), 'reports_carrying_farmer_information' => $namedReports, 'method' => 'name_matched_approximate'],
            'hectares' => ['by_disease' => array_values($area), 'method_statement' => 'Estimated reported area: maximum measured area per barangay, named farm and disease group; not a survey measurement. Unnamed farms are excluded from the estimate. The secondary sum may overlap. Unique geometric hectares are unavailable until surveys are linked. Do not total across diseases.'],
            'actions' => collect($actions)->map(fn ($count, $key) => ['key' => $key, 'count' => $count])->values()->all(),
            'late_evidence' => ['received_later_for_this_week' => $this->inScopeCases($this->lateQuery($district->id, $period['start']))->count(), 'reports_synced_after_period' => array_sum($late), 'affected_prior_weeks' => collect($late)->map(fn ($count, $week) => ['week' => $week, 'count' => $count])->values()->all()],
            'trend' => $this->trend($query, $period['start']),
            'exposure' => $this->exposure($validatedCases, $reference),
            'reference_set' => $reference->snapshot(),
            'comparison' => $this->comparison($district->id, $period['start'], $diseases, $barangays, $cases->count() - $excluded),
            'map' => ['asset_digest' => app(WeeklyReportGraphics::class)->assetDigest(), 'clusters' => array_values($points), 'unlocated_cases' => $unlocated, 'precision' => '0.01 degree clusters; not farm boundaries'],
            'method' => ['classification' => 'Staff classification takes precedence. Confirmation requires staff classification and verified outcome; AI alone never confirms.', 'deduplication' => 'Duplicate-linked reports are excluded from case counts and retained as source evidence.', 'area' => 'Farm-group maximum; per disease only.', 'boundary' => 'Receipt week: Monday 12:00 AM through Sunday 11:59 PM, Asia/Manila. Late evidence does not move cases into an earlier week.'],
            'appendix_enabled' => $appendix, 'appendix' => $appendixRows,
        ];
    }

    /**
     * Exposure by disease for validated cases only (plan sections 08 and 10). Staff classification and
     * verification decide which cases are validated; the estimate reads only confirmed field maps.
     *
     * @param  list<Report>  $validated
     */
    private function exposure(array $validated, CaneReferenceSet $reference): array
    {
        (new Collection($validated))->load('affectedFieldSurveys');
        $cases = [];
        foreach ($validated as $report) {
            [$disease] = $this->classify($report);
            if (in_array($disease, self::EXPOSURE_DISEASES, true)) {
                $cases[] = ['disease' => $disease, 'surveys' => $report->affectedFieldSurveys];
            }
        }
        $result = app(AggregateCaneExposure::class)->handle($cases, self::EXPOSURE_DISEASES, $reference);
        foreach ($result['by_disease'] as &$row) {
            $row['label'] = self::DISEASES[$row['key']];
            unset($row['affected_units'], $row['excluded']);
        }
        unset($row);
        unset($result['all_diseases']['affected_units'], $result['all_diseases']['excluded']);

        return $result + [
            'basis' => 'validated_cases_on_office_confirmed_field_maps',
            'method_statement' => 'Exposure is the value of cane growing on the measured affected ground of validated cases: affected hectares x reference yield x payment range. It is the most that is at stake there, not a loss, and actual loss is not known until harvest. Only office-confirmed field maps count. Duplicate-linked reports are dropped, one plot re-surveyed is counted once at its largest measured affected area, and a survey linked to several cases is counted once. The all-disease line counts each plot once at its largest area across diseases, so it is never more than the sum of the disease lines. Suspected cases contribute nothing. Hectares are summed first and priced once, then rounded for display. Reference values are those sealed in this version.',
        ];
    }

    /**
     * Receipt-week comparison. Each report sits in exactly one week by submitted_at, so late evidence
     * for an earlier week is counted where it was received and never twice.
     */
    private function comparison(int $districtId, CarbonImmutable $start, array $diseases, array $barangays, int $total): array
    {
        $previousStart = $start->subWeek();
        $previous = $this->inScopeCases($this->query($districtId, $previousStart))->orderBy('id')->get();
        $before = array_fill_keys(array_keys(self::DISEASES), ['suspected' => 0, 'under_review' => 0, 'confirmed' => 0]);
        foreach ($previous as $report) {
            [$disease, $state] = $this->classify($report);
            if ($disease !== null) {
                $before[$disease][$state]++;
            }
        }
        $rows = [];
        foreach ($diseases as $key => $now) {
            $rows[] = ['key' => $key, 'label' => $now['label'], 'previous' => $before[$key],
                'current' => ['suspected' => $now['suspected'], 'under_review' => $now['under_review'], 'confirmed' => $now['confirmed']]];
        }
        $lookback = $this->inScopeCases(Report::query()->where('district_id', $districtId)
            ->where('submitted_at', '>=', $start->subWeeks(self::FIRST_CASE_LOOKBACK_WEEKS)->utc())->where('submitted_at', '<', $start->utc()))->get();
        $seen = [];
        foreach ($lookback as $report) {
            $seen[$this->normalize(trim((string) $report->barangay) ?: 'Not recorded')] = true;
        }
        $first = [];
        foreach ($barangays as $key => $barangay) {
            if (! isset($seen[$key])) {
                $first[] = ['barangay' => $barangay['barangay'], 'cases' => $barangay['cases']];
            }
        }

        return [
            'previous_week' => $previousStart->format('o-\WW'),
            'previous_cases' => $previous->count(),
            'delta' => $total - $previous->count(),
            'diseases' => $rows,
            'first_case_barangays' => ['lookback_weeks' => self::FIRST_CASE_LOOKBACK_WEEKS, 'barangays' => $first],
            'method_statement' => 'Previous week is the preceding Monday-to-Sunday receipt week, Asia/Manila, counted by the same case rules as this week and read when this version was prepared. A report is counted only in the week it was received. First cases: barangays with cases this week and none in the four receipt weeks before it.',
        ];
    }

    private function classify(Report $report): array
    {
        $staff = $report->authority_classified_condition;
        if (in_array($staff, ['mixed_or_multiple', 'unable_to_classify'], true)) {
            return [null, $staff];
        }
        $disease = isset(self::DISEASES[$staff ?? '']) ? $staff
            : (in_array($report->predicted_label, ['healthy', 'mosaic', 'rust', 'smut'], true) ? $report->predicted_label
                : ($report->reporter_suspected_condition === 'RSSI' ? 'rssi' : null));
        if ($disease === null) {
            return [null, 'none'];
        }
        if ($staff === $disease && $report->verification_outcome === 'verified') {
            return [$disease, 'confirmed'];
        }
        $review = $report->case_state === 'open'
            && (in_array($report->field_validation_state, ['assigned', 'in_progress'], true)
                || $report->reviewer_id !== null || $staff !== null || $report->action_taken !== null);

        return [$disease, $review ? 'under_review' : 'suspected'];
    }

    private function normalize(string $value): string
    {
        return mb_strtolower(preg_replace('/\s+/u', ' ', trim($value)) ?? '', 'UTF-8');
    }

    private function inScopeCases(Builder $query): Builder
    {
        return (clone $query)->whereNull('canonical_report_id')
            ->where(fn ($q) => $q->whereNull('authority_classified_condition')->orWhere('authority_classified_condition', '!=', 'downy_mildew'))
            ->where(fn ($q) => $q->whereNull('predicted_label')->orWhere('predicted_label', '!=', 'downy_mildew'));
    }

    private function trend(Builder $query, CarbonImmutable $start): array
    {
        $query = $this->inScopeCases($query);
        $date = $query->getConnection()->getDriverName() === 'sqlite' ? "date(submitted_at, '+8 hours')" : 'DATE(DATE_ADD(submitted_at, INTERVAL 8 HOUR))';
        $counts = $query->selectRaw("$date AS day, COUNT(*) AS total")->groupByRaw($date)->pluck('total', 'day');
        $days = [];
        for ($i = 0; $i < 7; $i++) {
            $day = $start->addDays($i)->toDateString();
            $days[] = ['date' => $day, 'count' => (int) ($counts[$day] ?? 0)];
        }

        return $days;
    }
}
