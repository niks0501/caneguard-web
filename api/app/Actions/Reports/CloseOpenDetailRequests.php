<?php

namespace App\Actions\Reports;

use App\Models\Report;
use App\Models\ReportDetailRequest;
use Carbon\CarbonInterface;

class CloseOpenDetailRequests
{
    /**
     * A closed case no longer needs the reporter's answer; a late phone answer
     * then gets 409 REQUEST_CLOSED. Runs from the Report `updated` event, so it
     * shares the close path's transaction and row lock.
     */
    public function handle(Report $report, CarbonInterface $at): int
    {
        return $report->detailRequests()
            ->where('status', ReportDetailRequest::STATUS_OPEN)
            ->update([
                'status' => ReportDetailRequest::STATUS_CLOSED_WITH_CASE,
                'closed_at' => $at,
                'updated_at' => $at,
            ]);
    }
}
