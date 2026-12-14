<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Reports\BuildReportCaseHistory;
use App\Actions\Reports\ChangeReportPriority;
use App\Actions\Reports\QueryReports;
use App\Http\Controllers\Controller;
use App\Http\Requests\ListReportsRequest;
use App\Http\Resources\ReportListResource;
use App\Http\Resources\ReportResource;
use App\Models\Report;
use App\Support\AerialSwitch;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

class ReportController extends Controller
{
    public function index(
        ListReportsRequest $request,
        QueryReports $queryReports,
    ): AnonymousResourceCollection {
        return ReportListResource::collection(
            $queryReports->handle($request->validated()),
        );
    }

    public function priority(Request $request, Report $report, ChangeReportPriority $change, BuildReportCaseHistory $history): JsonResponse
    {
        $this->authorize('review', $report);
        $data = $request->validate([
            'priority' => ['required', 'boolean'],
            'reason' => ['required', 'string', 'max:300', 'regex:/\S/u'],
            'expected_version' => ['required', 'integer', 'min:0'],
        ]);
        $updated = $change->handle($report, $request->user(), (bool) $data['priority'], trim($data['reason']), (int) $data['expected_version']);

        return $this->show($updated, $history)->response()->header('Cache-Control', 'private, no-store');
    }

    public function show(Report $report, BuildReportCaseHistory $caseHistory): ReportResource
    {
        $this->authorize('view', $report);

        $relations = [
            'reporter',
            'reviewer',
            'advisory',
            'canonicalReport',
            'duplicateReports.reporter',
            'duplicateReports.audits.actor',
            'fieldValidationAssignment.assignee',
            'fieldValidationAssignment.assignedBy',
            'fieldValidationAssignment.completion',
            'affectedFieldSurveys.inspector',
            'attachedFieldSurvey.inspector',
            'referral.referredBy',
            'referral.expert',
            'referral.responseRecordedBy',
            'referral.findingRecordedBy',
            'referral.officeReviewer',
            'referral.consultReviewedBy',
            'referrals.expert',
            'referrals.consultReviewedBy',
            'referral.symptomFindings',
            'referrals.symptomFindings',
            'activeFarmerLinks.farmer',
            'classScores',
            'symptoms',
            'qualityWarnings',
            'audits.actor',
            ...$caseHistory->relations(),
            ...AerialSwitch::relations(),
        ];

        return new ReportResource($report->load(array_values(array_unique($relations))));
    }
}
