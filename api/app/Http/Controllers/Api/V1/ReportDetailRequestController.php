<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Reports\CreateReportDetailRequest;
use App\Actions\Reports\DetailRequestRefused;
use App\Actions\Reports\WithdrawReportDetailRequest;
use App\Http\Controllers\Controller;
use App\Http\Requests\StoreReportDetailRequestRequest;
use App\Http\Resources\ReportDetailRequestResource;
use App\Models\Report;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ReportDetailRequestController extends Controller
{
    public function store(
        StoreReportDetailRequestRequest $request,
        Report $report,
        CreateReportDetailRequest $create,
    ): JsonResponse {
        try {
            $detailRequest = $create->handle($request->user(), $report, $request->validated());
        } catch (DetailRequestRefused $refused) {
            return $refused->response();
        }

        return $this->respond($request, $detailRequest, 201);
    }

    public function withdraw(
        Request $request,
        Report $report,
        string $uuid,
        WithdrawReportDetailRequest $withdraw,
    ): JsonResponse {
        abort_unless($request->user()?->can('review', $report), 403);

        try {
            $detailRequest = $withdraw->handle($report, $uuid);
        } catch (DetailRequestRefused $refused) {
            return $refused->response();
        }

        return $this->respond($request, $detailRequest, 200);
    }

    private function respond(Request $request, $detailRequest, int $status): JsonResponse
    {
        $detailRequest->loadMissing(['requestedBy', 'answeredBy']);

        return response()->json([
            'data' => (new ReportDetailRequestResource($detailRequest))->resolve($request),
            'meta' => [
                'report_version' => (int) $detailRequest->report->lock_version,
                'report_updated_at' => $detailRequest->report->updated_at->utc()->toISOString(),
            ],
        ], $status)->header('Cache-Control', 'private, no-store');
    }
}
