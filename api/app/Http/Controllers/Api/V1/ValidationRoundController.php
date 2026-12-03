<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Reports\ManageValidationRound;
use App\Actions\Reports\ValidationRoundRefused;
use App\Http\Controllers\Controller;
use App\Http\Requests\UpdateValidationRoundRequest;
use App\Http\Requests\WithdrawValidationRoundRequest;
use App\Http\Resources\FieldValidationAssignmentResource;
use App\Models\FieldValidationAssignment;
use App\Models\Report;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Sub-resource of a case: the follow-up visit rounds. Mirrors
 * ReportDetailRequestController. Rounds are created by PATCH /review.
 */
class ValidationRoundController extends Controller
{
    public function update(
        UpdateValidationRoundRequest $request,
        Report $report,
        FieldValidationAssignment $assignment,
        ManageValidationRound $rounds,
    ): JsonResponse {
        $this->ensureBelongsToReport($report, $assignment);

        try {
            $round = $rounds->update($report, $assignment, $request->user(), $request->validated());
        } catch (ValidationRoundRefused $refused) {
            return $refused->response();
        }

        return $this->respond($request, $round, 200);
    }

    public function withdraw(
        WithdrawValidationRoundRequest $request,
        Report $report,
        FieldValidationAssignment $assignment,
        ManageValidationRound $rounds,
    ): JsonResponse {
        $this->ensureBelongsToReport($report, $assignment);

        try {
            $round = $rounds->withdraw($report, $assignment, $request->user(), $request->validated());
        } catch (ValidationRoundRefused $refused) {
            return $refused->response();
        }

        return $this->respond($request, $round, 200);
    }

    public function photo(Report $report, FieldValidationAssignment $assignment): StreamedResponse
    {
        $this->authorize('view', $report);
        $this->ensureBelongsToReport($report, $assignment);

        $completion = $assignment->completion;
        abort_unless(
            $completion?->fresh_photo_path !== null
                && Storage::disk('local')->exists($completion->fresh_photo_path),
            404,
        );

        return Storage::disk('local')->response(
            $completion->fresh_photo_path,
            null,
            [
                'Content-Type' => $completion->fresh_photo_mime_type,
                'Cache-Control' => 'private, max-age=300',
                'X-Content-Type-Options' => 'nosniff',
            ],
        );
    }

    private function ensureBelongsToReport(Report $report, FieldValidationAssignment $assignment): void
    {
        abort_unless((int) $assignment->report_id === (int) $report->getKey(), 404);
    }

    private function respond(Request $request, FieldValidationAssignment $round, int $status): JsonResponse
    {
        $round->loadMissing(['assignee', 'assignedBy', 'completion', 'triggeredByReviewEvent']);

        return response()->json([
            'data' => (new FieldValidationAssignmentResource($round))->resolve($request),
            'meta' => [
                'report_version' => (int) $round->report->lock_version,
                'report_updated_at' => $round->report->updated_at->utc()->toISOString(),
            ],
        ], $status)->header('Cache-Control', 'private, no-store');
    }
}
