<?php

namespace App\Actions\Reports;

use App\Models\District;
use App\Models\Report;
use App\Models\User;
use App\Security\DistrictAccess;
use App\Support\Cane\BuildCaseCaneValue;
use App\Support\Cane\CaneReferenceSet;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;

/**
 * The weekly RSSI export that office staff email to the SRA by hand.
 *
 * Two rules define it. A case is validated only when office staff classified it
 * as RSSI and its verification outcome is verified, which is the same
 * confirmation rule the official weekly report uses. Everything else that
 * signals RSSI stays a suspected case in its own section, so a suspected count
 * can never inflate a validated total.
 *
 * Planter and farm names never enter this dataset, and no infestation percentage
 * is produced: CaneGuard has no confirmed calculation method for one.
 */
final class BuildWeeklyRssiReport
{
    public const CONTRACT = 'weekly-rssi-report-v1';

    public const SECTION_VALIDATED = 'validated';

    public const SECTION_SUSPECTED = 'suspected';

    public function __construct(
        private readonly BuildReportDocument $periods,
        private readonly DistrictAccess $districtAccess,
    ) {}

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public function handle(array $input, ?User $actor = null): array
    {
        $actor ??= request()->user();
        $period = $this->periods->resolvePeriod($input);

        $reference = CaneReferenceSet::current();
        $validated = [];
        $suspected = [];
        foreach ($this->query($actor, $period['start'], $period['end'])->get() as $report) {
            if ($this->isValidated($report)) {
                $validated[] = $this->validatedRow($report, $reference);

                continue;
            }

            $suspected[] = $this->row($report) + ['section' => self::SECTION_SUSPECTED];
        }

        return [
            'contract' => self::CONTRACT,
            'district' => $this->district(),
            'period' => [
                'type' => $period['type'],
                'from' => $period['start']->toDateString(),
                'to' => $period['end']->subDay()->toDateString(),
                'label' => $period['label'],
                'timezone' => BuildReportDocument::TIMEZONE,
                'partial' => $period['partial'],
            ],
            'generated_at' => now(BuildReportDocument::TIMEZONE)->format('j F Y g:i A').' PHT',
            'generated_by' => $actor?->name ?? 'CaneGuard office',
            'sections' => [
                self::SECTION_VALIDATED => [
                    'label' => 'Reviewed and validated RSSI cases',
                    'cases' => count($validated),
                    'rows' => $validated,
                ],
                self::SECTION_SUSPECTED => [
                    'label' => 'Suspected RSSI cases',
                    'cases' => count($suspected),
                    'excluded_from_validated_totals' => true,
                    'rows' => $suspected,
                ],
            ],
            'method' => [
                'confirmation' => 'A case is validated only when office staff classified it as RSSI and its verification outcome is verified. Suspected cases are listed separately and are never added to validated totals.',
                'boundary' => 'Cases received inside the selected Asia/Manila period, on their receipt date. Duplicate-linked reports and records staff classified as another condition are excluded.',
                'privacy' => 'No planter or farm names are included in this export.',
            ],
            'reference_set' => ['version' => $reference->version],
            'omitted_metrics' => [
                [
                    'key' => 'infestation_percentage',
                    'label' => 'Infestation percentage',
                    'reason' => 'Not reported: CaneGuard has no confirmed calculation method for it.',
                ],
            ],
        ];
    }

    /**
     * Deterministic weekly RSSI dataset for a specific district and ISO week,
     * usable by both scheduled cron runs and authenticated API actions.
     *
     * @return array<string, mixed>
     */
    public function handleForDistrict(District $district, string $week, ?string $generatedBy = null): array
    {
        $period = app(BuildWeeklyReportContent::class)->period($week);
        $start = $period['start'];
        $end = $period['end'];

        $reference = CaneReferenceSet::current();
        $validated = [];
        $suspected = [];
        foreach ($this->queryForDistrict($district->id, $start, $end)->get() as $report) {
            if ($this->isValidated($report)) {
                $validated[] = $this->validatedRow($report, $reference);

                continue;
            }

            $suspected[] = $this->row($report) + ['section' => self::SECTION_SUSPECTED];
        }

        $now = CarbonImmutable::now(BuildReportDocument::TIMEZONE);

        return [
            'contract' => self::CONTRACT,
            'district' => ['code' => (string) $district->code, 'name' => (string) $district->name],
            'period' => [
                'type' => 'weekly',
                'week' => $week,
                'from' => $start->toDateString(),
                'to' => $end->subDay()->toDateString(),
                'label' => 'Week '.$week.' ('.$start->format('j M Y').' to '.$end->subDay()->format('j M Y').')',
                'timezone' => BuildReportDocument::TIMEZONE,
                'partial' => $now->lt($end),
            ],
            'generated_at' => $now->format('j F Y g:i A').' PHT',
            'generated_by' => $generatedBy ?? 'Automated weekly scheduler',
            'sections' => [
                self::SECTION_VALIDATED => [
                    'label' => 'Reviewed and validated RSSI cases',
                    'cases' => count($validated),
                    'rows' => $validated,
                ],
                self::SECTION_SUSPECTED => [
                    'label' => 'Suspected RSSI cases',
                    'cases' => count($suspected),
                    'excluded_from_validated_totals' => true,
                    'rows' => $suspected,
                ],
            ],
            'method' => [
                'confirmation' => 'A case is validated only when office staff classified it as RSSI and its verification outcome is verified. Suspected cases are listed separately and are never added to validated totals.',
                'boundary' => 'Cases received inside the selected Asia/Manila period, on their receipt date. Duplicate-linked reports and records staff classified as another condition are excluded.',
                'privacy' => 'No planter or farm names are included in this export.',
            ],
            'reference_set' => ['version' => $reference->version],
            'omitted_metrics' => [
                [
                    'key' => 'infestation_percentage',
                    'label' => 'Infestation percentage',
                    'reason' => 'Not reported: CaneGuard has no confirmed calculation method for it.',
                ],
            ],
        ];
    }

