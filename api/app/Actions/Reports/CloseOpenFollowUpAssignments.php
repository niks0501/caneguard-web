<?php

namespace App\Actions\Reports;

use App\Models\FieldValidationAssignment;
use App\Models\Report;
use Carbon\CarbonInterface;

class CloseOpenFollowUpAssignments
{
    /**
     * A closed case needs no more visits: retire the round still in flight and
     * stop its reminders. Completed rounds stay intact. Runs from the Report
     * `updated` event, so it shares the close path's transaction and row lock;
     * the report is written through the query builder to avoid re-entering it.
     */
    public function handle(Report $report, CarbonInterface $at): int
    {
        $closed = FieldValidationAssignment::query()
            ->where('report_id', $report->getKey())
            ->active()
            ->update([
                'closed_at' => $at,
                'closed_reason' => FieldValidationAssignment::CLOSED_WITH_CASE,
                'updated_at' => $at,
            ]);

        if ($report->scheduled_revisit) {
            Report::query()->whereKey($report->getKey())->update(['scheduled_revisit' => false]);
            $report->setAttribute('scheduled_revisit', false);
            $report->syncOriginalAttribute('scheduled_revisit');
        }

        return $closed;
    }

    /**
     * Reopening a case whose last round was retired by the closure must not
     * leave it claiming an assigned visit nobody holds. The round is reopened
     * only by the office sending a new one.
     */
    public function reconcileAfterReopen(Report $report): void
    {
        $state = $report->lifecycleSnapshot()['field_validation_state'];
        if (! in_array($state, [
            Report::FIELD_VALIDATION_STATE_ASSIGNED,
            Report::FIELD_VALIDATION_STATE_IN_PROGRESS,
        ], true)) {
            return;
        }

        $latest = FieldValidationAssignment::query()
            ->where('report_id', $report->getKey())
            ->notWithdrawn()
            ->orderByDesc('round_number')
            ->first();
        if ($latest === null || $latest->closed_reason !== FieldValidationAssignment::CLOSED_WITH_CASE) {
            return;
        }

        $reconciled = FieldValidationAssignment::query()
            ->where('report_id', $report->getKey())
            ->whereHas('completion')
            ->exists()
            ? Report::FIELD_VALIDATION_STATE_COMPLETED
            : Report::FIELD_VALIDATION_STATE_UNASSIGNED;

        $reviewStatus = Report::legacyReviewStatusForLifecycle([
            ...$report->lifecycleSnapshot(),
            'field_validation_state' => $reconciled,
        ]);
        Report::query()->whereKey($report->getKey())->update([
            'field_validation_state' => $reconciled,
            'review_status' => $reviewStatus,
        ]);
        foreach (['field_validation_state' => $reconciled, 'review_status' => $reviewStatus] as $attribute => $value) {
            $report->setAttribute($attribute, $value);
            $report->syncOriginalAttribute($attribute);
        }
    }
}
