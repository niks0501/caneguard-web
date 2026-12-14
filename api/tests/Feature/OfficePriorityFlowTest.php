<?php

namespace Tests\Feature;

use App\Models\FieldValidationAssignment;
use App\Models\FieldValidationCompletion;
use App\Models\Report;
use App\Models\ReportAudit;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Office priority plan: an attributed scheduling decision, never a review or diagnosis. */
class OfficePriorityFlowTest extends TestCase
{
    use RefreshDatabase;

    private const MARK = ['priority' => true, 'expected_version' => 0, 'reason' => 'Confirm access before the road closes.'];

    public function test_mark_and_clear_are_private_versioned_and_do_not_consume_a_return(): void
    {
        Notification::fake();
        $actor = User::factory()->reviewer()->create();
        $report = Report::factory()->create(['field_validation_state' => 'completed']);
        $visit = FieldValidationAssignment::factory()->create(['report_id' => $report->id]);
        FieldValidationCompletion::factory()->create(['assignment_id' => $visit->id]);
        $reply = $report->detailRequests()->create([
            'uuid' => (string) Str::uuid(), 'requested_by_id' => $actor->id,
            'fields' => ['crop_age'], 'status' => 'answered', 'answers' => ['crop_age' => ['value' => '3 months']],
            'requested_at' => now()->subDays(2), 'answered_at' => now()->subDay(),
        ]);
        $this->actingAs($actor);
        $path = "/api/v1/reports/{$report->uuid}/priority";
        $this->patchJson($path, self::MARK)->assertOk()->assertJsonPath('data.version', 1)
            ->assertJsonPath('data.priority.reason', self::MARK['reason'])
            ->assertJsonPath('data.priority.actor', $actor->name)
            ->assertJsonPath('data.audit.metadata_corrections', [])
            ->assertJsonFragment(['type' => 'priority']);
        $this->patchJson($path, ['expected_version' => 1] + self::MARK)->assertOk()->assertJsonPath('data.version', 1);
        $this->assertCount(1, $report->audits);
        $this->assertNotNull($report->refresh()->followUpReturn());
        $this->getJson('/api/v1/reports?queue=needs_review&sort=priority')->assertOk()->assertJsonPath('data.0.priority', true)->assertDontSee(self::MARK['reason']);
        $this->getJson('/api/v1/dashboard/summary')->assertOk()->assertDontSee(self::MARK['reason']);
        $this->actingAs(User::factory()->admin()->create());
        $this->patchJson($path, ['priority' => false, 'expected_version' => 1, 'reason' => 'Access confirmed.'])->assertOk()->assertJsonPath('data.priority', null);
        $this->assertSame([false, true], $report->audits()->get()->pluck('corrected_value')->all());
        $this->assertNull($report->refresh()->reviewed_at);
        $this->assertNull($report->first_reviewed_at);
        $this->assertSame('received', $reply->fresh()->queueFlag($report));
        $this->assertCount(0, $report->reviewEvents);
        Notification::assertNothingSent();
    }

    public function test_latest_return_without_a_receipt_uses_submission_not_an_earlier_round(): void
    {
        $this->actingAs(User::factory()->reviewer()->create());
        $case = Report::factory()->create(['field_validation_state' => 'completed', 'submitted_at' => now()->subMonths(2)]);
        $first = FieldValidationAssignment::factory()->create(['report_id' => $case->id]);
        FieldValidationCompletion::factory()->create(['assignment_id' => $first->id, 'created_at' => now()->subMonth()]);
        $second = FieldValidationAssignment::factory()->create(['report_id' => $case->id, 'round_number' => 2]);
        FieldValidationCompletion::factory()->create(['assignment_id' => $second->id, 'created_at' => null]);
        $this->getJson('/api/v1/reports?sort=priority')->assertOk()
            ->assertJsonPath('data.0.follow_up.round_number', 2)
            ->assertJsonPath('data.0.follow_up.received_at', null)
            ->assertJsonPath('data.0.priority_reason', 'submitted');
    }

    public function test_assigning_a_marked_case_keeps_the_mark_but_does_not_send_it_to_the_inspector(): void
    {
        $this->setUpPilotFixtures();
        $inspector = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create();
        $reviewer = User::factory()->inDistrict($this->pilotDistrict())->reviewer()->create();
        $case = Report::factory()->inDistrict($this->pilotDistrict())->create(['reporter_id' => $inspector]);
        Sanctum::actingAs($reviewer);
        $path = "/api/v1/reports/{$case->uuid}";
        $this->patchJson("$path/priority", self::MARK)->assertOk();
        $this->patchJson("$path/review", [
            'field_validation_state' => 'assigned',
            'field_validation_assignee_uuid' => $inspector->uuid,
            'field_validation_target_date' => now('Asia/Manila')->addDay()->toDateString(),
            'expected_version' => 1,
        ])->assertOk()->assertJsonPath('data.priority.reason', self::MARK['reason']);
        Sanctum::actingAs($inspector, ['assignment:read']);
        $this->getJson('/api/v1/mobile/assignments')->assertOk()
            ->assertJsonPath('data.0.report_uuid', $case->uuid)
            ->assertJsonMissingPath('data.0.case.priority')->assertDontSee(self::MARK['reason']);
    }

