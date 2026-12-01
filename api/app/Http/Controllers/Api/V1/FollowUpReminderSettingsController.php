<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\District;
use App\Models\SecurityAudit;
use App\Security\DistrictAccess;
use App\Support\FollowUpReminderSettings;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/** How long before a follow-up visit's target date the inspector is reminded (Asia/Manila). */
final class FollowUpReminderSettingsController extends Controller
{
    public function show(Request $request, DistrictAccess $access): JsonResponse
    {
        Gate::authorize('update', District::findOrFail($access->pilotId()));

        return $this->payload($access);
    }

    public function update(Request $request, DistrictAccess $access): JsonResponse
    {
        $actor = $request->user();
        $input = $request->validate([
            'value' => ['required', 'integer', 'min:1', 'max:168'],
            'unit' => ['required', Rule::in([FollowUpReminderSettings::UNIT_HOURS, FollowUpReminderSettings::UNIT_DAYS])],
        ]);
        $hours = FollowUpReminderSettings::toHours((int) $input['value'], $input['unit']);
        if ($hours < FollowUpReminderSettings::MIN_LEAD_HOURS || $hours > FollowUpReminderSettings::MAX_LEAD_HOURS) {
            throw ValidationException::withMessages([
                'value' => 'The lead time must be between 1 hour and 7 days.',
            ]);
        }

        DB::transaction(function () use ($access, $actor, $input, $hours): void {
            $district = District::query()->whereKey($access->pilotId())->lockForUpdate()->firstOrFail();
            Gate::forUser($actor->fresh())->authorize('update', $district);
            $existing = DB::table('district_reporting_settings')->where('district_id', $district->id)->first();
            $previousHours = (int) ($existing?->follow_up_reminder_lead_hours ?? FollowUpReminderSettings::DEFAULT_LEAD_HOURS);

            $now = now()->utc();
            if ($existing === null) {
                DB::table('district_reporting_settings')->insert([
                    'district_id' => $district->id,
                    'follow_up_reminder_lead_value' => (int) $input['value'],
                    'follow_up_reminder_lead_unit' => $input['unit'],
                    'follow_up_reminder_lead_hours' => $hours,
                    'updated_by_id' => $actor->id,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            } else {
                DB::table('district_reporting_settings')->where('district_id', $district->id)->update([
                    'follow_up_reminder_lead_value' => (int) $input['value'],
                    'follow_up_reminder_lead_unit' => $input['unit'],
                    'follow_up_reminder_lead_hours' => $hours,
                    'updated_by_id' => $actor->id,
                    'updated_at' => $now,
                ]);
            }

            SecurityAudit::query()->create([
                'actor_id' => $actor->id,
                'target_user_id' => $actor->id,
                'action' => 'follow_up_reminder_settings_changed',
                'outcome' => 'success',
                'created_at' => $now,
                'metadata' => [
                    'previous_lead_hours' => $previousHours,
                    'lead_value' => (int) $input['value'],
                    'lead_unit' => $input['unit'],
                    'lead_hours' => $hours,
                ],
            ]);
        });

        return $this->payload($access);
    }

    private function payload(DistrictAccess $access): JsonResponse
    {
        return response()->json(['data' => [
            ...FollowUpReminderSettings::describe($access->pilotId()),
            'default_lead_hours' => FollowUpReminderSettings::DEFAULT_LEAD_HOURS,
            'min_lead_hours' => FollowUpReminderSettings::MIN_LEAD_HOURS,
            'max_lead_hours' => FollowUpReminderSettings::MAX_LEAD_HOURS,
            'reminder_time' => '08:00',
            'timezone' => 'Asia/Manila',
            'can_manage' => true,
        ]])->header('Cache-Control', 'private, no-store');
    }
}
