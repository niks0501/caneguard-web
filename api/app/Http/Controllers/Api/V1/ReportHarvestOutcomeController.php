<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Reports\RecordHarvestOutcome;
use App\Http\Controllers\Controller;
use App\Http\Requests\HarvestOutcomeRequest;
use App\Models\FieldHarvestOutcome;
use App\Models\Report;
use App\Support\Cane\CaneReferenceSet;
use App\Support\Cane\HarvestOutcomeView;
use Illuminate\Http\JsonResponse;

/**
 * Harvest outcome of a confirmed field (api/docs/report-harvest-outcome-v1.md).
 * POST records, or corrects when that field and crop year already has one; PUT corrects only.
 * Neither changes the case, so closed cases stay closed.
 */
class ReportHarvestOutcomeController extends Controller
{
    public function store(HarvestOutcomeRequest $request, Report $report, RecordHarvestOutcome $record): JsonResponse
    {
        return $this->respond($record->handle($report, $request->user(), $request->validated()));
    }

    public function update(HarvestOutcomeRequest $request, Report $report, RecordHarvestOutcome $record): JsonResponse
    {
        $input = $request->validated();

        return $this->respond($record->handle($report, $request->user(), $input, (int) $input['crop_year']));
    }

    /** @param array{outcome: FieldHarvestOutcome, created: bool, source_survey_id: int} $result */
    private function respond(array $result): JsonResponse
    {
        return response()->json([
            'data' => [
                'harvest_outcome' => HarvestOutcomeView::make($result['outcome'], CaneReferenceSet::current(), $result['source_survey_id']),
                'created' => $result['created'],
            ],
        ], $result['created'] ? 201 : 200)->header('Cache-Control', 'private, no-store');
    }
}
