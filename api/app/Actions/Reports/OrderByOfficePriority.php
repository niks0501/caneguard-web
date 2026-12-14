<?php

namespace App\Actions\Reports;

use App\Models\FieldValidationAssignment;
use App\Models\Report;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Query\JoinClause;

final class OrderByOfficePriority
{
    public function __construct(private readonly ApplyOperationalQueueFilter $queues) {}

    public function handle(Builder $query): Builder
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();
        // Match Report::fieldValidationAssignment: a missing receipt on the current
        // round must never inherit the timestamp of an earlier visit.
        $latest = FieldValidationAssignment::query()->notWithdrawn()
            ->selectRaw('report_id, MAX(round_number) as round_number')->groupBy('report_id');
        $visits = FieldValidationAssignment::query()
            ->joinSub($latest, 'current_round', fn (JoinClause $join) => $join
                ->on('current_round.report_id', '=', 'field_validation_assignments.report_id')
                ->on('current_round.round_number', '=', 'field_validation_assignments.round_number'))
            ->leftJoin('field_validation_completions as evidence', 'evidence.assignment_id', '=', 'field_validation_assignments.id')
            ->selectRaw('current_round.report_id, evidence.created_at as receipt,
                case when field_validation_assignments.closed_at is null and evidence.id is null
                then field_validation_assignments.target_visit_date end as target');

        // A single matching report ID even when several office queues overlap.
        $office = Report::query()->select('id as office_id')
            ->where(fn (Builder $q) => $this->queues->handle($q, Report::QUEUE_NEEDS_REVIEW))
            ->orWhere(fn (Builder $q) => $this->queues->handle($q, Report::QUEUE_UNVERIFIED_NO_ACTIVE_WORK))
            ->orWhere(fn (Builder $q) => $this->queues->handle($q, Report::QUEUE_NEEDS_VISIT)
                ->where('field_validation_state', Report::FIELD_VALIDATION_STATE_UNASSIGNED));

        $open = "reports.case_state = 'open'";
        $target = "case when $open and reports.field_validation_state <> 'completed' then visits.target end";
        $receipt = "case when reports.field_validation_state = 'completed' and (reports.reviewed_at is null or visits.receipt > reports.reviewed_at) then visits.receipt end";
        $waiting = "coalesce($receipt, reports.submitted_at)";

        return $query->leftJoinSub($visits, 'visits', 'visits.report_id', '=', 'reports.id')
            ->leftJoinSub($office, 'office', 'office.office_id', '=', 'reports.id')
            ->select('reports.*')
            ->selectRaw("case
                when not ($open) then null
                when ($target) < ? then 'overdue'
                when ($target) = ? then 'today'
                when office_id is not null then case when ($receipt) is null then 'submitted' else 'returned' end
                when ($target) is not null then 'upcoming'
                else 'undated' end as priority_reason", [$today, $today])
            ->orderByRaw("case when not ($open) then 2 when reports.priority_at is not null then 0 else 1 end")
            ->orderByRaw("case when not ($open) then 0 when ($target) <= ? then 1 when office_id is not null then 2 when ($target) is not null then 3 else 4 end", [$today])
            ->orderByRaw("case when not ($open) then reports.submitted_at end desc")
            ->orderByRaw("case when not ($open) then reports.id end desc")
            ->orderByRaw("case when ($target) <= ? then visits.target when office_id is not null then $waiting else visits.target end", [$today])
            ->orderBy('reports.submitted_at')->orderBy('reports.id');
    }
}
