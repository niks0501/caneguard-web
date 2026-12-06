<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Reports\ResolveDashboardTargets;
use App\Http\Controllers\Controller;
use App\Models\District;
use App\Models\SecurityAudit;
use App\Security\DistrictAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;

/** Office-wide dashboard targets: how many days a case may wait before it counts as behind. */
final class DashboardTargetsController extends Controller
{
    public function update(Request $request, DistrictAccess $access, ResolveDashboardTargets $targets): JsonResponse
    {
        $actor = $request->user();
        $district = District::findOrFail($access->pilotId());
        Gate::authorize('update', $district);

        $input = $request->validate([
            'review_target_days' => ['sometimes', 'nullable', 'integer', 'between:1,365'],
            'unassigned_target_days' => ['sometimes', 'nullable', 'integer', 'between:1,365'],
        ]);

        DB::transaction(function () use ($district, $actor, $input): void {
            $existing = DB::table('district_reporting_settings')->where('district_id', $district->id)->first();
            $values = [
                'review_target_days' => array_key_exists('review_target_days', $input)
                    ? $input['review_target_days'] : $existing?->review_target_days,
                'unassigned_target_days' => array_key_exists('unassigned_target_days', $input)
                    ? $input['unassigned_target_days'] : $existing?->unassigned_target_days,
                'updated_by_id' => $actor->id,
                'updated_at' => now()->utc(),
            ];
            if ($existing === null) {
                $values['created_at'] = now()->utc();
            }
            DB::table('district_reporting_settings')->updateOrInsert(['district_id' => $district->id], $values);
            SecurityAudit::query()->create([
                'actor_id' => $actor->id,
                'target_user_id' => $actor->id,
                'action' => 'dashboard_targets_changed',
                'outcome' => 'success',
                'created_at' => now()->utc(),
                'metadata' => [
                    'review_target_days' => $values['review_target_days'],
                    'unassigned_target_days' => $values['unassigned_target_days'],
                ],
            ]);
        });

        $resolved = $targets->handle();

        return response()->json(['data' => [
            'review_target_days' => $resolved['review_days'],
            'review_target_configured' => $resolved['review_days_configured'],
            'unassigned_target_days' => $resolved['unassigned_days'],
        ]])->header('Cache-Control', 'private, no-store');
    }
}
