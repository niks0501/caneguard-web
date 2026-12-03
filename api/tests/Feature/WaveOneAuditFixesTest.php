<?php

namespace Tests\Feature;

use App\Actions\Reports\AssessIdentificationGap;
use App\Models\Advisory;
use App\Models\FieldValidationAssignment;
use App\Models\Report;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * Audit wave 1: INV-01 (editing a visit keeps the verdict), INV-02 (reopen and
 * assign in one review), INV-03 (identification gap on closed cases).
 */
class WaveOneAuditFixesTest extends TestCase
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

    private function review(array $payload)
    {
        Sanctum::actingAs($this->reviewer);

        return $this->patchJson("/api/v1/reports/{$this->report->uuid}/review", [
            ...$payload,
            'expected_version' => $this->report->fresh()->lock_version,
        ]);
    }

    private function completeRound(FieldValidationAssignment $round)
    {
        Sanctum::actingAs($round->assignee, ['assignment:complete']);

        return $this->post("/api/v1/mobile/assignments/{$round->uuid}/completion", [
            'client_uuid' => fake()->uuid(),
            'field_observation' => 'Fresh observation.',
            'field_finding' => 'Adjacent row shows new whips.',
            'action_taken' => 'Checked the border rows.',
            'visited_at' => now()->toISOString(),
            'gps_outcome' => 'unavailable',
            'gps_attempted_at' => now()->toISOString(),
            'follow_up_outcome' => 'unchanged',
        ]);
    }

    public function test_reassigning_an_advisory_follow_up_round_through_review_keeps_the_verified_outcome(): void
    {
        $advisory = Advisory::factory()->validated()->create();
        $this->report->forceFill(['verification_outcome' => Report::VERIFICATION_OUTCOME_VERIFIED])->saveQuietly();
        $this->review([
            'action_taken' => Report::ACTION_ADVISORY_PROVIDED,
            'advisory_uuid' => $advisory->uuid,
            'follow_up' => ['assignee_uuid' => $this->inspectorA->uuid],
        ])->assertOk();

        // The old drawer path: assignee only, no follow_up key.
        $this->review([
            'field_validation_state' => Report::FIELD_VALIDATION_STATE_ASSIGNED,
            'field_validation_assignee_uuid' => $this->inspectorB->uuid,
            'notes' => 'Reassigned.',
        ])->assertOk()->assertJsonPath('data.lifecycle.verification_outcome', Report::VERIFICATION_OUTCOME_VERIFIED);

        $this->assertSame(Report::VERIFICATION_OUTCOME_VERIFIED, $this->report->fresh()->verification_outcome);
        $this->assertSame($this->inspectorB->getKey(), FieldValidationAssignment::query()->firstOrFail()->assignee_id);
    }

    public function test_a_first_round_assignment_still_resets_the_outcome_to_not_determined(): void
    {
        $this->report->forceFill(['verification_outcome' => Report::VERIFICATION_OUTCOME_UNABLE_TO_VERIFY])->saveQuietly();

        $this->review([
            'field_validation_state' => Report::FIELD_VALIDATION_STATE_ASSIGNED,
            'field_validation_assignee_uuid' => $this->inspectorA->uuid,
        ])->assertOk();

        $this->assertSame(Report::VERIFICATION_OUTCOME_NOT_DETERMINED, $this->report->fresh()->verification_outcome);
    }

    public function test_editing_a_round_in_place_never_touches_the_verdict(): void
    {
        $advisory = Advisory::factory()->validated()->create();
        $this->report->forceFill(['verification_outcome' => Report::VERIFICATION_OUTCOME_VERIFIED])->saveQuietly();
        $this->review([
            'action_taken' => Report::ACTION_ADVISORY_PROVIDED,
            'advisory_uuid' => $advisory->uuid,
            'follow_up' => ['assignee_uuid' => $this->inspectorA->uuid],
        ])->assertOk();
        $round = FieldValidationAssignment::query()->firstOrFail();

        $this->patchJson("/api/v1/reports/{$this->report->uuid}/validation-rounds/{$round->uuid}", [
            'expected_version' => $this->report->fresh()->lock_version,
            'assignee_uuid' => $this->inspectorB->uuid,
        ])->assertOk()->assertJsonPath('data.assignee.uuid', $this->inspectorB->uuid);

        $this->assertSame(Report::VERIFICATION_OUTCOME_VERIFIED, $this->report->fresh()->verification_outcome);
    }

    public function test_reopen_and_assign_in_one_review_keeps_the_assignment_with_no_prior_completion(): void
    {
        $this->review(['field_validation_assignee_uuid' => $this->inspectorA->uuid])->assertOk();
        $this->review(['case_state' => Report::CASE_STATE_CLOSED])->assertOk();
        $this->assertSame(FieldValidationAssignment::CLOSED_WITH_CASE, FieldValidationAssignment::query()->firstOrFail()->closed_reason);

        $this->review([
            'case_state' => Report::CASE_STATE_OPEN,
            'field_validation_assignee_uuid' => $this->inspectorB->uuid,
        ])->assertOk()
            ->assertJsonPath('data.lifecycle.case_state', Report::CASE_STATE_OPEN)
            ->assertJsonPath('data.lifecycle.field_validation_state', Report::FIELD_VALIDATION_STATE_ASSIGNED);

        $report = $this->report->fresh();
        $this->assertSame(Report::FIELD_VALIDATION_STATE_ASSIGNED, $report->field_validation_state);
        $round = FieldValidationAssignment::query()->where('round_number', 2)->firstOrFail();
        $this->assertNull($round->closed_at);
        $this->assertSame($this->inspectorB->getKey(), $round->assignee_id);

        $this->completeRound($round)->assertCreated();
    }

    public function test_reopen_and_assign_after_a_completed_round_does_not_answer_completed_elsewhere(): void
    {
        $this->review(['field_validation_assignee_uuid' => $this->inspectorA->uuid])->assertOk();
        $this->completeRound(FieldValidationAssignment::query()->where('round_number', 1)->firstOrFail())->assertCreated();
        // Round 2 is out when the case closes, so the closure retires it.
        $this->review(['field_validation_assignee_uuid' => $this->inspectorA->uuid])->assertOk();
        $this->review(['case_state' => Report::CASE_STATE_CLOSED])->assertOk();

        $this->review([
            'case_state' => Report::CASE_STATE_OPEN,
            'field_validation_assignee_uuid' => $this->inspectorB->uuid,
        ])->assertOk()->assertJsonPath('data.lifecycle.field_validation_state', Report::FIELD_VALIDATION_STATE_ASSIGNED);
        $this->assertSame(Report::FIELD_VALIDATION_STATE_ASSIGNED, $this->report->fresh()->field_validation_state);

        $round = FieldValidationAssignment::query()->where('round_number', 3)->firstOrFail();
        $this->completeRound($round)->assertCreated();
        $this->assertSame(Report::FIELD_VALIDATION_STATE_COMPLETED, $this->report->fresh()->field_validation_state);
    }

    public function test_a_plain_reopen_still_reconciles_a_retired_round(): void
    {
        $this->review(['field_validation_assignee_uuid' => $this->inspectorA->uuid])->assertOk();
        $this->review(['case_state' => Report::CASE_STATE_CLOSED])->assertOk();
        $this->review(['case_state' => Report::CASE_STATE_OPEN])->assertOk();

        $this->assertNotSame(Report::FIELD_VALIDATION_STATE_ASSIGNED, $this->report->fresh()->field_validation_state);
    }

    /** @return array<string, array{0: string, 1: ?string, 2: string, 3: string}> */
    public static function identificationCases(): array
    {
        return [
            'closed, unable to classify' => [Report::CASE_STATE_CLOSED, Report::AUTHORITY_CONDITION_UNABLE_TO_CLASSIFY, Report::VERIFICATION_OUTCOME_NOT_DETERMINED, 'unidentified'],
            'closed, no condition' => [Report::CASE_STATE_CLOSED, null, Report::VERIFICATION_OUTCOME_NOT_DETERMINED, 'unidentified'],
            'closed, unable to verify' => [Report::CASE_STATE_CLOSED, Report::AUTHORITY_CONDITION_RUST, Report::VERIFICATION_OUTCOME_UNABLE_TO_VERIFY, 'unidentified'],
            'open, unable to classify' => [Report::CASE_STATE_OPEN, Report::AUTHORITY_CONDITION_UNABLE_TO_CLASSIFY, Report::VERIFICATION_OUTCOME_NOT_DETERMINED, 'unidentified'],
            'closed, verified' => [Report::CASE_STATE_CLOSED, Report::AUTHORITY_CONDITION_RUST, Report::VERIFICATION_OUTCOME_VERIFIED, 'identified'],
        ];
    }

    #[DataProvider('identificationCases')]
    public function test_identification_gap_never_calls_unverified_closed_cases_identified(string $caseState, ?string $condition, string $verification, string $expected): void
    {
        $report = Report::factory()->make([
            'case_state' => $caseState,
            'authority_classified_condition' => $condition,
            'verification_outcome' => $verification,
            'mismatch_reported' => false,
            'checklist_consistency' => 'consistent',
        ]);

        $result = app(AssessIdentificationGap::class)->handle($report);

        $this->assertSame($expected, $result['state']);
        $this->assertSame($expected === 'identified', $result['reasons'] === []);
    }
}