    public function queryForDistrict(int $districtId, CarbonImmutable $start, CarbonImmutable $end): Builder
    {
        return Report::query()
            ->where('district_id', $districtId)
            ->whereNull('canonical_report_id')
            ->where('submitted_at', '>=', $start->utc())
            ->where('submitted_at', '<', $end->utc())
            ->where(function (Builder $query): void {
                $query->where('authority_classified_condition', Report::AUTHORITY_CONDITION_RSSI)
                    ->orWhere(fn (Builder $inner) => $inner->whereNull('authority_classified_condition')
                        ->where('reporter_suspected_condition', Report::REPORTER_CONCERN_RSSI));
            })
            ->orderBy('submitted_at')
            ->orderBy('id');
    }

    private function query(?User $actor, CarbonImmutable $start, CarbonImmutable $end): Builder
    {
        $query = Report::query()->visibleTo($actor)
            ->whereNull('canonical_report_id')
            ->where('submitted_at', '>=', $start->utc())
            ->where('submitted_at', '<', $end->utc())
            // A staff RSSI classification wins; an unclassified report still
            // counts as suspected when the reporter raised RSSI themselves.
            ->where(function (Builder $query): void {
                $query->where('authority_classified_condition', Report::AUTHORITY_CONDITION_RSSI)
                    ->orWhere(fn (Builder $inner) => $inner->whereNull('authority_classified_condition')
                        ->where('reporter_suspected_condition', Report::REPORTER_CONCERN_RSSI));
            });

        $pilotId = $this->districtAccess->pilotId();
        if ($pilotId === null) {
            return $query->whereRaw('1 = 0')->orderBy('submitted_at')->orderBy('id');
        }

        return $query->where($query->getModel()->qualifyColumn('district_id'), $pilotId)
            ->orderBy('submitted_at')
            ->orderBy('id');
    }

    private function isValidated(Report $report): bool
    {
        return $report->authority_classified_condition === Report::AUTHORITY_CONDITION_RSSI
            && $report->verification_outcome === Report::VERIFICATION_OUTCOME_VERIFIED;
    }

    /**
     * @return array<string, mixed>
     */
    private function row(Report $report): array
    {
        $measured = $report->affectedAreaMeasurement() === Report::MEASUREMENT_MEASURED
            && $report->affected_area_hectares !== null;

        return [
            'case_reference' => (string) $report->reference_code,
            'submitted_date' => $report->submitted_at?->timezone(BuildReportDocument::TIMEZONE)->toDateString() ?? '',
            'barangay' => trim((string) $report->barangay) ?: 'Not recorded',
            'staff_classification' => $report->authority_classified_condition === Report::AUTHORITY_CONDITION_RSSI
                ? 'RSSI'
                : 'Not classified',
            'verification_outcome' => $this->verificationLabel($report->verification_outcome),
            'area_hectares' => $measured ? round((float) $report->affected_area_hectares, 4) : null,
            'area_measurement' => $measured ? 'Measured' : 'Not measured',
            // Only validated rows are priced (validatedRow). Suspected rows stay blank.
            'cane_at_stake_t' => null,
            'value_at_stake_php_low' => null,
            'value_at_stake_php_high' => null,
        ];
    }

    /**
     * A validated row also carries the cane at stake on the case's office-confirmed field map.
     * Blank, never zero, when it cannot be estimated. Not a loss figure.
     *
     * @return array<string, mixed>
     */
    private function validatedRow(Report $report, CaneReferenceSet $reference): array
    {
        $row = $this->row($report) + ['section' => self::SECTION_VALIDATED];
        $report->loadMissing('affectedFieldSurveys');
        $exposure = app(BuildCaseCaneValue::class)->handle($report, $reference)['exposure'];
        if ($exposure['status'] === 'estimated') {
            $row['cane_at_stake_t'] = $exposure['tonnes'];
            $row['value_at_stake_php_low'] = $exposure['php_low'];
            $row['value_at_stake_php_high'] = $exposure['php_high'];
        }

        return $row;
    }

    private function verificationLabel(?string $outcome): string
    {
        return match ($outcome) {
            Report::VERIFICATION_OUTCOME_VERIFIED => 'Verified',
            Report::VERIFICATION_OUTCOME_UNABLE_TO_VERIFY => 'Unable to verify',
            default => 'Not determined',
        };
    }

    /**
     * @return array{code:string,name:string}|null
     */
    private function district(): ?array
    {
        $id = $this->districtAccess->pilotId();
        $district = $id === null ? null : District::query()->find($id);

        return $district === null ? null : ['code' => (string) $district->code, 'name' => (string) $district->name];
    }
}
