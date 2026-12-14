<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Reports\ApplyOperationalQueueFilter;
use App\Actions\Reports\ApplyReportFilters;
use App\Actions\Reports\BuildMonthlyReportSummary;
use App\Actions\Reports\CalibrateReportTriage;
use App\Actions\Reports\OrderByOfficePriority;
use App\Actions\Reports\ResolveDashboardTargets;
use App\Http\Controllers\Controller;
use App\Http\Requests\DashboardSummaryRequest;
use App\Http\Resources\ReportListResource;
use App\Models\Report;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;

class DashboardSummaryController extends Controller
{
    /**
     * Payload split (dashboard overhaul P1): `?include=` selects the slices
     * after the always-present counts. The default (counts, queues, recent)
     * is what the dashboard needs for first paint; `monthly` rides with the
     * chart requests and `risk` keeps the calibration reachable without
     * paying for it on every load. `recent_limit` defaults to the 10-row
     * recent table and never reaches the register endpoint's 100-row cap.
     */
    public function __invoke(
        DashboardSummaryRequest $request,
        ApplyOperationalQueueFilter $applyOperationalQueueFilter,
        BuildMonthlyReportSummary $buildMonthlyReportSummary,
        CalibrateReportTriage $calibrateReportTriage,
        ApplyReportFilters $applyReportFilters,
        ResolveDashboardTargets $resolveDashboardTargets,
        OrderByOfficePriority $priority,
    ): JsonResponse {
        $validated = $request->validated();
        $requested = array_values(array_filter(array_map(
            trim(...),
            explode(',', (string) ($validated['include'] ?? '')),
        )));
        $include = $requested === []
            ? ['queues', 'recent', 'attention']
            : array_values(array_intersect(
                $requested,
                ['queues', 'recent', 'attention', 'monthly', 'risk'],
            ));
        $recentLimit = min(25, max(1, (int) ($validated['recent_limit'] ?? 10)));

        // Barangay and workflow status narrow the live queues and the attention
        // list; the date range only narrows the recent-reports table, so an old
        // overdue visit never disappears behind a short date window.
        $queueFilters = array_intersect_key($validated, array_flip(['barangay', 'workflow_status']));
        $recentFilters = array_intersect_key(
            $validated,
            array_flip(['barangay', 'workflow_status', 'date_from', 'date_to']),
        );
        $queueQuery = fn (string $queue): Builder => $applyOperationalQueueFilter->handle(
            $applyReportFilters->handle(Report::query()->visibleTo(request()->user()), $queueFilters),
            $queue,
        );

        $counts = array_fill_keys(Report::reviewStatuses(), 0);

        Report::query()->visibleTo(request()->user())
            ->whereNull('canonical_report_id')
            ->selectRaw('review_status, COUNT(*) AS aggregate')
            ->groupBy('review_status')
            ->pluck('aggregate', 'review_status')
            ->each(function (int $count, string $status) use (&$counts) {
                $counts[$status] = $count;
            });

        $data = [
            'counts' => [
                'total_submitted' => array_sum($counts),
                ...$counts,
            ],
        ];

        if (in_array('queues', $include, true)) {
            $queueCounts = [];
            foreach (Report::operationalQueues() as $queue) {
                $queueCounts[$queue] = $queueQuery($queue)->count('reports.id');
            }
            $data['queues'] = $queueCounts;
        }

        if (in_array('recent', $include, true)) {
            $recentReports = $applyReportFilters->handle(
                Report::query()->visibleTo(request()->user())->whereNull('canonical_report_id'),
                $recentFilters,
            )
                ->with([
                    'reporter',
                    'reviewer',
                    'fieldValidationAssignment.completion',
                    'fieldValidationAssignment.assignee',
                    'fieldValidationAssignment.assignedBy',
                    'latestCompletedFieldValidationAssignment.completion',
                    'latestCompletedFieldValidationAssignment.assignee',
                    'qualityWarnings',
                    'latestDetailRequest',
                ])
                ->latest('submitted_at')
                ->limit($recentLimit)
                ->get();
            $data['recent_reports'] = ReportListResource::collection($recentReports)
                ->resolve($request);
        }

        if (in_array('attention', $include, true)) {
            $data['attention'] = $this->attention($queueQuery);
            $open = Report::query()->visibleTo($request->user())->whereNull('canonical_report_id')
                ->where('case_state', Report::CASE_STATE_OPEN);
            $next = $priority->handle($applyReportFilters->handle($open, $queueFilters))->first();
            if ($next && ($next->priority_at !== null || in_array($next->priority_reason, ['overdue', 'today', 'submitted', 'returned'], true))) {
                $data['attention']['open_next'] = [
                    'report_uuid' => $next->uuid,
                    'reference_code' => $next->reference_code,
                    'priority' => $next->priority_at !== null,
                    'priority_reason' => $next->priority_reason,
                ];
            }
            $data['targets'] = $resolveDashboardTargets->handle();
        }

        if (in_array('risk', $include, true)) {
            $riskCalibration = $calibrateReportTriage->handle();
            $riskBands = array_fill_keys(['green', 'amber', 'red'], 0);
            if ($riskCalibration['enabled']) {
                $applyOperationalQueueFilter
                    ->handle(
                        Report::query()->visibleTo(request()->user())->withCount('qualityWarnings'),
                        Report::QUEUE_NEEDS_REVIEW,
                    )
                    ->get()
                    ->each(function (Report $report) use (&$riskBands, $calibrateReportTriage, $riskCalibration): void {
                        $band = $calibrateReportTriage->classify($report, $riskCalibration)['band'];
                        if ($band !== null) {
                            $riskBands[$band] += 1;
                        }
                    });
            }
            $data['risk_triage'] = [
                ...$riskCalibration,
                'bands' => $riskBands,
            ];
        }

        if (in_array('monthly', $include, true)) {
            $data['monthly_summary'] = $buildMonthlyReportSummary->handle(
                $validated['month'] ?? null,
            );
        }

        return response()->json(['data' => $data]);
    }