    public function test_role_reason_claim_version_and_open_canonical_case_are_required(): void
    {
        $actor = User::factory()->reviewer()->create();
        $report = Report::factory()->create();
        $path = "/api/v1/reports/{$report->uuid}/priority";
        foreach ([User::factory()->fieldReporter()->create(), User::factory()->farmer()->create()] as $outside) {
            $this->actingAs($outside)->patchJson($path, self::MARK)->assertForbidden();
        }
        $this->actingAs($actor);
        $this->patchJson($path, ['reason' => '   '] + self::MARK)->assertUnprocessable();
        $this->patchJson($path, ['expected_version' => 1] + self::MARK)->assertConflict();
        $report->update(['review_claimed_by_id' => User::factory()->reviewer()->create()->id, 'review_claim_expires_at' => now()->addMinute()]);
        $this->patchJson($path, self::MARK)->assertStatus(423);
        $report->update(['review_claimed_by_id' => null, 'canonical_report_id' => Report::factory()->create()->id]);
        $this->patchJson($path, self::MARK)->assertUnprocessable();
        $report->update(['canonical_report_id' => null, 'case_state' => 'closed']);
        $this->patchJson($path, self::MARK)->assertUnprocessable();
        $this->assertNull($report->refresh()->priority_at);
        $this->assertSame(0, $report->lock_version);
        $this->assertCount(0, $report->audits);
    }

    public function test_link_and_close_each_clear_once_and_neither_reopening_nor_unlinking_restores_priority(): void
    {
        $this->actingAs(User::factory()->reviewer()->create());
        foreach (['duplicate-link', 'review'] as $action) {
            $report = Report::factory()->create();
            $path = "/api/v1/reports/{$report->uuid}";
            $this->patchJson("$path/priority", self::MARK)->assertOk();
            if ($action === 'duplicate-link') {
                $this->postJson("$path/duplicate-link", ['canonical_report_uuid' => Report::factory()->create()->uuid, 'expected_version' => 1])->assertOk();
                $this->deleteJson("$path/duplicate-link", ['expected_version' => 2])->assertOk();
            } else {
                $this->patchJson("$path/review", ['case_state' => 'closed', 'notes' => 'No further visit needed.', 'expected_version' => 1])->assertOk();
                $this->patchJson("$path/review", ['case_state' => 'open', 'notes' => 'New field evidence.', 'expected_version' => 2])->assertOk();
            }
            $this->assertNull($report->refresh()->priority_at);
            $this->assertSame([false, true], $report->audits->where('field', 'priority')->pluck('corrected_value')->all());
        }
    }

    public function test_audit_failure_rolls_back_the_decision_and_version(): void
    {
        $report = Report::factory()->create();
        ReportAudit::creating(static fn () => throw new \RuntimeException('Audit unavailable'));
        $this->actingAs(User::factory()->reviewer()->create())->patchJson("/api/v1/reports/{$report->uuid}/priority", self::MARK)->assertServerError();
        $this->assertSame(0, $report->refresh()->lock_version);
        $this->assertNull($report->priority_at);
    }

    public function test_only_actionable_or_marked_open_cases_are_suggested_even_outside_the_recent_window(): void
    {
        $this->actingAs(User::factory()->reviewer()->create());
        $case = Report::factory()->create([
            'barangay' => 'Aga', 'review_status' => Report::STATUS_FOR_FIELD_VALIDATION,
            'field_validation_state' => Report::FIELD_VALIDATION_STATE_ASSIGNED,
            'submitted_at' => now()->subMonths(2),
        ]);
        $assignment = FieldValidationAssignment::factory()->create([
            'report_id' => $case->id, 'target_visit_date' => now('Asia/Manila')->addWeek()->toDateString(),
        ]);
        $scope = 'barangay=Aga&workflow_status=field_validation';
        $attention = '/api/v1/dashboard/summary?include=attention&date_from='.now()->toDateString().'&'.$scope;
        $this->getJson($attention)->assertOk()->assertJsonMissingPath('data.attention.open_next');
        $this->patchJson("/api/v1/reports/{$case->uuid}/priority", self::MARK)->assertOk();
        $this->getJson($attention)->assertOk()->assertJsonPath('data.attention.open_next.report_uuid', $case->uuid)
            ->assertJsonPath('data.attention.open_next.priority_reason', 'upcoming')
            ->assertJsonPath('data.attention.overdue_visits.total', 0);
        $this->getJson('/api/v1/reports?sort=priority&case_state=open&'.$scope)->assertOk()->assertJsonPath('data.0.uuid', $case->uuid);
        $this->getJson('/api/v1/dashboard/summary?include=attention&workflow_status=needs_review')->assertOk()->assertJsonMissingPath('data.attention.open_next');
        $this->assertEquals($assignment->target_visit_date, $assignment->fresh()->target_visit_date);
        $this->assertSame($assignment->assignee_id, $assignment->fresh()->assignee_id);
    }

