<?php

namespace Tests\Feature;

use App\Models\FieldValidationAssignment;
use App\Models\Report;
use App\Models\SecurityAudit;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * BAT 405 Home dashboard: the Needs attention slice, the Barangay and Status
 * cross-filters, and the office targets. The intent is that a card number
 * equals the rows behind its Cases drill-down, so every count here is compared
 * with the matching /reports list.
 */
class DashboardAttentionTest extends TestCase
{
    use RefreshDatabase;

    private const QUEUES = ['needs_review', 'needs_visit', 'follow_up_due', 'upcoming', 'unverified_no_active_work'];

    protected function tearDown(): void
    {
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }

    /** One open case per queue shape, spread over two barangays. */
    private function seedCases(User $reviewer): void
    {
        CarbonImmutable::setTestNow('2026-09-10 09:00:00');
        $assignee = User::factory()->fieldReporter()->create();

        // Waiting for review: three days and one day old.
        Report::factory()->create([
            'reference_code' => 'CG-ATT-REVIEW-OLD',
            'barangay' => 'Aga',
            'case_state' => Report::CASE_STATE_OPEN,
            'verification_outcome' => Report::VERIFICATION_OUTCOME_NOT_DETERMINED,
            'field_validation_state' => Report::FIELD_VALIDATION_STATE_UNASSIGNED,
            'referral_state' => Report::REFERRAL_STATE_NOT_REFERRED,
            'review_status' => Report::STATUS_SUBMITTED_UNVERIFIED,
            'submitted_at' => CarbonImmutable::parse('2026-09-07 02:00:00'),
        ]);
        Report::factory()->create([
            'reference_code' => 'CG-ATT-REVIEW-NEW',
            'barangay' => 'Banilad',
            'case_state' => Report::CASE_STATE_OPEN,
            'verification_outcome' => Report::VERIFICATION_OUTCOME_NOT_DETERMINED,
            'field_validation_state' => Report::FIELD_VALIDATION_STATE_UNASSIGNED,
            'referral_state' => Report::REFERRAL_STATE_NOT_REFERRED,
            'review_status' => Report::STATUS_SUBMITTED_UNVERIFIED,
            'submitted_at' => CarbonImmutable::parse('2026-09-09 02:00:00'),
        ]);

        // A field visit four days past its target date, and one still ahead.
        foreach ([['CG-ATT-VISIT-LATE', 'Aga', '2026-09-06'], ['CG-ATT-VISIT-AHEAD', 'Banilad', '2026-09-14']] as [$ref, $barangay, $target]) {
            $report = Report::factory()->create([
                'reference_code' => $ref,
                'barangay' => $barangay,
                'case_state' => Report::CASE_STATE_OPEN,
                'verification_outcome' => Report::VERIFICATION_OUTCOME_NOT_DETERMINED,
                'field_validation_state' => Report::FIELD_VALIDATION_STATE_ASSIGNED,
                'review_status' => Report::STATUS_FOR_FIELD_VALIDATION,
            ]);
            FieldValidationAssignment::factory()->create([
                'report_id' => $report->getKey(),
                'assignee_id' => $assignee->getKey(),
                'assigned_by_id' => $reviewer->getKey(),
                'target_visit_date' => $target,
            ]);
        }
    }

    public function test_every_queue_count_equals_the_cases_rows_behind_it_with_and_without_filters(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        $this->seedCases($reviewer);
        Sanctum::actingAs($reviewer);

        foreach ([[], ['barangay' => 'Aga']] as $filters) {
            $summary = $this->getJson('/api/v1/dashboard/summary?'.http_build_query(['include' => 'queues'] + $filters))
                ->assertOk();
            foreach (self::QUEUES as $queue) {
                $rows = $this->getJson('/api/v1/reports?'.http_build_query(['queue' => $queue] + $filters))
                    ->assertOk()
                    ->json('meta.total');
                $this->assertSame($rows, $summary->json("data.queues.$queue"), "$queue with ".json_encode($filters));
            }
        }
    }

