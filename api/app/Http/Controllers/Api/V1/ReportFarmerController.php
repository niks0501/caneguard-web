<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Reports\FarmerLinkRefused;
use App\Actions\Reports\FindReportFarmerCandidates;
use App\Actions\Reports\LinkReportFarmer;
use App\Actions\Reports\UnlinkReportFarmer;
use App\Http\Controllers\Controller;
use App\Http\Requests\DestroyReportFarmerRequest;
use App\Http\Requests\SearchReportFarmersRequest;
use App\Http\Requests\StoreReportFarmerRequest;
use App\Http\Resources\ReportFarmerResource;
use App\Models\Report;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Office-only: who is connected to a case, connecting and disconnecting them, and finding candidates. */
class ReportFarmerController extends Controller
{
    public function index(Request $request, Report $report): JsonResponse
    {
        $this->authorize('manageFarmers', $report);

        $links = $report->activeFarmerLinks()->with('farmer')->get();

        return $this->json(['data' => ReportFarmerResource::collection($links)->resolve($request)]);
    }

    public function store(StoreReportFarmerRequest $request, Report $report, LinkReportFarmer $link): JsonResponse
    {
        $farmer = User::query()->where('uuid', $request->validated('farmer_uuid'))->first();
        if ($farmer === null) {
            return response()->json(['message' => 'That farmer account was not found.', 'code' => 'FARMER_NOT_FOUND'], 404);
        }

        try {
            $result = $link->handle($request->user(), $report, $farmer);
        } catch (FarmerLinkRefused $refused) {
            return $refused->response();
        }

        return $this->json([
            'data' => (new ReportFarmerResource($result['link']))->resolve($request),
            'warnings' => $result['warnings'],
        ], $result['changed'] ? 201 : 200);
    }

    public function destroy(DestroyReportFarmerRequest $request, Report $report, string $farmer, UnlinkReportFarmer $unlink): JsonResponse
    {
        $account = User::query()->where('uuid', $farmer)->where('role', User::ROLE_FARMER)->first();
        if ($account === null) {
            return response()->json(['message' => 'That farmer account was not found.', 'code' => 'FARMER_NOT_FOUND'], 404);
        }

        $result = $unlink->handle($request->user(), $report, $account, $request->validated('reason'));

        // Idempotent: unlinking someone who is not linked answers the same way, with changed=false.
        return $this->json(['data' => null, 'meta' => ['changed' => $result['changed']]]);
    }

    public function suggestions(Request $request, Report $report, FindReportFarmerCandidates $find): JsonResponse
    {
        $this->authorize('manageFarmers', $report);

        return $this->json(['data' => $find->suggestions($report)->all()]);
    }

    public function search(SearchReportFarmersRequest $request, Report $report, FindReportFarmerCandidates $find): JsonResponse
    {
        return $this->json([
            'data' => $find->search($report, $request->validated('q'), $request->validated('barangay'))->all(),
        ]);
    }

    private function json(array $body, int $status = 200): JsonResponse
    {
        return response()->json($body, $status)->header('Cache-Control', 'private, no-store');
    }
}
