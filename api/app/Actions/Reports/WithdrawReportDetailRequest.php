<?php

namespace App\Actions\Reports;

use App\Actions\Notifications\CreateLifecycleNotifications;
use App\Models\Report;
use App\Models\ReportDetailRequest;
use Illuminate\Support\Facades\DB;

class WithdrawReportDetailRequest
{
    public function __construct(
        private readonly CreateLifecycleNotifications $notifications,
    ) {}

    public function handle(Report $report, string $requestUuid): ReportDetailRequest
    {
        return DB::transaction(function () use ($report, $requestUuid): ReportDetailRequest {
            $locked = Report::query()->lockForUpdate()->findOrFail($report->getKey());
            $request = $locked->detailRequests()->where('uuid', $requestUuid)->firstOrFail();

            if ($request->status === ReportDetailRequest::STATUS_WITHDRAWN) {
                return $request->setRelation('report', $locked);
            }
            if ($request->status === ReportDetailRequest::STATUS_ANSWERED) {
                throw new DetailRequestRefused('The reporter already answered this request.', DetailRequestRefused::ALREADY_ANSWERED, 409);
            }
            if ($request->status !== ReportDetailRequest::STATUS_OPEN) {
                throw new DetailRequestRefused(
                    'This request was closed with the case.',
                    DetailRequestRefused::REQUEST_CLOSED,
                    409,
                    ['status' => $request->status],
                );
            }

            $request->update([
                'status' => ReportDetailRequest::STATUS_WITHDRAWN,
                'closed_at' => now()->utc(),
            ]);
            $locked->touch();
            $this->notifications->detailsRequestWithdrawn($request);

            return $request->setRelation('report', $locked);
        }, attempts: 3);
    }
}
