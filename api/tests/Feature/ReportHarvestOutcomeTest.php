<?php

namespace Tests\Feature;

use App\Actions\Reports\BuildWeeklyReportContent;
use App\Models\FieldHarvestOutcome;
use App\Models\FieldSurvey;
use App\Models\Report;
use App\Models\ReportAudit;
use App\Models\User;
use App\Support\Cane\CropYear;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Tests\TestCase;

class ReportHarvestOutcomeTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPilotFixtures();
    }

    private function survey(float $plotSqm = 12000, ?float $affectedSqm = 2500, ?int $outlineFrom = null): FieldSurvey
    {
        $inspector = User::factory()->inDistrict($this->pilotDistrict())->create();

        return FieldSurvey::query()->create([
            'client_uuid' => (string) Str::uuid(), 'inspector_id' => $inspector->id, 'district_id' => $this->pilotDistrict()->id,
            'polygon' => ['type' => 'Polygon', 'coordinates' => [[[122.95, 10.7], [122.951, 10.7], [122.95, 10.701], [122.95, 10.7]]]],
            'area_sqm' => $plotSqm, 'affected_area_sqm' => $affectedSqm, 'affected_area_measurement' => $affectedSqm === null ? 'not_measured' : 'measured',
            'outline_from_survey_id' => $outlineFrom, 'captured_at' => '2026-11-27 01:14:00.000000',
        ]);
    }

    private function caseOn(FieldSurvey ...$surveys): Report
    {
        $report = Report::factory()->inDistrict($this->pilotDistrict())->create();
        $report->affectedFieldSurveys()->attach(array_map(fn (FieldSurvey $s) => $s->id, $surveys));

        return $report;
    }

    private function as(string $role): User
    {
        Auth::forgetGuards();
        $user = User::factory()->{$role}()->inDistrict($this->pilotDistrict())->create();
        $this->actingAs($user, 'web');

        return $user;
    }

    private function body(array $over = []): array
    {
        return ['unit' => 'tonnes', 'amount' => 39.6, 'harvest_date' => '2026-03-14', 'source' => 'weight_ticket', ...$over];
    }

    private function url(Report $report): string
    {
        return "/api/v1/reports/{$report->uuid}/harvest-outcome";
    }

    private function actualLoss(Report $report): array
    {
        return $this->getJson("/api/v1/reports/{$report->uuid}")->assertOk()->json('data.cane_value.actual_loss');
    }

    public function test_a_reviewer_records_a_harvest_and_the_case_shows_the_shortfall_against_the_estimate(): void
    {
        $report = $this->caseOn($this->survey());
        $reviewer = $this->as('reviewer');
        $response = $this->postJson($this->url($report), $this->body())->assertCreated();
        $harvest = $response->json('data.harvest_outcome');
        $this->assertTrue($response->json('data.created'));
        $this->assertEquals(39.6, $harvest['tonnes']);
        $this->assertEquals(33.0, $harvest['tonnes_per_hectare']);
        $this->assertSame('2025–2026', $harvest['crop_year_label']);

        $loss = $this->actualLoss($report);
        $this->assertSame('recorded', $loss['status']);
        $this->assertSame('shortfall_against_estimate', $loss['measure']);
        $this->assertSame('Weather, variety and ratoon age also affect harvest', $loss['caption']);
        $this->assertEquals(48.0, $loss['harvests'][0]['estimated_tonnes']);
        $this->assertEquals(8.4, $loss['harvests'][0]['shortfall_tonnes']);
        $this->assertSame($reviewer->name, $loss['harvests'][0]['recorded_by']['name']);
        $this->assertStringNotContainsString('disease loss', strtolower((string) json_encode($loss)));
    }

    public function test_ac_c11_two_cases_on_one_field_share_one_harvest_and_a_second_case_corrects_it_by_version(): void
    {
        $survey = $this->survey();
        $first = $this->caseOn($survey);
        $second = $this->caseOn($survey);
        $this->as('reviewer');
        $this->postJson($this->url($first), $this->body())->assertCreated()->assertJsonPath('data.harvest_outcome.version', 1);
        // The second case sees the same row: a different create is refused, a correction is accepted.
        $this->postJson($this->url($second), $this->body(['amount' => 36.0, 'harvest_date' => '2026-04-02']))
            ->assertStatus(409)->assertJsonPath('code', 'HARVEST_EXISTS')->assertJsonPath('data.harvest_outcome.version', 1);
        $this->putJson($this->url($second), $this->body(['amount' => 36.0, 'harvest_date' => '2026-04-02', 'crop_year' => 2025, 'expected_version' => 1]))
            ->assertOk()->assertJsonPath('data.created', false)->assertJsonPath('data.harvest_outcome.version', 2);

        $this->assertSame(1, FieldHarvestOutcome::query()->count());
        $this->assertEquals(36.0, FieldHarvestOutcome::query()->first()->harvested_tonnes);
        $this->assertEquals(12.0, $this->actualLoss($first)['harvests'][0]['shortfall_tonnes']);
        $this->assertEquals(12.0, $this->actualLoss($second)['harvests'][0]['shortfall_tonnes']);
        $this->assertSame(2, ReportAudit::query()->where('field', 'harvest_outcome')->count());
    }

    public function test_a_resurveyed_plot_is_one_field(): void
    {
        $first = $this->survey(12000, 3000);
        $second = $this->survey(12000, 4000, $first->id);
        $a = $this->caseOn($first);
        $b = $this->caseOn($second);
        $this->as('reviewer');
        $this->postJson($this->url($a), $this->body())->assertCreated();
        $this->postJson($this->url($b), $this->body(['amount' => 40]))->assertStatus(409);
        $this->putJson($this->url($b), $this->body(['amount' => 40, 'crop_year' => 2025, 'expected_version' => 1]))->assertOk();
        $this->assertSame(1, FieldHarvestOutcome::query()->count());
        $this->assertSame($first->id, (int) FieldHarvestOutcome::query()->value('lineage_root_id'));
    }

    public function test_a_delayed_replay_of_the_original_post_cannot_undo_a_correction(): void
    {
        $report = $this->caseOn($this->survey());
        $this->as('reviewer');
        $create = $this->body(['amount' => 40, 'request_id' => 'create-aaaa-1111']);
        $this->postJson($this->url($report), $create)->assertCreated();
        $this->putJson($this->url($report), $this->body(['amount' => 36, 'crop_year' => 2025, 'expected_version' => 1, 'correction_reason' => 'Ticket re-read']))
            ->assertOk()->assertJsonPath('data.harvest_outcome.version', 2);
        $audits = ReportAudit::query()->where('field', 'harvest_outcome')->count();

        // Same key: recognised as the create, answered with the current (corrected) record.
        $this->postJson($this->url($report), $create)->assertOk()
            ->assertJsonPath('data.created', false)->assertJsonPath('data.harvest_outcome.tonnes', 36)->assertJsonPath('data.harvest_outcome.version', 2);
        // No key at all: the attributes no longer match the record, so it is a conflict.
        $this->postJson($this->url($report), $this->body(['amount' => 40]))->assertStatus(409)->assertJsonPath('data.harvest_outcome.tonnes', 36);

        $this->assertEquals(36.0, FieldHarvestOutcome::query()->first()->harvested_tonnes);
        $this->assertSame($audits, ReportAudit::query()->where('field', 'harvest_outcome')->count());
        $this->assertSame(2, $audits);
    }

    public function test_a_lost_response_retry_of_the_create_is_idempotent_with_or_without_a_key(): void
    {
        $report = $this->caseOn($this->survey());
        $this->as('reviewer');
        $keyed = $this->body(['request_id' => 'create-bbbb-2222']);
        $this->postJson($this->url($report), $keyed)->assertCreated();
        $this->postJson($this->url($report), $keyed)->assertOk()->assertJsonPath('data.created', false)->assertJsonPath('data.harvest_outcome.version', 1);
        // A different key with different data is another writer, not a retry.
        $this->postJson($this->url($report), $this->body(['amount' => 41, 'request_id' => 'create-cccc-3333']))->assertStatus(409);
        $this->assertSame(1, ReportAudit::query()->where('field', 'harvest_outcome')->count());

        $other = $this->caseOn($this->survey());
        $this->postJson($this->url($other), $this->body())->assertCreated();
        $this->postJson($this->url($other), $this->body())->assertOk()->assertJsonPath('data.created', false);
        $this->assertSame(2, ReportAudit::query()->where('field', 'harvest_outcome')->count());
        $this->assertSame(2, FieldHarvestOutcome::query()->count());
    }

    public function test_a_post_on_an_existing_row_with_different_data_is_409_with_the_current_record(): void
    {
        $report = $this->caseOn($this->survey());
        $this->as('reviewer');
        $this->postJson($this->url($report), $this->body())->assertCreated();
        $this->postJson($this->url($report), $this->body(['amount' => 12, 'source' => 'farmer_reported']))
            ->assertStatus(409)
            ->assertJsonPath('code', 'HARVEST_EXISTS')
            ->assertJsonPath('data.harvest_outcome.tonnes', 39.6)
            ->assertJsonPath('data.harvest_outcome.version', 1);
        $this->assertEquals(39.6, FieldHarvestOutcome::query()->first()->harvested_tonnes);
        $this->assertSame(1, ReportAudit::query()->where('field', 'harvest_outcome')->count());
    }

    public function test_a_stale_put_is_409_and_a_current_one_bumps_the_version(): void
    {
        $report = $this->caseOn($this->survey());
        $this->as('reviewer');
        $this->postJson($this->url($report), $this->body())->assertCreated();
        $this->putJson($this->url($report), $this->body(['amount' => 36, 'crop_year' => 2025, 'expected_version' => 1]))
            ->assertOk()->assertJsonPath('data.harvest_outcome.version', 2);
        $this->putJson($this->url($report), $this->body(['amount' => 50, 'crop_year' => 2025, 'expected_version' => 1]))
            ->assertStatus(409)->assertJsonPath('code', 'HARVEST_VERSION_MISMATCH')
            ->assertJsonPath('data.harvest_outcome.tonnes', 36)->assertJsonPath('data.harvest_outcome.version', 2);
        $this->assertEquals(36.0, FieldHarvestOutcome::query()->first()->harvested_tonnes);
        $this->assertSame(2, ReportAudit::query()->where('field', 'harvest_outcome')->count());
        $this->putJson($this->url($report), $this->body(['amount' => 37, 'crop_year' => 2025, 'expected_version' => 2]))
            ->assertOk()->assertJsonPath('data.harvest_outcome.version', 3);
        $this->putJson($this->url($report), $this->body(['crop_year' => 2025, 'expected_version' => 0]))->assertUnprocessable();
    }

    public function test_put_without_expected_version_is_still_accepted_for_one_release_and_logged(): void
    {
        $report = $this->caseOn($this->survey());
        $this->as('reviewer');
        $this->postJson($this->url($report), $this->body())->assertCreated();
        Log::shouldReceive('warning')->once()->withArgs(fn (string $m) => str_contains($m, 'expected_version is deprecated'));
        $this->putJson($this->url($report), $this->body(['amount' => 41, 'crop_year' => 2025]))
            ->assertOk()->assertJsonPath('data.harvest_outcome.version', 2);
    }

    public function test_existing_rows_start_at_version_one(): void
    {
        $report = $this->caseOn($this->survey());
        $this->as('reviewer');
        $this->postJson($this->url($report), $this->body())->assertCreated();
        $this->assertSame(1, (int) FieldHarvestOutcome::query()->value('version'));
    }

    public function test_harvest_writes_leave_the_weekly_output_unchanged(): void
    {
        $district = $this->pilotDistrict();
        $report = $this->caseOn($this->survey());
        $before = app(BuildWeeklyReportContent::class)->handle($district, '2026-W12');
        $lock = $report->fresh()->lock_version;
        $this->as('reviewer');
        $this->postJson($this->url($report), $this->body())->assertCreated();
        $this->putJson($this->url($report), $this->body(['amount' => 36, 'crop_year' => 2025, 'expected_version' => 1]))->assertOk();
        $this->assertSame($before, app(BuildWeeklyReportContent::class)->handle($district, '2026-W12'));
        $this->assertSame($lock, $report->fresh()->lock_version);
    }

    public function test_ac_c12_truckloads_convert_with_the_stored_truckload_and_later_reference_changes_leave_it_alone(): void
    {
        $report = $this->caseOn($this->survey());
        $this->as('reviewer');
        $this->postJson($this->url($report), $this->body(['unit' => 'truckloads', 'amount' => 3.3]))->assertCreated()
            ->assertJsonPath('data.harvest_outcome.entered_unit', 'truckloads')
            ->assertJsonPath('data.harvest_outcome.truckload_t', 12);
        $row = FieldHarvestOutcome::query()->firstOrFail();
        $this->assertEqualsWithDelta(39.6, $row->harvested_tonnes, 0.0001);

        DB::table('cane_reference_values')->insert(
            DB::table('cane_reference_values')->where('set_version', 1)->get()->map(function ($r) {
                $copy = (array) $r;
                unset($copy['id']);
                $copy['set_version'] = 2;
                if ($copy['key'] === 'truckload_t') {
                    $copy['value'] = 15;
                }

                return $copy;
            })->all(),
        );
        $loss = $this->actualLoss($report);
        $this->assertEqualsWithDelta(39.6, $loss['harvests'][0]['tonnes'], 0.0001);
        $this->assertEquals(12.0, $loss['harvests'][0]['truckload_t']);
        $this->assertEqualsWithDelta(39.6, $row->fresh()->harvested_tonnes, 0.0001);
    }

    public function test_it_works_on_a_closed_case_and_never_reopens_it(): void
    {
        $report = $this->caseOn($this->survey());
        $report->forceFill(['case_state' => Report::CASE_STATE_CLOSED])->save();
        $before = $report->fresh();
        $this->as('admin');
        $this->postJson($this->url($report), $this->body())->assertCreated();
        $after = $report->fresh();
        $this->assertSame(Report::CASE_STATE_CLOSED, $after->case_state);
        $this->assertSame($before->lock_version, $after->lock_version);
        $this->assertEquals($before->updated_at, $after->updated_at);
    }

    public function test_only_reviewers_and_admins_may_record(): void
    {
        $report = $this->caseOn($this->survey());
        foreach (['fieldReporter', 'farmer'] as $role) {
            $this->as($role);
            $this->assertContains($this->postJson($this->url($report), $this->body())->status(), [403, 404]);
            $this->assertContains($this->putJson($this->url($report), $this->body(['crop_year' => 2025]))->status(), [403, 404]);
        }
        Auth::forgetGuards();
        $this->postJson($this->url($report), $this->body())->assertUnauthorized();
        $this->assertSame(0, FieldHarvestOutcome::query()->count());
    }

    public function test_the_field_must_be_confirmed_and_named_when_there_are_several(): void
    {
        $this->as('reviewer');
        $none = Report::factory()->inDistrict($this->pilotDistrict())->create();
        $this->postJson($this->url($none), $this->body())->assertUnprocessable()->assertJsonValidationErrors('field_survey_id');

        $a = $this->survey();
        $b = $this->survey(5000, 0);
        $two = $this->caseOn($a, $b);
        $this->postJson($this->url($two), $this->body())->assertUnprocessable()->assertJsonValidationErrors('field_survey_id');
        $this->postJson($this->url($two), $this->body(['field_survey_id' => $this->survey()->id]))->assertUnprocessable();
        $this->postJson($this->url($two), $this->body(['field_survey_id' => $b->id]))->assertCreated();
        $this->assertSame($b->id, (int) FieldHarvestOutcome::query()->value('lineage_root_id'));
    }

    public function test_put_corrects_only_an_existing_record_in_the_same_crop_year(): void
    {
        $report = $this->caseOn($this->survey());
        $this->as('reviewer');
        $this->putJson($this->url($report), $this->body(['crop_year' => 2025]))->assertUnprocessable()->assertJsonValidationErrors('crop_year');
        $this->postJson($this->url($report), $this->body())->assertCreated();
        $this->putJson($this->url($report), $this->body(['crop_year' => 2025, 'amount' => 41, 'correction_reason' => 'Ticket re-read']))
            ->assertOk()->assertJsonPath('data.harvest_outcome.tonnes', 41);
        $this->putJson($this->url($report), $this->body(['crop_year' => 2025, 'harvest_date' => '2026-10-01']))
            ->assertUnprocessable()->assertJsonValidationErrors('harvest_date');
        $this->postJson($this->url($report), $this->body(['crop_year' => 2025]))->assertUnprocessable();
        $this->assertSame(1, FieldHarvestOutcome::query()->count());
        $this->assertSame('Ticket re-read', ReportAudit::query()->where('field', 'harvest_outcome')->latest('id')->first()->reason);
    }

    public function test_a_different_crop_year_is_a_separate_record_and_the_latest_is_shown(): void
    {
        $report = $this->caseOn($this->survey());
        $this->as('reviewer');
        $this->postJson($this->url($report), $this->body())->assertCreated();
        $this->postJson($this->url($report), $this->body(['harvest_date' => '2026-11-10', 'amount' => 45]))->assertCreated();
        $this->assertSame(2, FieldHarvestOutcome::query()->count());
        $this->assertSame(2026, $this->actualLoss($report)['harvests'][0]['crop_year']);
    }

    public function test_validation_names_the_field_and_the_fix(): void
    {
        $report = $this->caseOn($this->survey());
        $this->as('reviewer');
        $future = CarbonImmutable::now('Asia/Manila')->addDays(2)->toDateString();
        $this->postJson($this->url($report), $this->body(['harvest_date' => $future]))->assertUnprocessable()->assertJsonValidationErrors('harvest_date');
        $this->postJson($this->url($report), $this->body(['amount' => 0]))->assertUnprocessable()->assertJsonValidationErrors('amount');
        $this->postJson($this->url($report), $this->body(['amount' => 99999]))->assertUnprocessable()->assertJsonValidationErrors('amount');
        $this->postJson($this->url($report), $this->body(['source' => 'guess']))->assertUnprocessable()->assertJsonValidationErrors('source');
        $this->postJson($this->url($report), $this->body(['unit' => 'bags']))->assertUnprocessable()->assertJsonValidationErrors('unit');
        DB::table('cane_reference_values')->where('key', 'truckload_t')->delete();
        $this->postJson($this->url($report), $this->body(['unit' => 'truckloads', 'amount' => 3]))->assertUnprocessable()->assertJsonValidationErrors('amount');
        $this->assertSame(0, FieldHarvestOutcome::query()->count());
    }

    public function test_crop_year_runs_september_to_august(): void
    {
        $this->assertSame(2026, CropYear::forDate(CarbonImmutable::parse('2026-09-01')));
        $this->assertSame(2026, CropYear::forDate(CarbonImmutable::parse('2027-08-31')));
        $this->assertSame(2027, CropYear::forDate(CarbonImmutable::parse('2027-09-01')));
        $this->assertSame(2025, CropYear::forDate(CarbonImmutable::parse('2026-01-15')));
        $this->assertSame('2026–2027', CropYear::label(2026));
    }
}
