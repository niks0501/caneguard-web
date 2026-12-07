<?php

namespace Tests\Feature;

use App\Models\Report;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class PossibleDuplicateWorkflowTest extends TestCase
{
    use RefreshDatabase;

    public function test_approved_pair_dismissal_is_shared_symmetric_and_reversible(): void
    {
        $district = $this->pilotDistrict();
        $time = CarbonImmutable::parse('2026-08-29T10:00:00Z');
        $attributes = ['predicted_label' => Report::LABEL_RUST, 'final_latitude' => 14.0667, 'final_longitude' => 120.6319, 'submitted_at' => $time];
        $first = Report::factory()->inDistrict($district)->create($attributes);
        $second = Report::factory()->inDistrict($district)->create($attributes);
        Sanctum::actingAs(User::factory()->inDistrict($district)->reviewer()->create());

        $this->postJson("/api/v1/reports/{$first->uuid}/possible-matches/{$second->uuid}/dismiss")->assertNoContent();
        $this->postJson("/api/v1/reports/{$second->uuid}/possible-matches/{$first->uuid}/dismiss")->assertNoContent();
        Sanctum::actingAs(User::factory()->inDistrict($district)->reviewer()->create());
        $this->getJson("/api/v1/reports/{$second->uuid}/possible-matches")
            ->assertOk()->assertJsonCount(0, 'data')->assertJsonPath('dismissed.0.case.uuid', $first->uuid);
        $this->assertDatabaseCount('report_duplicate_dismissals', 1);
        $this->deleteJson("/api/v1/reports/{$second->uuid}/possible-matches/{$first->uuid}/dismiss")->assertNoContent();
        $this->getJson("/api/v1/reports/{$first->uuid}/possible-matches")
            ->assertOk()->assertJsonPath('data.0.case.uuid', $second->uuid)->assertJsonCount(0, 'dismissed');
        $this->assertDatabaseCount('reports', 2);
    }

    public function test_approved_link_is_visible_on_both_records_and_unlink_reopens_without_deleting(): void
    {
        $district = $this->pilotDistrict();
        $original = Report::factory()->inDistrict($district)->create();
        $duplicate = Report::factory()->inDistrict($district)->create();
        Sanctum::actingAs(User::factory()->inDistrict($district)->reviewer()->create());

        $this->postJson("/api/v1/reports/{$duplicate->uuid}/duplicate-link", [
            'canonical_report_uuid' => $original->uuid, 'close_duplicate' => true, 'expected_version' => 0,
        ])->assertOk()->assertJsonPath('data.lifecycle.case_state', Report::CASE_STATE_CLOSED);
        $this->getJson("/api/v1/reports/{$original->uuid}")->assertOk()
            ->assertJsonPath('data.duplicate_linkage.linked_duplicates.0.uuid', $duplicate->uuid);
        $history = $this->getJson("/api/v1/reports/{$duplicate->uuid}")->assertOk()->json('data.case_history.entries');
        $link = collect($history)->firstWhere('type', 'duplicate_link');
        $this->assertNotNull($link);
        $this->assertStringContainsString($original->reference_code, json_encode($link));
        $this->assertStringNotContainsString($original->uuid, json_encode($link));
        $this->deleteJson("/api/v1/reports/{$duplicate->uuid}/duplicate-link", ['expected_version' => 1, 'reopen' => true])
            ->assertOk()->assertJsonPath('data.lifecycle.case_state', Report::CASE_STATE_OPEN)
            ->assertJsonPath('data.duplicate_linkage.is_duplicate', false);
        $this->assertDatabaseCount('reports', 2);
    }

    public function test_approved_unlink_reopen_rejects_completed_evidence_and_another_reviewers_lock(): void
    {
        $district = $this->pilotDistrict();
        $reviewer = User::factory()->inDistrict($district)->reviewer()->create();
        $other = User::factory()->inDistrict($district)->reviewer()->create();
        $original = Report::factory()->inDistrict($district)->create();
        $duplicate = Report::factory()->inDistrict($district)->create();
        Sanctum::actingAs($reviewer);
        $this->postJson("/api/v1/reports/{$duplicate->uuid}/duplicate-link", [
            'canonical_report_uuid' => $original->uuid, 'close_duplicate' => true, 'expected_version' => 0,
        ])->assertOk();
        $duplicate->update(['field_validation_state' => Report::FIELD_VALIDATION_STATE_COMPLETED]);
        $this->deleteJson("/api/v1/reports/{$duplicate->uuid}/duplicate-link", ['expected_version' => 1, 'reopen' => true])
            ->assertUnprocessable()->assertJsonValidationErrors('field_validation_state');
        $duplicate->update(['field_validation_state' => Report::FIELD_VALIDATION_STATE_UNASSIGNED,
            'review_claimed_by_id' => $other->id, 'review_claim_expires_at' => now()->addMinutes(10)]);
        $this->deleteJson("/api/v1/reports/{$duplicate->uuid}/duplicate-link", ['expected_version' => 1, 'reopen' => true])->assertStatus(423);
        $this->assertDatabaseHas('reports', ['id' => $duplicate->id, 'canonical_report_id' => $original->id,
            'case_state' => Report::CASE_STATE_CLOSED, 'lock_version' => 1]);
    }

    public function test_approved_web_window_uses_submission_time_and_omits_linked_cases(): void
    {
        $district = $this->pilotDistrict();
        $time = CarbonImmutable::parse('2026-01-10T10:00:00Z');
        $attributes = ['predicted_label' => Report::LABEL_RUST, 'final_latitude' => 14.0667, 'final_longitude' => 120.6319];
        $current = Report::factory()->inDistrict($district)->create($attributes + ['submitted_at' => $time]);
        $earlier = Report::factory()->inDistrict($district)->create($attributes + ['submitted_at' => $time->subHours(71)]);
        $later = Report::factory()->inDistrict($district)->create($attributes + ['submitted_at' => $time->addHours(71)]);
        Report::factory()->inDistrict($district)->create($attributes + ['submitted_at' => $time->addHours(2), 'canonical_report_id' => $earlier->id]);
        Sanctum::actingAs(User::factory()->inDistrict($district)->reviewer()->create());

        $response = $this->getJson("/api/v1/reports/{$current->uuid}/possible-matches")->assertOk()->assertJsonCount(2, 'data');
        $this->assertEqualsCanonicalizing([$earlier->uuid, $later->uuid], array_column(array_column($response->json('data'), 'case'), 'uuid'));
    }
}