    public function test_priority_before_paging_matches_attention_and_csv_without_scoring_field_evidence(): void
    {
        $this->travelTo(Carbon::parse('2026-09-09 16:00:00 UTC'));
        $reviewer = User::factory()->reviewer()->create();
        $this->actingAs($reviewer);
        $base = ['barangay' => 'Aga', 'submitted_at' => '2026-09-05 04:00:00'];
        $make = fn (array $fields = []) => Report::factory()->create($fields + $base);
        $old = $make(['reported_severity' => 'low', 'confidence' => 0.99]);
        $tie = $make(['reported_severity' => 'high', 'confidence' => 0.51]);
        $returned = $make(['field_validation_state' => 'completed', 'submitted_at' => '2026-07-01 01:00:00']);
        $visit = FieldValidationAssignment::factory()->create(['report_id' => $returned->id, 'target_visit_date' => '2026-08-01']);
        FieldValidationCompletion::factory()->create(['assignment_id' => $visit->id, 'visited_at' => '2026-08-01 02:00:00', 'created_at' => '2026-09-09 10:00:00']);
        $closed = $make(['case_state' => 'closed', 'first_reviewed_at' => '2026-09-06 02:00:00', 'verification_outcome' => Report::VERIFICATION_OUTCOME_VERIFIED]);
        $visits = [];
        foreach (['today' => '2026-09-10', 'later' => '2026-09-11', 'late' => '2026-09-09', 'undated' => null] as $name => $target) {
            $case = $visits[$name] = $make(['field_validation_state' => 'assigned', 'review_status' => 'for_field_validation']);
            if ($name === 'late') {
                $prior = FieldValidationAssignment::factory()->create(['report_id' => $case->id, 'target_visit_date' => '2026-08-05']);
                FieldValidationCompletion::factory()->create(['assignment_id' => $prior->id]);
            }
            FieldValidationAssignment::factory()->create(['report_id' => $case->id, 'target_visit_date' => $target, 'round_number' => $name === 'late' ? 2 : 1]);
        }
        $marked = $make(['submitted_at' => '2026-09-09 12:00:00', 'predicted_label' => null, 'confidence' => null]);
        $this->patchJson("/api/v1/reports/{$marked->uuid}/priority", self::MARK)->assertOk();
        $this->assertNull($this->getJson('/api/v1/dashboard/summary?include=attention&barangay=Banilad')->assertOk()->json('data.attention.open_next'));
        $this->getJson('/api/v1/dashboard/summary?include=attention&barangay=Aga')->assertOk()
            ->assertJsonPath('data.attention.open_next.report_uuid', $marked->uuid)
            ->assertJsonPath('data.attention.overdue_visits.total', 1);
        $order = [$marked, $visits['late'], $visits['today'], $old, $tie, $returned, $visits['later'], $visits['undated'], $closed];
        $query = '?sort=priority&barangay=Aga';
        $this->getJson('/api/v1/reports'.$query.'&per_page=1&page=2')->assertOk()->assertJsonPath('data.0.uuid', $visits['late']->uuid);
        $rows = $this->getJson('/api/v1/reports'.$query)->assertOk()->json('data');
        $this->assertSame(array_column($order, 'uuid'), array_column($rows, 'uuid'));
        $this->assertSame(['submitted', 'overdue', 'today', 'submitted', 'submitted', 'returned', 'upcoming', 'undated', null], array_column($rows, 'priority_reason'));
        $reviewRows = $this->getJson('/api/v1/reports'.$query.'&queue=needs_review')->assertOk()->json('data');
        $this->assertSame([$marked->uuid, $old->uuid, $tie->uuid, $returned->uuid], array_column($reviewRows, 'uuid'));
        $csv = $this->get('/api/v1/reports/export'.$query)->assertOk()->streamedContent();
        $this->assertStringNotContainsString(self::MARK['reason'], $csv);
        $this->assertSame(array_column($order, 'reference_code'), array_map(fn ($row) => explode(',', $row)[0], array_slice(explode("\n", trim($csv)), 1)));
    }
}