    private const ATTENTION_LIMIT = 5;

    /**
     * The "Needs attention" slice. Every list reads the same queue predicate
     * (and filters) as its count, so each total equals the Cases rows behind
     * the matching drill-down. Most urgent first: longest overdue or waiting.
     *
     * @param  callable(string): Builder  $queueQuery
     * @return array<string, mixed>
     */
    private function attention(callable $queueQuery): array
    {
        $today = CarbonImmutable::now('Asia/Manila')->startOfDay();
        $waiting = static fn (mixed $submittedAt): ?int => $submittedAt === null
            ? null
            : max(0, (int) CarbonImmutable::parse($submittedAt)->setTimezone('Asia/Manila')->startOfDay()->diffInDays($today));

        $overdue = $queueQuery(Report::QUEUE_FOLLOW_UP_DUE)->with('fieldValidationAssignment')->get()
            ->map(function (Report $report) use ($today): array {
                $target = $report->fieldValidationAssignment?->target_visit_date;

                return $this->attentionItem($report, $target === null
                    ? null
                    : max(0, (int) CarbonImmutable::parse($target->format('Y-m-d'), 'Asia/Manila')->diffInDays($today)));
            })
            ->sortByDesc(fn (array $item): int => $item['days'] ?? -1)
            ->values();
        $unreviewed = $queueQuery(Report::QUEUE_NEEDS_REVIEW)->orderBy('submitted_at')->get()
            ->map(fn (Report $report): array => $this->attentionItem($report, $waiting($report->submitted_at)))
            ->values();
        $unassigned = $queueQuery(Report::QUEUE_UNVERIFIED_NO_ACTIVE_WORK)->orderBy('submitted_at')->get()
            ->map(fn (Report $report): array => $this->attentionItem($report, $waiting($report->submitted_at)))
            ->values();

        $pack = fn ($items): array => [
            'total' => $items->count(),
            'oldest_days' => $items->pluck('days')->filter(fn (?int $days): bool => $days !== null)->max(),
            'items' => $items->take(self::ATTENTION_LIMIT)->all(),
        ];

        return [
            'overdue_visits' => $pack($overdue),
            'unreviewed' => $pack($unreviewed),
            'unassigned' => $pack($unassigned),
        ];
    }

    /** @return array{report_uuid: string, reference_code: string|null, barangay: string|null, days: int|null} */
    private function attentionItem(Report $report, ?int $days): array
    {
        return [
            'report_uuid' => $report->uuid,
            'reference_code' => $report->reference_code,
            'barangay' => $report->barangay,
            'days' => $days,
        ];
    }
}
