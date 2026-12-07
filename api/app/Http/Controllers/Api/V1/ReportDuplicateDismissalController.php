<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Report;
use App\Security\DistrictAccess;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class ReportDuplicateDismissalController extends Controller
{
    public function store(Request $request, Report $report, Report $candidate): Response
    {
        $this->authorizePair($request, $report, $candidate);
        $data = $request->validate(['reason' => ['sometimes', 'nullable', 'string', 'max:1000']]);
        [$a, $b] = $this->pair($report, $candidate);
        DB::transaction(function () use ($request, $data, $a, $b): void {
            $values = [
                'dismissed_by_id' => $request->user()->getKey(),
                'dismissed_at' => now()->utc(),
                'restored_by_id' => null,
                'restored_at' => null,
                'reason' => $data['reason'] ?? null,
            ];
            DB::table('report_duplicate_dismissals')->insertOrIgnore(['report_a_id' => $a, 'report_b_id' => $b] + $values);
            DB::table('report_duplicate_dismissals')->where('report_a_id', $a)->where('report_b_id', $b)
                ->whereNotNull('restored_at')->update($values);
        });

        return response()->noContent();
    }

    public function destroy(Request $request, Report $report, Report $candidate): Response
    {
        $this->authorizePair($request, $report, $candidate);
        [$a, $b] = $this->pair($report, $candidate);
        DB::table('report_duplicate_dismissals')
            ->where('report_a_id', $a)->where('report_b_id', $b)->whereNull('restored_at')
            ->update(['restored_by_id' => $request->user()->getKey(), 'restored_at' => now()->utc()]);

        return response()->noContent();
    }

    private function authorizePair(Request $request, Report $report, Report $candidate): void
    {
        $this->authorize('viewPossibleMatches', $report);
        $this->authorize('viewPossibleMatches', $candidate);
        abort_unless(app(DistrictAccess::class)->report($request->user(), $report), 403);
        abort_unless(app(DistrictAccess::class)->report($request->user(), $candidate), 403);
        if ($report->is($candidate)) {
            throw ValidationException::withMessages(['candidate' => 'Choose a different case.']);
        }
    }

    /** @return array{int, int} */
    private function pair(Report $report, Report $candidate): array
    {
        $ids = [(int) $report->getKey(), (int) $candidate->getKey()];
        sort($ids);

        return $ids;
    }
}
