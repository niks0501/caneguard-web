<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Reports\HarvestOutcomeConflict;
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
 * POST records only (a replay of the same create is idempotent; anything else on an existing
 * record is 409). PUT corrects a record and checks `expected_version`.
 * Neither changes the case, so closed cases stay closed.
 */
class ReportHarvestOutcomeController extends Controller
{
    public function store(HarvestOutcomeRequest $request, Report $report, RecordHarvestOutcome $record): JsonResponse
    {
        return $this->guarded(fn () => $this->respond($record->handle($report, $request->user(), $request->validated())));
    }

    public function update(HarvestOutcomeRequest $request, Report $report, RecordHarvestOutcome $record): JsonResponse
    {
        $input = $request->validated();

        return $this->guarded(fn () => $this->respond($record->handle($report, $request->user(), $input, (int) $input['crop_year'])));
    }

    /** @param \Closure(): JsonResponse $write */
    private function guarded(\Closure $write): JsonResponse
    {
        try {
            return $write();
        } catch (HarvestOutcomeConflict $conflict) {
            return response()->json([
                'message' => $conflict->getMessage(),
                'code' => $conflict->reason,
                'data' => ['harvest_outcome' => HarvestOutcomeView::make($conflict->outcome->loadMissing('recorder'), CaneReferenceSet::current(), $conflict->sourceSurveyId)],
            ], 409)->header('Cache-Control', 'private, no-store');
        }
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
