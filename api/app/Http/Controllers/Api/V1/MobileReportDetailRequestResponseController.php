<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Reports\AnswerReportDetailRequest;
use App\Actions\Reports\DetailRequestRefused;
use App\Http\Controllers\Controller;
use App\Http\Requests\AnswerReportDetailRequestRequest;
use App\Models\Report;
use Illuminate\Http\JsonResponse;

class MobileReportDetailRequestResponseController extends Controller
{
    public function __invoke(
        AnswerReportDetailRequestRequest $request,
        string $reportUuid,
        string $uuid,
        AnswerReportDetailRequest $answer,
    ): JsonResponse {
        // Another reporter's case looks the same as a missing one.
        $report = Report::query()
            ->where('uuid', $reportUuid)
            ->where('reporter_id', $request->user()->getKey())
            ->firstOrFail();

        try {
            $detailRequest = $answer->handle($request->user(), $report, $uuid, $request->validated());
        } catch (DetailRequestRefused $refused) {
            return $refused->response();
        }

        return response()->json($detailRequest->mobileResponsePayload())
            ->header('Cache-Control', 'private, no-store');
    }
}
