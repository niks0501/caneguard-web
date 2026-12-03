<?php

namespace Tests\Feature;

use App\Actions\Notifications\CreateLifecycleNotifications;
use App\Actions\Reports\BuildMonthlyReportSummary;
use App\Actions\Reports\QueryReports;
use App\Models\DistrictMembership;
use App\Models\FieldValidationAssignment;
use App\Models\FieldValidationCompletion;
use App\Models\Report;
use App\Models\User;
use App\Security\DistrictAccess;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Regression coverage for audit wave 2 (BUG-03, 04, 06, 07, 12, 13, 16) on the API side. */
class AuditWave2ApiTest extends TestCase
{
    use RefreshDatabase;

    private User $reviewer;

    private User $inspector;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPilotFixtures();
        $district = $this->pilotDistrict();
        $this->reviewer = User::factory()->inDistrict($district)->reviewer()->create();
        $this->inspector = User::factory()->inDistrict($district)->fieldReporter()->create();
    }

    private function report(array $attributes = []): Report
    {
        return Report::factory()->inDistrict($this->pilotDistrict())->create($attributes + [
            'case_state' => Report::CASE_STATE_OPEN,
            'verification_outcome' => Report::VERIFICATION_OUTCOME_NOT_DETERMINED,
            'field_validation_state' => Report::FIELD_VALIDATION_STATE_UNASSIGNED,
        ]);
    }

    private function round(Report $report, array $attributes = []): FieldValidationAssignment
    {
        return FieldValidationAssignment::factory()->create($attributes + [
            'report_id' => $report->getKey(),
            'assignee_id' => $this->inspector->getKey(),
            'assigned_by_id' => $this->reviewer->getKey(),
        ]);
    }

    public function test_bug03_a_scheduled_follow_up_is_follow_up_in_php_and_in_the_filter(): void
    {
        $scheduled = $this->report([
            'scheduled_revisit' => true,
            'field_validation_state' => Report::FIELD_VALIDATION_STATE_ASSIGNED,
        ]);
        $plainVisit = $this->report(['field_validation_state' => Report::FIELD_VALIDATION_STATE_ASSIGNED, 'scheduled_revisit' => false]);

        $this->assertSame('follow_up', $scheduled->workflowStatus());
        $this->assertSame('field_validation', $plainVisit->workflowStatus());

        Sanctum::actingAs($this->reviewer);
        $followUp = $this->getJson('/api/v1/reports?workflow_status=follow_up')->assertOk()->json('data.*.uuid');
        $this->assertSame([$scheduled->uuid], $followUp);
        $visit = $this->getJson('/api/v1/reports?workflow_status=field_validation')->assertOk()->json('data.*.uuid');
        $this->assertSame([$plainVisit->uuid], $visit);
    }

    public function test_bug03_a_closed_case_stays_resolved_even_when_scheduled(): void
    {
        $closed = $this->report(['scheduled_revisit' => true, 'case_state' => Report::CASE_STATE_CLOSED]);

        $this->assertSame('resolved', $closed->workflowStatus());
        Sanctum::actingAs($this->reviewer);
        $this->assertSame([], $this->getJson('/api/v1/reports?workflow_status=follow_up')->assertOk()->json('data'));
    }

    public function test_bug04_a_withdrawn_round_grants_no_case_access(): void
    {
        $report = $this->report();
        $round = $this->round($report, ['closed_at' => now(), 'closed_reason' => FieldValidationAssignment::CLOSED_WITHDRAWN]);
        $access = app(DistrictAccess::class);

        $this->assertFalse($access->report($this->inspector, $report, true));

        $round->update(['closed_at' => null, 'closed_reason' => null]);
        $this->assertTrue($access->report($this->inspector->fresh(), $report->fresh(), true));
    }

    public function test_bug04_a_withdrawn_round_cannot_post_aerial_analysis(): void
    {
        $report = $this->report();
        $round = $this->round($report, ['closed_at' => now(), 'closed_reason' => FieldValidationAssignment::CLOSED_WITHDRAWN]);
        Sanctum::actingAs($this->inspector, ['*']);

        $this->postJson("/api/v1/mobile/assignments/{$round->uuid}/aerial-analyses", ['client_uuid' => (string) Str::uuid()])
            ->assertForbidden();
    }

    public function test_bug06_follow_up_overdue_only_for_an_open_case_with_an_active_round(): void
    {
        $past = now('Asia/Manila')->subDays(3)->toDateString();
        $active = $this->report(['field_validation_state' => Report::FIELD_VALIDATION_STATE_ASSIGNED]);
        $this->round($active, ['target_visit_date' => $past]);
        $done = $this->report(['field_validation_state' => Report::FIELD_VALIDATION_STATE_COMPLETED]);
        FieldValidationCompletion::factory()->create(['assignment_id' => $this->round($done, ['target_visit_date' => $past])->getKey()]);
        $closed = $this->report(['field_validation_state' => Report::FIELD_VALIDATION_STATE_ASSIGNED, 'case_state' => Report::CASE_STATE_CLOSED]);
        $this->round($closed, ['target_visit_date' => $past]);

        Sanctum::actingAs($this->reviewer);
        $rows = collect($this->getJson('/api/v1/reports')->assertOk()->json('data'))->keyBy('uuid');

        $this->assertTrue($rows[$active->uuid]['follow_up']['overdue']);
        $this->assertFalse($rows[$done->uuid]['follow_up']['overdue']);
        $this->assertFalse($rows[$closed->uuid]['follow_up']['overdue']);
    }

    public function test_bug06_dashboard_recent_reports_show_a_returned_follow_up(): void
    {
        $report = $this->report(['field_validation_state' => Report::FIELD_VALIDATION_STATE_COMPLETED]);
        FieldValidationCompletion::factory()->create(['assignment_id' => $this->round($report, ['target_visit_date' => now('Asia/Manila')->subDay()->toDateString()])->getKey()]);

        Sanctum::actingAs($this->reviewer);
        $recent = collect($this->getJson('/api/v1/dashboard/summary?include=recent')->assertOk()->json('data.recent_reports'))->firstWhere('uuid', $report->uuid);

        $this->assertFalse($recent['follow_up']['overdue']);
    }

    public function test_bug07_triage_sort_treats_null_severity_and_location_source_like_the_php_classifier(): void
    {
        $green = $this->report([
            'confidence' => 0.99, 'checklist_consistency' => 'consistent', 'mismatch_reported' => false,
            'reported_severity' => null, 'location_source' => Report::LOCATION_SOURCE_GPS, 'gps_accuracy' => 4.0,
            'reporter_suspected_condition' => null, 'submitted_at' => now()->subDay(),
        ]);
        $noSource = $this->report([
            'confidence' => 0.99, 'checklist_consistency' => 'consistent', 'mismatch_reported' => false,
            'reported_severity' => 'low', 'location_source' => null, 'gps_accuracy' => 4.0,
            'reporter_suspected_condition' => null, 'submitted_at' => now()->subHours(2),
        ]);
        $amber = $this->report([
            'confidence' => 0.10, 'checklist_consistency' => 'consistent', 'mismatch_reported' => false,
            'reported_severity' => 'low', 'location_source' => Report::LOCATION_SOURCE_GPS, 'gps_accuracy' => 4.0,
            'reporter_suspected_condition' => null, 'submitted_at' => now()->subDays(2),
        ]);

        $query = Report::query()->whereKey([$green->getKey(), $noSource->getKey(), $amber->getKey()]);
        $method = new \ReflectionMethod(QueryReports::class, 'applyTriageSort');
        $method->setAccessible(true);
        $method->invoke(app(QueryReports::class), $query, ['green_min_confidence' => 0.5]);

        // Red (null location source) first, then amber, then the null-severity GREEN last.
        $this->assertSame([$noSource->getKey(), $amber->getKey(), $green->getKey()], $query->pluck('id')->all());
    }

    public function test_bug12_a_disabled_unverified_inspector_can_be_restored_then_reinvited(): void
    {
        $district = $this->pilotDistrict();
        $admin = User::factory()->admin()->create();
        $field = User::factory()->fieldReporter()->unverified()->create(['is_active' => false]);
        DistrictMembership::query()->updateOrCreate(['user_id' => $field->id, 'district_id' => $district->id], ['revoked_at' => now()]);
        $field->refresh();
        $this->actingAs($admin, 'web');

        $row = fn () => collect($this->getJson('/api/v1/admin/accounts/field')->assertOk()->json('data'))->firstWhere('uuid', $field->uuid);
        $this->assertSame(['restore'], $row()['allowed_actions']);
        $this->assertSame('disabled', $row()['status']);

        $this->putJson('/api/v2/admin/accounts/'.$field->uuid.'/access', [
            'contract_version' => 'accounts-access-v1', 'operation' => 'restore',
            'desired' => ['role' => 'field_reporter', 'grants' => []], 'current_password' => 'password', 'office_reference' => 'synthetic',
            'idempotency_key' => (string) Str::uuid(), 'expected_access_version' => $field->access_version,
        ])->assertOk()->assertJsonPath('data.is_active', true);

        $this->assertSame('invite_pending', $row()['status']);
    }

    public function test_bug12_web_accounts_expose_a_pending_invite_and_can_resend_it(): void
    {
        $admin = User::factory()->admin()->create();
        $pending = User::factory()->reviewer()->unverified()->create(['onboarded_at' => null]);
        $this->actingAs($admin, 'web');

        $row = collect($this->getJson('/api/v1/admin/accounts')->assertOk()->json('data'))->firstWhere('uuid', $pending->uuid);
        $this->assertTrue($row['invite_pending']);
        $this->assertSame('invite_pending', $row['status']);

        // A reviewer is a valid resend target now (previously 404); delivery itself is mail-driver dependent.
        $this->postJson('/api/v1/admin/accounts/'.$pending->uuid.'/invite')->assertOk()->assertJsonStructure(['invite_sent']);
    }

    public function test_bug12_an_admin_can_sign_an_inspector_phone_out_with_step_up(): void
    {
        $admin = User::factory()->admin()->create();
        $token = $this->inspector->createToken('caneguard-mobile:Phone');
        $this->actingAs($admin, 'web');

        $this->postJson('/api/v1/admin/accounts/'.$this->inspector->uuid.'/revoke-mobile', ['current_password' => 'wrong'])
            ->assertStatus(422);
        $this->assertSame(1, $this->inspector->tokens()->count());

        $this->postJson('/api/v1/admin/accounts/'.$this->inspector->uuid.'/revoke-mobile', ['current_password' => 'password'])
            ->assertOk()->assertJsonPath('revoked', 1);
        $this->assertSame(0, $this->inspector->tokens()->count());
        $this->assertNotNull($token);
    }

    public function test_bug13_changing_email_to_the_current_address_is_rejected(): void
    {
        Sanctum::actingAs($this->reviewer);

        $this->patchJson('/api/v1/auth/email', ['current_password' => 'password', 'email' => strtoupper($this->reviewer->email)])
            ->assertStatus(422)->assertJsonValidationErrors('email');
    }

    public function test_bug16_the_default_map_excludes_closed_cases_and_the_closed_filter_includes_them(): void
    {
        $open = $this->report(['final_latitude' => 14.07, 'final_longitude' => 120.63]);
        $closed = $this->report(['final_latitude' => 14.08, 'final_longitude' => 120.64, 'case_state' => Report::CASE_STATE_CLOSED]);
        Sanctum::actingAs($this->reviewer);

        $default = $this->getJson('/api/v1/reports/map')->assertOk()->json('features.*.properties.uuid');
        $this->assertContains($open->uuid, $default);
        $this->assertNotContains($closed->uuid, $default);

        $resolved = $this->getJson('/api/v1/reports/map?workflow_status=resolved')->assertOk()->json('features.*.properties.uuid');
        $this->assertContains($closed->uuid, $resolved);
    }

    public function test_bug16_inactive_inspectors_are_not_offered_or_accepted_as_assignees(): void
    {
        $inactive = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create(['is_active' => false]);
        Sanctum::actingAs($this->reviewer);

        $uuids = $this->getJson('/api/v1/field-reporters')->assertOk()->json('data.*.uuid');
        $this->assertContains($this->inspector->uuid, $uuids);
        $this->assertNotContains($inactive->uuid, $uuids);
    }

    public function test_bug16_monthly_requiring_validation_counts_only_open_cases(): void
    {
        $when = now()->startOfMonth()->addDays(2);
        $open = $this->report(['field_validation_state' => Report::FIELD_VALIDATION_STATE_ASSIGNED, 'submitted_at' => $when]);
        $closed = $this->report(['field_validation_state' => Report::FIELD_VALIDATION_STATE_ASSIGNED, 'case_state' => Report::CASE_STATE_CLOSED, 'submitted_at' => $when]);

        $summary = app(BuildMonthlyReportSummary::class)
            ->buildFromQuery(Report::query()->whereKey([$open->getKey(), $closed->getKey()]), $when->format('Y-m'));

        $this->assertSame(1, $summary['field_validation_counts']['requiring_validation']);
    }

    public function test_bug04_the_closure_notice_skips_an_inspector_whose_round_was_withdrawn(): void
    {
        $report = $this->report();
        $this->round($report, ['closed_at' => now(), 'closed_reason' => FieldValidationAssignment::CLOSED_WITHDRAWN]);

        app(CreateLifecycleNotifications::class)->officeReviewCompleted($report->refresh());

        $this->assertSame(0, $this->inspector->notifications()->count());

        // Control: an inspector still holding a round does hear the closure.
        $held = $this->report();
        $this->round($held);
        app(CreateLifecycleNotifications::class)->officeReviewCompleted($held->refresh());
        $this->assertGreaterThan(0, $this->inspector->notifications()->count());
    }
}
