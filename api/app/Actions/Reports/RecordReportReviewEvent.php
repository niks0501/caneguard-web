<?php

namespace App\Actions\Reports;

use App\Models\Report;
use App\Models\ReportReviewEvent;
use Illuminate\Support\Facades\Schema;

class RecordReportReviewEvent
{
    /**
     * Review history is an optional expansion of the report schema. Keep the
     * core review/referral mutation available while older deployments catch up.
     *
     * @param  array<string, mixed>  $data
     */
    public function handle(Report $report, array $data): void
    {
        $this->record($report, $data);
    }

    /**
     * Same as handle(), returning the stored event so a decision can point at it.
     *
     * @param  array<string, mixed>  $data
     */
    public function record(Report $report, array $data): ?ReportReviewEvent
    {
        if (! Schema::hasTable('report_review_events')) {
            return null;
        }

        // Older deployments may not have the advisory snapshot columns yet.
        if (! Schema::hasColumn('report_review_events', 'advisory_id')) {
            unset($data['advisory_id'], $data['advisory_title_snapshot'], $data['advisory_content_snapshot']);
        }

        return $report->reviewEvents()->create($data);
    }
}
