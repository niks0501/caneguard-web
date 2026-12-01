<?php

namespace Tests\Feature;

use App\Models\Advisory;
use App\Models\FieldValidationAssignment;
use App\Models\FieldValidationCompletion;
use App\Models\Report;
use App\Models\ReportReviewEvent;
use App\Models\SecurityAudit;
use App\Models\User;
use App\Notifications\FieldValidationAssignedNotification;
use App\Notifications\FollowUpDueNotification;
use App\Notifications\FollowUpReminderNotification;
use App\Notifications\NotificationTaxonomy;
use App\Security\DistrictAccess;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Notifications\DatabaseNotification;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * The cyclical advisory follow-up loop: sequential visit rounds per case, saved
 * atomically with the advisory, returned to the reviewer queue on completion.
 */
class FollowUpCaseCycleTest extends TestCase
{
    use RefreshDatabase;

    private User $reviewer;

    private User $inspectorA;

    private User $inspectorB;

    private Report $report;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPilotFixtures();
        Storage::fake('local');
        $district = $this->pilotDistrict();
        $this->reviewer = User::factory()->inDistrict($district)->reviewer()->create();
        $this->inspectorA = User::factory()->inDistrict($district)->fieldReporter()->create();
        $this->inspectorB = User::factory()->inDistrict($district)->fieldReporter()->create();
        $this->report = Report::factory()->inDistrict($district)->create([
            'reporter_id' => $this->inspectorA->getKey(),
            'case_state' => Report::CASE_STATE_OPEN,
            'verification_outcome' => Report::VERIFICATION_OUTCOME_NOT_DETERMINED,
            'field_validation_state' => Report::FIELD_VALIDATION_STATE_UNASSIGNED,
        ]);
    }

    private function advisory(string $title = 'Ratoon destruction'): Advisory
    {
        return Advisory::factory()->validated()->create(['title' => $title, 'content' => "Guidance: {$title}."]);
    }

    /** @param  array<string, mixed>  $extra */
    private function sendAdvisoryWithFollowUp(
        Advisory $advisory,
        User $assignee,
        ?string $date = null,
        array $extra = [],
    ) {
        Sanctum::actingAs($this->reviewer);

        return $this->patchJson("/api/v1/reports/{$this->report->uuid}/review", [
            'action_taken' => Report::ACTION_ADVISORY_PROVIDED,
            'advisory_uuid' => $advisory->uuid,
            'notes' => 'Confirm the border rows were cleared.',
            'follow_up' => [
                'assignee_uuid' => $assignee->uuid,
                'target_visit_date' => $date ?? now('Asia/Manila')->addDays(7)->toDateString(),
            ],
            'expected_version' => $this->report->fresh()->lock_version,
            ...$extra,
        ]);
    }

    private function completeRound(FieldValidationAssignment $round, ?string $outcome = 'unchanged'): void
    {
        Sanctum::actingAs($round->assignee, ['assignment:complete']);
        $this->post("/api/v1/mobile/assignments/{$round->uuid}/completion", [
            'client_uuid' => fake()->uuid(),
            'field_observation' => 'Fresh observation.',
            'field_finding' => 'Adjacent row shows new whips.',
            'action_taken' => 'Checked the border rows.',
            'visited_at' => now()->toISOString(),
            'gps_outcome' => 'unavailable',
            'gps_attempted_at' => now()->toISOString(),
            ...($outcome === null ? [] : ['follow_up_outcome' => $outcome]),
        ])->assertCreated();
    }

    public function test_review_saves_advisory_and_follow_up_atomically_as_round_one(): void
    {
        $advisory = $this->advisory();

        $this->sendAdvisoryWithFollowUp($advisory, $this->inspectorB)
            ->assertOk()
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('data.lifecycle.field_validation_state', Report::FIELD_VALIDATION_STATE_ASSIGNED)
            ->assertJsonPath('data.lifecycle.verification_outcome', Report::VERIFICATION_OUTCOME_NOT_DETERMINED)
            ->assertJsonPath('data.scheduled_revisit', true)
            ->assertJsonPath('data.field_validation_assignment.round_number', 1)
            ->assertJsonPath('data.field_validation_assignment.purpose', FieldValidationAssignment::PURPOSE_ADVISORY_FOLLOW_UP)
            ->assertJsonPath('data.field_validation_assignment.advisory.title', 'Ratoon destruction')
            ->assertJsonPath('data.field_validation_rounds.0.status', 'active')
            ->assertJsonPath('data.follow_up_cycle.can_schedule_follow_up', false)
            ->assertJsonPath('data.follow_up_cycle.reminder_lead_hours', 24);

        $event = ReportReviewEvent::query()->latest('id')->firstOrFail();
        $this->assertSame('Ratoon destruction', $event->advisory_title_snapshot);
        $round = FieldValidationAssignment::query()->firstOrFail();
        $this->assertSame($event->getKey(), $round->triggered_by_review_event_id);
        $this->assertSame($this->inspectorB->getKey(), $round->assignee_id);

        $report = $this->report->fresh();
        $this->assertSame(Report::ACTION_ADVISORY_PROVIDED, $report->action_taken);
        $this->assertTrue($report->scheduled_revisit);
        // Beat 1 reaches the inspector now; the advisory reaches the reporter.
        $this->assertSame(1, $this->inspectorB->notifications()->where('data->event_type', FieldValidationAssignedNotification::EVENT_TYPE)->count());
        $this->assertSame(1, $this->inspectorA->notifications()->where('data->event_type', 'advisory_available')->count());
    }

    public function test_a_rejected_follow_up_never_half_commits_the_advisory(): void
    {
        $first = $this->advisory('First');
        $this->sendAdvisoryWithFollowUp($first, $this->inspectorB)->assertOk();
        $before = $this->report->fresh();
        $events = ReportReviewEvent::query()->count();

        // A second concurrent round is refused, and the new advisory rolls back with it.
        $second = $this->advisory('Second');
        $this->sendAdvisoryWithFollowUp($second, $this->inspectorA)
            ->assertUnprocessable()
            ->assertJsonValidationErrors('follow_up');

        $after = $this->report->fresh();
        $this->assertSame($before->lock_version, $after->lock_version);
        $this->assertSame($before->advisory_id, $after->advisory_id);
        $this->assertSame($events, ReportReviewEvent::query()->count());
        $this->assertSame(1, FieldValidationAssignment::query()->count());
    }

    public function test_follow_up_validation_requires_an_advisory_action_an_eligible_inspector_and_a_current_date(): void
    {
        Sanctum::actingAs($this->reviewer);
        $url = "/api/v1/reports/{$this->report->uuid}/review";

        $this->patchJson($url, [
            'action_taken' => Report::ACTION_NO_FURTHER_ACTION_REQUIRED,
            'follow_up' => ['assignee_uuid' => $this->inspectorB->uuid],
            'expected_version' => 0,
        ])->assertUnprocessable()->assertJsonValidationErrors('follow_up');

        $this->patchJson($url, [
            'action_taken' => Report::ACTION_TECHNICAL_ASSISTANCE_PROVIDED,
            'notes' => 'Guided the farmer.',
            'follow_up' => ['assignee_uuid' => $this->reviewer->uuid],
            'expected_version' => 0,
        ])->assertUnprocessable()->assertJsonValidationErrors('follow_up.assignee_uuid');

        $this->patchJson($url, [
            'action_taken' => Report::ACTION_TECHNICAL_ASSISTANCE_PROVIDED,
            'notes' => 'Guided the farmer.',
            'follow_up' => [
                'assignee_uuid' => $this->inspectorB->uuid,
                'target_visit_date' => now('Asia/Manila')->subDay()->toDateString(),
            ],
            'expected_version' => 0,
        ])->assertUnprocessable()->assertJsonValidationErrors('follow_up.target_visit_date');

        $this->patchJson($url, [
            'action_taken' => Report::ACTION_TECHNICAL_ASSISTANCE_PROVIDED,
            'notes' => 'Guided the farmer.',
            'follow_up' => ['assignee_uuid' => $this->inspectorB->uuid],
            'field_validation_state' => Report::FIELD_VALIDATION_STATE_ASSIGNED,
            'expected_version' => 0,
        ])->assertUnprocessable()->assertJsonValidationErrors('follow_up');

        $this->assertSame(0, FieldValidationAssignment::query()->count());
    }

    public function test_technical_assistance_can_schedule_a_follow_up_without_an_advisory(): void
    {
        Sanctum::actingAs($this->reviewer);
        $this->patchJson("/api/v1/reports/{$this->report->uuid}/review", [
            'action_taken' => Report::ACTION_TECHNICAL_ASSISTANCE_PROVIDED,
            'notes' => 'Showed the farmer how to disinfect knives.',
            'follow_up' => ['assignee_uuid' => $this->inspectorB->uuid],
            'expected_version' => 0,
        ])->assertOk()
            ->assertJsonPath('data.field_validation_assignment.advisory.title', null)
            ->assertJsonPath('data.field_validation_assignment.advisory.reviewer_notes', 'Showed the farmer how to disinfect knives.')
            ->assertJsonPath('data.field_validation_assignment.target_visit_date', null);
    }

    public function test_sequential_rounds_keep_their_own_advisory_evidence_and_inspector(): void
    {
        $this->sendAdvisoryWithFollowUp($this->advisory('First advice'), $this->inspectorB)->assertOk();
        $roundOne = FieldValidationAssignment::query()->where('round_number', 1)->firstOrFail();
        $this->completeRound($roundOne, 'unchanged');

        $this->sendAdvisoryWithFollowUp($this->advisory('Second advice'), $this->inspectorA)->assertOk();
        $roundTwo = FieldValidationAssignment::query()->where('round_number', 2)->firstOrFail();
        $this->assertSame(FieldValidationAssignment::PURPOSE_ADVISORY_FOLLOW_UP, $roundTwo->purpose);
        $this->completeRound($roundTwo, 'improved');

        Sanctum::actingAs($this->reviewer);
        $detail = $this->getJson("/api/v1/reports/{$this->report->uuid}")->assertOk();
        $detail->assertJsonCount(2, 'data.field_validation_rounds')
            ->assertJsonPath('data.field_validation_rounds.0.round_number', 1)
            ->assertJsonPath('data.field_validation_rounds.0.advisory.title', 'First advice')
            ->assertJsonPath('data.field_validation_rounds.0.status', 'completed')
            ->assertJsonPath('data.field_validation_rounds.0.assignee.uuid', $this->inspectorB->uuid)
            ->assertJsonPath('data.field_validation_rounds.0.completion.follow_up_outcome', 'unchanged')
            ->assertJsonPath('data.field_validation_rounds.1.round_number', 2)
            ->assertJsonPath('data.field_validation_rounds.1.advisory.title', 'Second advice')
            ->assertJsonPath('data.field_validation_rounds.1.assignee.uuid', $this->inspectorA->uuid)
            ->assertJsonPath('data.field_validation_assignment.round_number', 2);

        // The report keeps only the latest advisory; the events keep every one.
        $this->assertSame(
            ['First advice', 'Second advice'],
            ReportReviewEvent::query()->whereNotNull('advisory_title_snapshot')->orderBy('id')->pluck('advisory_title_snapshot')->all(),
        );
        $this->assertSame('Second advice', $this->report->fresh()->advisory_title_snapshot);
    }

    public function test_the_active_round_invariant_is_also_a_database_guarantee_per_round_number(): void
    {
        $this->sendAdvisoryWithFollowUp($this->advisory(), $this->inspectorB)->assertOk();

        $this->expectException(QueryException::class);
        FieldValidationAssignment::factory()->create([
            'report_id' => $this->report->getKey(),
            'round_number' => 1,
            'assignee_id' => $this->inspectorA->getKey(),
            'assigned_by_id' => $this->reviewer->getKey(),
        ]);
    }

    public function test_send_someone_again_after_a_completed_visit_creates_the_next_round(): void
    {
        Sanctum::actingAs($this->reviewer);
        $this->patchJson("/api/v1/reports/{$this->report->uuid}/review", [
            'field_validation_state' => Report::FIELD_VALIDATION_STATE_ASSIGNED,
            'field_validation_assignee_uuid' => $this->inspectorB->uuid,
            'expected_version' => 0,
        ])->assertOk();
        $first = FieldValidationAssignment::query()->firstOrFail();
        $this->assertSame(FieldValidationAssignment::PURPOSE_INITIAL_VALIDATION, $first->purpose);
        $this->completeRound($first, null);

        Sanctum::actingAs($this->reviewer);
        $this->patchJson("/api/v1/reports/{$this->report->uuid}/review", [
            'field_validation_state' => Report::FIELD_VALIDATION_STATE_ASSIGNED,
            'field_validation_assignee_uuid' => $this->inspectorA->uuid,
            'expected_version' => $this->report->fresh()->lock_version,
        ])->assertOk()
            ->assertJsonPath('data.field_validation_assignment.round_number', 2)
            ->assertJsonPath('data.field_validation_assignment.purpose', FieldValidationAssignment::PURPOSE_FIELD_CHECK);

        // While a round is in flight the same fields reassign it instead of stacking another.
        $this->patchJson("/api/v1/reports/{$this->report->uuid}/review", [
            'field_validation_state' => Report::FIELD_VALIDATION_STATE_ASSIGNED,
            'field_validation_assignee_uuid' => $this->inspectorB->uuid,
            'expected_version' => $this->report->fresh()->lock_version,
        ])->assertOk();
        $this->assertSame(2, FieldValidationAssignment::query()->count());
        $this->assertSame($this->inspectorB->getKey(), FieldValidationAssignment::query()->where('round_number', 2)->value('assignee_id'));
        $this->assertDatabaseHas('field_validation_completions', ['assignment_id' => $first->getKey()]);
    }

    public function test_completion_clears_scheduled_revisit_and_returns_the_case_to_needs_review(): void
    {
        $this->sendAdvisoryWithFollowUp($this->advisory(), $this->inspectorB)->assertOk();
        $round = FieldValidationAssignment::query()->firstOrFail();

        // While the visit is pending the case is in Needs Visit, not Needs Review.
        Sanctum::actingAs($this->reviewer);
        $this->getJson('/api/v1/reports?queue=needs_review')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/reports?queue=needs_visit')->assertOk()->assertJsonCount(1, 'data');

        Carbon::setTestNow(now()->addMinute());
        $this->completeRound($round, 'worsened');

        $report = $this->report->fresh();
        $this->assertFalse($report->scheduled_revisit);
        $this->assertSame(Report::FIELD_VALIDATION_STATE_COMPLETED, $report->field_validation_state);
        $this->assertNotSame('follow_up', $report->workflowStatus());

        Sanctum::actingAs($this->reviewer);
        $this->getJson('/api/v1/reports?queue=needs_review')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.uuid', $this->report->uuid)
            ->assertJsonPath('data.0.follow_up.received', true)
            ->assertJsonPath('data.0.follow_up.outcome', 'worsened')
            ->assertJsonPath('data.0.follow_up.round_number', 1);
        $this->getJson('/api/v1/reports?queue=needs_visit')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson("/api/v1/reports/{$this->report->uuid}")
            ->assertJsonPath('data.follow_up_cycle.follow_up_received', true)
            ->assertJsonPath('data.follow_up_cycle.follow_up_outcome', 'worsened')
            ->assertJsonPath('data.follow_up_cycle.can_schedule_follow_up', true)
            ->assertJsonPath('data.scheduled_revisit', false);

        // The next saved review clears the signal; an advised, verified case is not lost meanwhile.
        Carbon::setTestNow(now()->addMinute());
        $this->patchJson("/api/v1/reports/{$this->report->uuid}/review", [
            'notes' => 'Reviewed the returned visit.',
            'expected_version' => $report->lock_version,
        ])->assertOk();
        $this->getJson('/api/v1/reports?queue=needs_review')->assertOk()->assertJsonCount(0, 'data');
        Carbon::setTestNow();
    }

    public function test_a_returned_round_surfaces_even_when_the_case_was_already_verified(): void
    {
        $this->report->forceFill([
            'verification_outcome' => Report::VERIFICATION_OUTCOME_VERIFIED,
            'authority_classified_condition' => 'smut',
            'action_taken' => Report::ACTION_ADVISORY_PROVIDED,
        ])->save();
        $this->sendAdvisoryWithFollowUp($this->advisory(), $this->inspectorB)->assertOk();
        $this->assertSame(Report::VERIFICATION_OUTCOME_VERIFIED, $this->report->fresh()->verification_outcome);

        Carbon::setTestNow(now()->addMinute());
        $this->completeRound(FieldValidationAssignment::query()->firstOrFail(), 'improved');

        Sanctum::actingAs($this->reviewer);
        $this->getJson('/api/v1/reports?queue=needs_review')->assertOk()->assertJsonCount(1, 'data');
        Carbon::setTestNow();
    }

    public function test_a_later_round_requires_the_follow_up_outcome(): void
    {
        $this->sendAdvisoryWithFollowUp($this->advisory(), $this->inspectorB)->assertOk();
        $this->completeRound(FieldValidationAssignment::query()->firstOrFail(), 'unchanged');
        $this->sendAdvisoryWithFollowUp($this->advisory('Next'), $this->inspectorB)->assertOk();
        $roundTwo = FieldValidationAssignment::query()->where('round_number', 2)->firstOrFail();

        Sanctum::actingAs($this->inspectorB, ['assignment:complete']);
        $this->postJson("/api/v1/mobile/assignments/{$roundTwo->uuid}/completion", [
            'client_uuid' => fake()->uuid(),
            'field_observation' => 'Obs.',
            'field_finding' => 'Finding.',
            'action_taken' => 'Action.',
            'visited_at' => now()->toISOString(),
            'gps_outcome' => 'unavailable',
            'gps_attempted_at' => now()->toISOString(),
        ])->assertUnprocessable()->assertJsonValidationErrors('follow_up_outcome');
    }

    public function test_closing_the_case_retires_only_the_open_round(): void
    {
        $this->sendAdvisoryWithFollowUp($this->advisory(), $this->inspectorB)->assertOk();
        $this->completeRound(FieldValidationAssignment::query()->firstOrFail(), 'unchanged');
        $this->sendAdvisoryWithFollowUp($this->advisory('Next'), $this->inspectorB)->assertOk();
        $open = FieldValidationAssignment::query()->where('round_number', 2)->firstOrFail();
        $this->assertTrue($this->report->fresh()->scheduled_revisit);

        Sanctum::actingAs($this->reviewer);
        $this->patchJson("/api/v1/reports/{$this->report->uuid}/review", [
            'case_state' => Report::CASE_STATE_CLOSED,
            'expected_version' => $this->report->fresh()->lock_version,
        ])->assertOk();

        $this->assertFalse($this->report->fresh()->scheduled_revisit);
        $open->refresh();
        $this->assertNotNull($open->closed_at);
        $this->assertSame(FieldValidationAssignment::CLOSED_WITH_CASE, $open->closed_reason);
        $this->assertNull(FieldValidationAssignment::query()->where('round_number', 1)->value('closed_at'));
        $this->assertDatabaseCount('field_validation_completions', 1);

        // A late phone submission gets the case-closed receipt instead of retrying forever.
        Sanctum::actingAs($this->inspectorB, ['assignment:complete']);
        $this->post("/api/v1/mobile/assignments/{$open->uuid}/completion", [
            'client_uuid' => fake()->uuid(),
            'field_observation' => 'o', 'field_finding' => 'f', 'action_taken' => 'a',
            'visited_at' => now()->toISOString(), 'gps_outcome' => 'unavailable',
            'gps_attempted_at' => now()->toISOString(), 'follow_up_outcome' => 'unchanged',
        ])->assertConflict()->assertJsonPath('code', 'CASE_CLOSED');

        // Reopening never leaves the case claiming a visit nobody holds.
        Sanctum::actingAs($this->reviewer);
        $this->patchJson("/api/v1/reports/{$this->report->uuid}/review", [
            'case_state' => Report::CASE_STATE_OPEN,
            'expected_version' => $this->report->fresh()->lock_version,
        ])->assertOk();
        $this->assertSame(Report::FIELD_VALIDATION_STATE_COMPLETED, $this->report->fresh()->field_validation_state);
    }

    public function test_the_round_can_be_rescheduled_and_reassigned_with_version_and_claim_guards(): void
    {
        $this->sendAdvisoryWithFollowUp($this->advisory(), $this->inspectorB)->assertOk();
        $round = FieldValidationAssignment::query()->firstOrFail();
        $version = $this->report->fresh()->lock_version;
        $newDate = now('Asia/Manila')->addDays(14)->toDateString();
        $url = "/api/v1/reports/{$this->report->uuid}/validation-rounds/{$round->uuid}";

        Sanctum::actingAs($this->reviewer);
        $this->patchJson($url, ['expected_version' => $version + 5, 'target_visit_date' => $newDate])
            ->assertConflict()->assertJsonPath('code', 'VERSION_CONFLICT');
        $this->patchJson($url, ['expected_version' => $version])
            ->assertUnprocessable();

        $this->patchJson($url, [
            'expected_version' => $version,
            'target_visit_date' => $newDate,
            'assignee_uuid' => $this->inspectorA->uuid,
        ])->assertOk()
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('data.target_visit_date', $newDate)
            ->assertJsonPath('data.assignee.uuid', $this->inspectorA->uuid)
            ->assertJsonPath('data.round_number', 1)
            ->assertJsonPath('meta.report_version', $version + 1);

        // The same change repeated is a no-op success; nothing is bumped.
        $this->patchJson($url, [
            'expected_version' => $version + 1,
            'target_visit_date' => $newDate,
            'assignee_uuid' => $this->inspectorA->uuid,
        ])->assertOk()->assertJsonPath('meta.report_version', $version + 1);

        $this->assertSame(1, $this->inspectorB->notifications()->where('data->event_type', 'field_validation_assignment_reassigned')->count());
        $this->assertSame(1, $this->inspectorA->notifications()->where('data->event_type', FieldValidationAssignedNotification::EVENT_TYPE)->count());

        // Another reviewer's live claim blocks the change.
        $other = User::factory()->inDistrict($this->pilotDistrict())->reviewer()->create();
        Sanctum::actingAs($other);
        $this->postJson("/api/v1/reports/{$this->report->uuid}/review-claim")->assertOk();
        Sanctum::actingAs($this->reviewer);
        $this->patchJson($url, ['expected_version' => $version + 1, 'target_visit_date' => null])
            ->assertStatus(423)->assertJsonPath('code', 'REVIEW_CLAIMED');

        // Field reporters cannot manage rounds.
        Sanctum::actingAs($this->inspectorA);
        $this->patchJson($url, ['expected_version' => $version + 1, 'target_visit_date' => null])->assertForbidden();
    }

    public function test_withdrawing_a_round_returns_the_case_to_where_it_stood_and_is_idempotent(): void
    {
        $this->sendAdvisoryWithFollowUp($this->advisory(), $this->inspectorB)->assertOk();
        $round = FieldValidationAssignment::query()->firstOrFail();
        $version = $this->report->fresh()->lock_version;
        $url = "/api/v1/reports/{$this->report->uuid}/validation-rounds/{$round->uuid}/withdraw";

        Sanctum::actingAs($this->reviewer);
        $this->postJson($url, ['expected_version' => $version + 3])
            ->assertConflict()->assertJsonPath('code', 'VERSION_CONFLICT');
        $this->postJson($url, ['expected_version' => $version])
            ->assertOk()
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('data.status', 'withdrawn')
            ->assertJsonPath('data.closed_reason', FieldValidationAssignment::CLOSED_WITHDRAWN);
        $this->postJson($url, ['expected_version' => $version])->assertOk()->assertJsonPath('data.status', 'withdrawn');

        $report = $this->report->fresh();
        $this->assertFalse($report->scheduled_revisit);
        $this->assertSame(Report::FIELD_VALIDATION_STATE_UNASSIGNED, $report->field_validation_state);
        $this->assertSame($version + 1, $report->lock_version);
        $this->assertSame(1, $this->inspectorB->notifications()->where('data->event_type', 'field_validation_assignment_reassigned')->count());

        // The withdrawn visit leaves the phone and cannot be completed.
        Sanctum::actingAs($this->inspectorB, ['assignment:read', 'assignment:complete']);
        $this->getJson('/api/v1/mobile/assignments')->assertOk()->assertJsonCount(0, 'data');
        $this->postJson("/api/v1/mobile/assignments/{$round->uuid}/completion", [
            'client_uuid' => fake()->uuid(), 'field_observation' => 'o', 'field_finding' => 'f',
            'action_taken' => 'a', 'visited_at' => now()->toISOString(), 'gps_outcome' => 'unavailable',
            'gps_attempted_at' => now()->toISOString(),
        ])->assertNotFound()->assertJsonPath('code', 'VISIT_REMOVED');

        // The office can send a fresh round; numbering never reuses the withdrawn one.
        $this->sendAdvisoryWithFollowUp($this->advisory('Again'), $this->inspectorB)->assertOk()
            ->assertJsonPath('data.field_validation_assignment.round_number', 2);
    }

    public function test_a_completed_round_is_permanent_evidence(): void
    {
        $this->sendAdvisoryWithFollowUp($this->advisory(), $this->inspectorB)->assertOk();
        $round = FieldValidationAssignment::query()->firstOrFail();
        $staleVersion = $this->report->fresh()->lock_version;
        $this->completeRound($round, 'improved');
        $fresh = $this->report->fresh()->lock_version;
        $url = "/api/v1/reports/{$this->report->uuid}/validation-rounds/{$round->uuid}";

        Sanctum::actingAs($this->reviewer);
        // The inspector finished first: 409 for a stale page, 422 once the page knows.
        $this->postJson("{$url}/withdraw", ['expected_version' => $staleVersion])
            ->assertConflict()->assertJsonPath('code', 'ROUND_COMPLETED');
        $this->patchJson($url, ['expected_version' => $fresh, 'target_visit_date' => null])
            ->assertUnprocessable()->assertJsonPath('code', 'ROUND_IMMUTABLE');
        $this->postJson("{$url}/withdraw", ['expected_version' => $fresh])
            ->assertUnprocessable()->assertJsonPath('code', 'ROUND_IMMUTABLE');
        $this->assertDatabaseHas('field_validation_completions', ['assignment_id' => $round->getKey()]);
    }

    public function test_each_round_serves_its_own_photo_to_the_office_only(): void
    {
        $this->sendAdvisoryWithFollowUp($this->advisory(), $this->inspectorB)->assertOk();
        $roundOne = FieldValidationAssignment::query()->firstOrFail();
        Sanctum::actingAs($this->inspectorB, ['assignment:complete']);
        $this->post("/api/v1/mobile/assignments/{$roundOne->uuid}/completion", [
            'client_uuid' => fake()->uuid(), 'field_observation' => 'o', 'field_finding' => 'f',
            'action_taken' => 'a', 'visited_at' => now()->toISOString(), 'gps_outcome' => 'unavailable',
            'gps_attempted_at' => now()->toISOString(), 'follow_up_outcome' => 'improved',
            'fresh_photo' => UploadedFile::fake()->image('round-one.jpg'),
        ])->assertCreated();
        $this->sendAdvisoryWithFollowUp($this->advisory('Next'), $this->inspectorB)->assertOk();
        $roundTwo = FieldValidationAssignment::query()->where('round_number', 2)->firstOrFail();

        Sanctum::actingAs($this->reviewer);
        $detail = $this->getJson("/api/v1/reports/{$this->report->uuid}")->assertOk();
        $url = $detail->json('data.field_validation_rounds.0.completion.fresh_photo.round_url');
        $this->assertSame("/api/v1/reports/{$this->report->uuid}/validation-rounds/{$roundOne->uuid}/photo", $url);
        $this->get($url)->assertOk()->assertHeader('X-Content-Type-Options', 'nosniff');
        // The legacy route keeps serving the latest completed visit.
        $this->get("/api/v1/reports/{$this->report->uuid}/validation-photo")->assertOk();
        // No photo on a pending round; a round of another case is not reachable.
        $this->get("/api/v1/reports/{$this->report->uuid}/validation-rounds/{$roundTwo->uuid}/photo")->assertNotFound();
        $other = Report::factory()->inDistrict($this->pilotDistrict())->create();
        $this->get("/api/v1/reports/{$other->uuid}/validation-rounds/{$roundOne->uuid}/photo")->assertNotFound();

        Sanctum::actingAs($this->inspectorA);
        $this->get($url)->assertForbidden();
    }

    public function test_a_follow_up_round_syncs_immediately_with_context_and_the_previous_inspectors_visit(): void
    {
        $this->sendAdvisoryWithFollowUp($this->advisory('First'), $this->inspectorA)->assertOk();
        $roundOne = FieldValidationAssignment::query()->firstOrFail();
        Sanctum::actingAs($this->inspectorA, ['assignment:complete']);
        $this->post("/api/v1/mobile/assignments/{$roundOne->uuid}/completion", [
            'client_uuid' => fake()->uuid(), 'field_observation' => 'Round one observation',
            'field_finding' => 'Round one finding', 'action_taken' => 'a',
            'visited_at' => now()->subDay()->toISOString(), 'gps_outcome' => 'unavailable',
            'gps_attempted_at' => now()->toISOString(), 'follow_up_outcome' => 'unchanged',
            'fresh_photo' => UploadedFile::fake()->image('r1.jpg'),
        ])->assertCreated();

        $date = now('Asia/Manila')->addDays(14)->toDateString();
        $this->sendAdvisoryWithFollowUp($this->advisory('Second'), $this->inspectorB, $date)->assertOk();
        $roundTwo = FieldValidationAssignment::query()->where('round_number', 2)->firstOrFail();

        // Inspector B (a different person) receives round two straight away, as upcoming work.
        Sanctum::actingAs($this->inspectorB, ['assignment:read']);
        $row = $this->getJson('/api/v1/mobile/assignments')->assertOk()->assertJsonCount(1, 'data')->json('data.0');
        $this->assertSame($roundTwo->uuid, $row['uuid']);
        $this->assertSame(2, $row['round_number']);
        $this->assertSame('advisory_follow_up', $row['purpose']);
        $this->assertSame($date, $row['target_visit_date']);
        $this->assertSame('assigned', $row['field_validation_state']);
        $this->assertSame('Second', $row['advisory_context']['title']);
        $this->assertSame('Guidance: Second.', $row['advisory_context']['content']);
        $this->assertSame('Confirm the border rows were cleared.', $row['advisory_context']['reviewer_notes']);
        $this->assertCount(1, $row['prior_rounds']);
        $this->assertSame('Round one finding', $row['prior_rounds'][0]['field_finding']);
        $this->assertSame('unchanged', $row['prior_rounds'][0]['follow_up_outcome']);
        // previous_visit resolves round one on the same case even though A, not B, made it.
        $this->assertSame('Round one finding', $row['previous_visit']['field_finding']);
        $this->assertTrue($row['previous_visit']['fresh_photo_available']);
        $this->assertNotNull($row['previous_visit']['photo']);
        $this->get($row['previous_visit']['photo']['url'])->assertOk();

        // A's finished round travels inside round two, so it leaves A's own feed.
        Sanctum::actingAs($this->inspectorA, ['assignment:read']);
        $this->getJson('/api/v1/mobile/assignments')->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_the_feed_version_moves_when_a_follow_up_round_is_added(): void
    {
        $this->sendAdvisoryWithFollowUp($this->advisory(), $this->inspectorB)->assertOk();
        Sanctum::actingAs($this->inspectorB, ['assignment:read']);
        $before = $this->getJson('/api/v1/mobile/assignments')->json('sync.version');

        Sanctum::actingAs($this->reviewer);
        $round = FieldValidationAssignment::query()->firstOrFail();
        $this->patchJson("/api/v1/reports/{$this->report->uuid}/validation-rounds/{$round->uuid}", [
            'expected_version' => $this->report->fresh()->lock_version,
            'target_visit_date' => now('Asia/Manila')->addDays(30)->toDateString(),
        ])->assertOk();

        Sanctum::actingAs($this->inspectorB, ['assignment:read']);
        $this->assertNotSame($before, $this->getJson('/api/v1/mobile/assignments')->json('sync.version'));
    }

    public function test_a_prior_round_inspector_keeps_history_and_a_reassigned_away_inspector_loses_it(): void
    {
        $this->sendAdvisoryWithFollowUp($this->advisory(), $this->inspectorB)->assertOk();
        $this->completeRound(FieldValidationAssignment::query()->firstOrFail(), 'unchanged');
        $third = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create();
        $this->sendAdvisoryWithFollowUp($this->advisory('Second'), $third)->assertOk();

        $access = app(DistrictAccess::class);
        $report = $this->report->fresh();
        // B finished round one and keeps read access; C holds the live round.
        $this->assertTrue($access->report($this->inspectorB, $report, true));
        $this->assertTrue($access->report($third, $report, true));
        $this->assertFalse($access->report($this->inspectorB, $report, false));

        $this->assertSame(1, $this->inspectorB->notifications()->where('data->event_type', FieldValidationAssignedNotification::EVENT_TYPE)->count());
        Sanctum::actingAs($this->inspectorB, ['notification:read']);
        $this->getJson('/api/v1/mobile/notifications')->assertOk()
            ->assertJsonFragment(['event_type' => FieldValidationAssignedNotification::EVENT_TYPE]);

        // Hand round two to A: C loses the case at once.
        $roundTwo = FieldValidationAssignment::query()->where('round_number', 2)->firstOrFail();
        Sanctum::actingAs($this->reviewer);
        $this->patchJson("/api/v1/reports/{$this->report->uuid}/validation-rounds/{$roundTwo->uuid}", [
            'expected_version' => $report->lock_version,
            'assignee_uuid' => $this->inspectorA->uuid,
        ])->assertOk();
        $this->assertFalse($access->report($third, $report->fresh(), true));
        Sanctum::actingAs($third, ['notification:read']);
        $events = collect($this->getJson('/api/v1/mobile/notifications')->assertOk()->json('data'))->pluck('event_type')->all();
        $this->assertSame(['field_validation_assignment_reassigned'], array_values(array_unique($events)));
    }

    public function test_farmer_side_hears_only_about_advisories_and_closure_while_inspectors_hear_the_rest(): void
    {
        $this->sendAdvisoryWithFollowUp($this->advisory(), $this->inspectorB)->assertOk();
        $this->completeRound(FieldValidationAssignment::query()->firstOrFail(), 'improved');

        // The reporter (A) got the advisory but nothing about the internal visit scheduling.
        $types = $this->inspectorA->notifications()->pluck('data')->map(fn ($data) => $data['event_type'])->all();
        $this->assertSame(['advisory_available'], $types);

        Sanctum::actingAs($this->reviewer);
        $this->patchJson("/api/v1/reports/{$this->report->uuid}/review", [
            'case_state' => Report::CASE_STATE_CLOSED,
            'verification_outcome' => Report::VERIFICATION_OUTCOME_NOT_DETERMINED,
            'expected_version' => $this->report->fresh()->lock_version,
        ])->assertOk();

        // Closure reaches the reporter and the round's inspector.
        foreach ([$this->inspectorA, $this->inspectorB] as $user) {
            $this->assertSame(1, $user->notifications()->where('data->event_type', 'office_review_completed')->count());
        }
    }

    public function test_reminder_lead_time_settings_are_admin_only_validated_and_audited(): void
    {
        $district = $this->pilotDistrict();
        $admin = User::factory()->admin()->inDistrict($district)->create();

        Auth::forgetGuards();
        $this->actingAs($this->reviewer, 'web');
        $this->getJson('/api/v1/settings/follow-up-reminders')->assertForbidden();
        $this->putJson('/api/v1/settings/follow-up-reminders', ['value' => 2, 'unit' => 'days'])->assertForbidden();

        Auth::forgetGuards();
        $this->actingAs($admin, 'web');
        $this->getJson('/api/v1/settings/follow-up-reminders')
            ->assertOk()
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('data.lead_hours', 24)
            ->assertJsonPath('data.value', 1)
            ->assertJsonPath('data.unit', 'days')
            ->assertJsonPath('data.is_default', true)
            ->assertJsonPath('data.timezone', 'Asia/Manila');

        $this->putJson('/api/v1/settings/follow-up-reminders', ['value' => 2, 'unit' => 'days'])
            ->assertOk()
            ->assertJsonPath('data.lead_hours', 48)
            ->assertJsonPath('data.unit', 'days')
            ->assertJsonPath('data.is_default', false);
        $this->putJson('/api/v1/settings/follow-up-reminders', ['value' => 6, 'unit' => 'hours'])
            ->assertOk()->assertJsonPath('data.lead_hours', 6);
        $this->putJson('/api/v1/settings/follow-up-reminders', ['value' => 168, 'unit' => 'hours'])->assertOk();

        foreach ([
            ['value' => 8, 'unit' => 'days'],
            ['value' => 169, 'unit' => 'hours'],
            ['value' => 0, 'unit' => 'hours'],
            ['value' => 1, 'unit' => 'weeks'],
            ['unit' => 'hours'],
        ] as $invalid) {
            $this->putJson('/api/v1/settings/follow-up-reminders', $invalid)->assertUnprocessable();
        }

        $this->assertDatabaseHas('district_reporting_settings', [
            'district_id' => $district->id,
            'follow_up_reminder_lead_hours' => 168,
            'updated_by_id' => $admin->id,
        ]);
        $this->assertSame(3, SecurityAudit::query()
            ->where('action', 'follow_up_reminder_settings_changed')
            ->where('actor_id', $admin->id)
            ->count());
        // Saving the reminder never touches the weekly report schedule.
        $this->assertDatabaseHas('district_reporting_settings', ['district_id' => $district->id, 'reminder_day' => null]);
    }

    public function test_the_reminder_fires_once_at_the_lead_time_and_follows_reschedules_and_suppression(): void
    {
        $manilaDate = now('Asia/Manila')->addDays(10)->toDateString();
        Carbon::setTestNow(Carbon::parse("{$manilaDate} 00:00:00", 'Asia/Manila')->subDays(9));
        $this->sendAdvisoryWithFollowUp($this->advisory(), $this->inspectorB, $manilaDate)->assertOk();
        $round = FieldValidationAssignment::query()->firstOrFail();
        $remindersOf = fn (User $user) => $user->notifications()->where('data->event_type', FollowUpReminderNotification::EVENT_TYPE)->get();

        // Default lead is 24 hours: nothing before 8:00 AM the day prior, one reminder at it.
        Carbon::setTestNow(Carbon::parse("{$manilaDate} 08:00:00", 'Asia/Manila')->subDay()->subMinute());
        $this->artisan('notifications:derive-follow-up-due')->assertSuccessful();
        $this->assertCount(0, $remindersOf($this->inspectorB));

        Carbon::setTestNow(Carbon::parse("{$manilaDate} 08:00:00", 'Asia/Manila')->subDay());
        $this->artisan('notifications:derive-follow-up-due')->assertSuccessful();
        $this->artisan('notifications:derive-follow-up-due')->assertSuccessful();
        $reminders = $remindersOf($this->inspectorB);
        $this->assertCount(1, $reminders);
        $this->assertSame($round->uuid, $reminders->first()->data['assignment_uuid']);
        $this->assertSame($manilaDate, $reminders->first()->data['target_visit_date']);
        $this->assertSame('reminder', $reminders->first()->category);
        // Only the assigned inspector is reminded, and it is not the overdue alert.
        $this->assertSame(0, $this->reviewer->notifications()->where('data->event_type', FollowUpReminderNotification::EVENT_TYPE)->count());
        $this->assertSame(0, DatabaseNotification::query()->where('data->event_type', FollowUpDueNotification::EVENT_TYPE)->count());

        // Rescheduling creates a fresh reminder key for the new date, never a duplicate for the old.
        $newDate = Carbon::parse($manilaDate, 'Asia/Manila')->addDays(5)->toDateString();
        Sanctum::actingAs($this->reviewer);
        $this->patchJson("/api/v1/reports/{$this->report->uuid}/validation-rounds/{$round->uuid}", [
            'expected_version' => $this->report->fresh()->lock_version,
            'target_visit_date' => $newDate,
        ])->assertOk();
        $this->artisan('notifications:derive-follow-up-due')->assertSuccessful();
        $this->assertCount(1, $remindersOf($this->inspectorB));
        Carbon::setTestNow(Carbon::parse("{$newDate} 08:00:00", 'Asia/Manila')->subDay());
        $this->artisan('notifications:derive-follow-up-due')->assertSuccessful();
        $this->assertCount(2, $remindersOf($this->inspectorB));

        // An admin-set lead time moves the trigger (6 hours: 2:00 AM on the day).
        $admin = User::factory()->admin()->inDistrict($this->pilotDistrict())->create();
        Auth::forgetGuards();
        $this->actingAs($admin, 'web');
        $this->putJson('/api/v1/settings/follow-up-reminders', ['value' => 6, 'unit' => 'hours'])->assertOk();
        $lateDate = Carbon::parse($newDate, 'Asia/Manila')->addDays(5)->toDateString();
        Auth::forgetGuards();
        Sanctum::actingAs($this->reviewer);
        $this->patchJson("/api/v1/reports/{$this->report->uuid}/validation-rounds/{$round->uuid}", [
            'expected_version' => $this->report->fresh()->lock_version,
            'target_visit_date' => $lateDate,
        ])->assertOk();
        Carbon::setTestNow(Carbon::parse("{$lateDate} 01:59:00", 'Asia/Manila'));
        $this->artisan('notifications:derive-follow-up-due')->assertSuccessful();
        $this->assertCount(2, $remindersOf($this->inspectorB));
        Carbon::setTestNow(Carbon::parse("{$lateDate} 02:00:00", 'Asia/Manila'));
        $this->artisan('notifications:derive-follow-up-due')->assertSuccessful();
        $this->assertCount(3, $remindersOf($this->inspectorB));

        Carbon::setTestNow();
    }

    public function test_a_completed_withdrawn_or_closed_round_is_never_reminded_or_flagged_overdue(): void
    {
        $date = now('Asia/Manila')->addDay()->toDateString();
        $this->sendAdvisoryWithFollowUp($this->advisory(), $this->inspectorB, $date)->assertOk();
        $this->completeRound(FieldValidationAssignment::query()->firstOrFail(), 'improved');

        $withdrawnReport = Report::factory()->inDistrict($this->pilotDistrict())->create([
            'reporter_id' => $this->inspectorA->getKey(),
        ]);
        $closedReport = Report::factory()->inDistrict($this->pilotDistrict())->create([
            'reporter_id' => $this->inspectorA->getKey(),
        ]);
        foreach ([$withdrawnReport, $closedReport] as $other) {
            Sanctum::actingAs($this->reviewer);
            $this->patchJson("/api/v1/reports/{$other->uuid}/review", [
                'action_taken' => Report::ACTION_TECHNICAL_ASSISTANCE_PROVIDED,
                'notes' => 'Guided the farmer.',
                'follow_up' => ['assignee_uuid' => $this->inspectorB->uuid, 'target_visit_date' => $date],
                'expected_version' => $other->lock_version,
            ])->assertOk();
        }
        $round = FieldValidationAssignment::query()->where('report_id', $withdrawnReport->getKey())->firstOrFail();
        $this->postJson("/api/v1/reports/{$withdrawnReport->uuid}/validation-rounds/{$round->uuid}/withdraw", [
            'expected_version' => $withdrawnReport->fresh()->lock_version,
        ])->assertOk();
        $this->patchJson("/api/v1/reports/{$closedReport->uuid}/review", [
            'case_state' => Report::CASE_STATE_CLOSED,
            'expected_version' => $closedReport->fresh()->lock_version,
        ])->assertOk();

        // Even with a long lead time, all three are suppressed.
        $this->travelTo(now('Asia/Manila')->addDay()->setTime(7, 0));
        $this->artisan('notifications:derive-follow-up-due')->assertSuccessful();
        $this->assertSame(0, DatabaseNotification::query()->where('data->event_type', FollowUpReminderNotification::EVENT_TYPE)->count());

        // Past the date, a completed round 1 is not "overdue" either.
        $this->travelTo(now('Asia/Manila')->addDays(3));
        $this->artisan('notifications:derive-follow-up-due')->assertSuccessful();
        $this->assertSame(0, DatabaseNotification::query()->where('data->event_type', FollowUpDueNotification::EVENT_TYPE)->count());
    }

    public function test_the_reminder_push_copy_carries_the_reference_code_only(): void
    {
        $this->assertTrue(NotificationTaxonomy::isPushEvent(FollowUpReminderNotification::EVENT_TYPE));
        $copy = NotificationTaxonomy::pushCopy(FollowUpReminderNotification::EVENT_TYPE, 'CG-2026-0418');
        $this->assertSame('Follow-up reminder', $copy['title']);
        $this->assertSame('CG-2026-0418: a follow-up visit is coming up', $copy['body']);
        $this->assertSame(['category' => 'reminder', 'priority' => 'normal'], NotificationTaxonomy::classify(FollowUpReminderNotification::EVENT_TYPE));
        $this->assertSame('open_assignment', NotificationTaxonomy::primaryActionId(FollowUpReminderNotification::EVENT_TYPE));
    }

    public function test_the_report_list_and_detail_keep_working_for_a_case_without_rounds(): void
    {
        Sanctum::actingAs($this->reviewer);
        $this->getJson('/api/v1/reports')->assertOk()
            ->assertJsonPath('data.0.follow_up.received', false)
            ->assertJsonPath('data.0.follow_up.round_number', null);
        $this->getJson("/api/v1/reports/{$this->report->uuid}")->assertOk()
            ->assertJsonPath('data.field_validation_assignment', null)
            ->assertJsonCount(0, 'data.field_validation_rounds')
            ->assertJsonPath('data.follow_up_cycle.can_schedule_follow_up', true)
            ->assertJsonPath('data.follow_up_cycle.current_round', null);
    }

    public function test_a_completion_by_a_prior_round_inspector_cannot_overwrite_the_current_round(): void
    {
        $this->sendAdvisoryWithFollowUp($this->advisory(), $this->inspectorB)->assertOk();
        $roundOne = FieldValidationAssignment::query()->firstOrFail();
        $this->completeRound($roundOne, 'unchanged');
        $this->sendAdvisoryWithFollowUp($this->advisory('Next'), $this->inspectorA)->assertOk();

        // B holds only the finished round: a different completion is refused.
        Sanctum::actingAs($this->inspectorB, ['assignment:complete']);
        $this->post("/api/v1/mobile/assignments/{$roundOne->uuid}/completion", [
            'client_uuid' => fake()->uuid(), 'field_observation' => 'o', 'field_finding' => 'f',
            'action_taken' => 'a', 'visited_at' => now()->toISOString(), 'gps_outcome' => 'unavailable',
            'gps_attempted_at' => now()->toISOString(), 'follow_up_outcome' => 'worsened',
        ])->assertConflict()->assertJsonPath('code', 'COMPLETED_ELSEWHERE');
        $this->assertSame(1, FieldValidationCompletion::query()->count());
    }
}
