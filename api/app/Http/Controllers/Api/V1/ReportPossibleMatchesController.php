<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Reports\FindPossibleRecentMatches;
use App\Http\Controllers\Controller;
use App\Http\Resources\OfficePossibleRecentMatchResource;
use App\Models\Report;
use App\Security\DistrictAccess;
use Carbon\CarbonImmutable;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;

class ReportPossibleMatchesController extends Controller
{
    public function __invoke(
        Report $report,
        FindPossibleRecentMatches $findPossibleRecentMatches,
    ): AnonymousResourceCollection {
        $this->authorize('viewPossibleMatches', $report);
        abort_unless(app(DistrictAccess::class)->report(request()->user(), $report), 403);

        $dismissals = DB::table('report_duplicate_dismissals')
            ->leftJoin('users', 'users.id', '=', 'report_duplicate_dismissals.dismissed_by_id')
            ->select('report_duplicate_dismissals.*', 'users.name as dismissed_by_name')
            ->whereNull('restored_at')
            ->where(fn ($query) => $query->where('report_a_id', $report->getKey())->orWhere('report_b_id', $report->getKey()))
            ->get()->keyBy(fn ($row) => (int) $row->report_a_id === (int) $report->getKey() ? $row->report_b_id : $row->report_a_id);
        $dismissed = Report::query()->visibleTo(request()->user())->whereIn('id', $dismissals->keys())->get()
            ->map(function (Report $candidate) use ($dismissals): array {
                $dismissal = $dismissals->get($candidate->getKey());

                return [
                    'case' => ['uuid' => $candidate->uuid, 'reference_code' => $candidate->reference_code],
                    'dismissed_at' => $dismissal->dismissed_at,
                    'dismissed_by' => $dismissal->dismissed_by_name,
                ];
            })->values();
        $matches = $findPossibleRecentMatches->handle(
            (string) $report->predicted_label,
            $report->final_latitude === null ? null : (float) $report->final_latitude,
            $report->final_longitude === null ? null : (float) $report->final_longitude,
            (int) $report->getKey(),
            $report->submitted_at === null ? null : CarbonImmutable::instance($report->submitted_at),
            $dismissals->keys()->all(),
        );
        $matches->load('reporter');

        return OfficePossibleRecentMatchResource::collection($matches)
            ->additional([
                'dismissed' => $dismissed->all(),
                'message' => $matches->isNotEmpty()
                    ? 'Possible recent matches found. Compare the submitted evidence before deciding.'
                    : 'No possible recent match was found for this case.',
                'meta' => [
                    'possible_match' => $matches->isNotEmpty(),
                    'can_submit' => true,
                    'assessment' => $report->final_latitude !== null
                        && $report->final_longitude !== null
                        ? 'condition_and_location'
                        : 'location_unavailable',
                    'recent_window_hours' => $findPossibleRecentMatches->recentWindowHours(),
                    'location_radius_meters' => $findPossibleRecentMatches->radiusMeters(),
                ],
            ]);
    }
}