    public function test_attention_groups_report_totals_oldest_wait_and_a_capped_item_list(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        $this->seedCases($reviewer);
        Sanctum::actingAs($reviewer);

        $data = $this->getJson('/api/v1/dashboard/summary?include=attention')->assertOk()->json('data.attention');

        $this->assertSame(1, $data['overdue_visits']['total']);
        $this->assertSame(4, $data['overdue_visits']['oldest_days']);
        $this->assertSame('CG-ATT-VISIT-LATE', $data['overdue_visits']['items'][0]['reference_code']);
        $this->assertSame(4, $data['overdue_visits']['items'][0]['days']);

        $this->assertSame(2, $data['unreviewed']['total']);
        $this->assertSame(3, $data['unreviewed']['oldest_days']);
        // Longest wait first.
        $this->assertSame(
            ['CG-ATT-REVIEW-OLD', 'CG-ATT-REVIEW-NEW'],
            array_column($data['unreviewed']['items'], 'reference_code'),
        );
        $this->assertSame(0, $data['unassigned']['total']);
        $this->assertNull($data['unassigned']['oldest_days']);
    }

    public function test_barangay_and_status_filters_narrow_the_attention_slice(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        $this->seedCases($reviewer);
        Sanctum::actingAs($reviewer);

        $banilad = $this->getJson('/api/v1/dashboard/summary?include=attention&barangay=Banilad')
            ->assertOk()->json('data.attention');
        $this->assertSame(0, $banilad['overdue_visits']['total']);
        $this->assertSame(1, $banilad['unreviewed']['total']);

        $fieldValidation = $this->getJson('/api/v1/dashboard/summary?include=attention&workflow_status=field_validation')
            ->assertOk()->json('data.attention');
        $this->assertSame(1, $fieldValidation['overdue_visits']['total']);
        $this->assertSame(0, $fieldValidation['unreviewed']['total']);

        $this->getJson('/api/v1/dashboard/summary?include=attention&workflow_status=not-a-status')
            ->assertUnprocessable();
    }

    public function test_targets_use_the_system_review_default_and_no_invented_assignment_target(): void
    {
        Sanctum::actingAs(User::factory()->reviewer()->create());

        $this->getJson('/api/v1/dashboard/summary?include=attention')
            ->assertOk()
            ->assertJsonPath('data.targets.review_days', 3)
            ->assertJsonPath('data.targets.review_days_configured', false)
            ->assertJsonPath('data.targets.unassigned_days', null);
    }

    public function test_only_an_admin_saves_office_targets_and_the_change_is_audited(): void
    {
        $district = $this->pilotDistrict();
        Sanctum::actingAs(User::factory()->inDistrict($district)->reviewer()->create());
        $this->putJson('/api/v1/dashboard/targets', ['review_target_days' => 2])->assertForbidden();

        $admin = User::factory()->inDistrict($district)->admin()->create();
        Sanctum::actingAs($admin);
        $this->putJson('/api/v1/dashboard/targets', ['review_target_days' => 0])->assertUnprocessable();
        $this->putJson('/api/v1/dashboard/targets', ['review_target_days' => 2, 'unassigned_target_days' => 5])
            ->assertOk()
            ->assertJsonPath('data.review_target_days', 2)
            ->assertJsonPath('data.unassigned_target_days', 5);

        $this->assertTrue(
            SecurityAudit::query()->where('actor_id', $admin->id)->where('action', 'dashboard_targets_changed')->exists(),
        );

        Sanctum::actingAs(User::factory()->inDistrict($district)->reviewer()->create());
        $this->getJson('/api/v1/dashboard/summary?include=attention')
            ->assertOk()
            ->assertJsonPath('data.targets.review_days', 2)
            ->assertJsonPath('data.targets.review_days_configured', true)
            ->assertJsonPath('data.targets.unassigned_days', 5);
    }

    public function test_workload_by_stage_equals_the_cases_rows_for_the_same_period_and_barangay(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        $this->seedCases($reviewer);
        Sanctum::actingAs($reviewer);

        foreach ([[], ['barangay' => 'Aga']] as $filters) {
            $query = ['from' => '2026-09-01', 'to' => '2026-09-10', 'granularity' => 'day'] + $filters;
            $stages = $this->getJson('/api/v1/reports/analytics?'.http_build_query($query))
                ->assertOk()
                ->json('data.workload_by_stage');

            $this->assertCount(6, $stages);
            foreach ($stages as $stage) {
                $rows = $this->getJson('/api/v1/reports?'.http_build_query([
                    'workflow_status' => $stage['status'],
                    'date_from' => '2026-09-01',
                    'date_to' => '2026-09-10',
                ] + $filters))->assertOk()->json('meta.total');
                $this->assertSame($rows, $stage['count'], $stage['status'].' '.json_encode($filters));
            }
        }
    }
}
