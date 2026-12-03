<?php

namespace App\Actions\Reports;

use App\Models\Report;
use Illuminate\Database\Eloquent\Collection;

class QueryMapReports
{
    public function __construct(
        private readonly ApplyReportFilters $applyReportFilters,
        private readonly ApplyOperationalQueueFilter $applyOperationalQueueFilter,
        private readonly GroupReportLocations $groupReportLocations,
    ) {}

    /**
     * @param  array<string, mixed>  $filters
     * @return array{reports: Collection<int, Report>, total_count: int, located_count: int, unlocated_count: int, need_visit_count: int, overdue_count: int, limit: int, returned_count: int, truncated: bool}
     */
    public function handle(array $filters): array
    {
        $query = $this->applyReportFilters->handle(
            Report::query()->visibleTo(request()->user())
                ->whereNull('canonical_report_id'),
            $filters,
            'observed_at',
        );

        if (isset($filters['queue'])) {
            $this->applyOperationalQueueFilter->handle($query, $filters['queue']);
        } elseif (! array_key_exists('status', $filters)
            && ! array_key_exists('workflow_status', $filters)
            && ! array_key_exists('case_state', $filters)) {
            // The default map shows open work only. Closed cases (including a
            // closed not_determined one) appear when a closed/resolved filter
            // asks for them, never through a leftover review_status default.
            $query->where(fn ($open) => $open->whereNull('case_state')
                ->orWhere('case_state', '!=', Report::CASE_STATE_CLOSED));
        }

        $totalCount = (clone $query)->count('reports.id');
        // The Map summary metrics describe the same filtered scope as the
        // plotted reports, so they are counted here rather than on another read.
        $needVisitCount = $this->applyOperationalQueueFilter
            ->handle(clone $query, Report::QUEUE_NEEDS_VISIT)
            ->count('reports.id');
        $overdueCount = $this->applyOperationalQueueFilter
            ->handle(clone $query, Report::QUEUE_FOLLOW_UP_DUE)
            ->count('reports.id');
        $maxLimit = (int) config('caneguard.map.max_limit', 1000);
        $limit = min(
            $maxLimit,
            max(1, (int) ($filters['limit'] ?? config('caneguard.map.default_limit', $maxLimit))),
        );
        $locatedQuery = (clone $query)
            ->whereBetween('final_latitude', [-90, 90])
            ->whereBetween('final_longitude', [-180, 180]);
        $locatedCount = (clone $locatedQuery)->count('reports.id');
        $reports = $locatedQuery
            ->select([
                'id',
                'uuid',
                'reference_code',
                'barangay',
                'farmer_or_farm_owner_name',
                'province',
                'municipality',
                'final_latitude',
                'final_longitude',
                'location_source',
                'gps_accuracy',
                'observed_at',
                'submitted_at',
                'first_reviewed_at',
                'predicted_label',
                'confidence',
                'authority_classified_condition',
                'mismatch_reported',
                'action_taken',
                'affected_area_hectares',
                'affected_area_measurement',
                'affected_portion_percent',
                'scheduled_revisit',
                'review_status',
                'case_state',
                'verification_outcome',
                'field_validation_state',
                'referral_state',
            ])
            ->withExists([
                'fieldValidationAssignments as field_validation_completed' => fn ($assignment) => $assignment
                    ->whereHas('completion'),
            ])
            ->orderBy('id')
            ->limit($limit + 1)
            ->get();
        $truncated = $reports->count() > $limit;
        if ($truncated) {
            $reports->pop();
        }

        $this->groupReportLocations->handle($reports);

        return [
            'reports' => $reports,
            'total_count' => $totalCount,
            'located_count' => $locatedCount,
            'unlocated_count' => $totalCount - $locatedCount,
            'need_visit_count' => $needVisitCount,
            'overdue_count' => $overdueCount,
            'limit' => $limit,
            'returned_count' => $reports->count(),
            'truncated' => $truncated,
        ];
    }
}
