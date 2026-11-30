<?php

namespace Tests\Feature;

use App\Models\FieldSurvey;
use App\Models\Report;
use App\Models\User;
use App\Support\Cane\ResolveMeasuredGround;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class ReportCaneValueTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPilotFixtures();
    }

    private function survey(float $plotSqm, ?float $affectedSqm, ?int $outlineFrom = null, ?string $measurement = 'measured'): FieldSurvey
    {
        $inspector = User::factory()->inDistrict($this->pilotDistrict())->create();

        return FieldSurvey::query()->create([
            'client_uuid' => (string) Str::uuid(), 'inspector_id' => $inspector->id, 'district_id' => $this->pilotDistrict()->id,
            'polygon' => ['type' => 'Polygon', 'coordinates' => [[[122.95, 10.7], [122.951, 10.7], [122.95, 10.701], [122.95, 10.7]]]],
            'area_sqm' => $plotSqm, 'affected_area_sqm' => $affectedSqm, 'affected_area_measurement' => $affectedSqm === null ? 'not_measured' : $measurement,
            'outline_from_survey_id' => $outlineFrom, 'captured_at' => '2026-11-27 01:14:00.000000',
        ]);
    }

    private function caseBlock(Report $report, string $role = 'reviewer'): ?array
    {
        Auth::forgetGuards();
        $user = User::factory()->{$role === 'reviewer' ? 'reviewer' : ($role === 'admin' ? 'admin' : 'fieldReporter')}()->inDistrict($this->pilotDistrict())->create();

        return $this->actingAs($user, 'web')->getJson("/api/v1/reports/{$report->uuid}")->assertOk()->json('data.cane_value');
    }

    private function report(): Report
    {
        return Report::factory()->inDistrict($this->pilotDistrict())->create();
    }

    public function test_ac_c1_confirmed_field_returns_the_golden_estimate_for_reviewers(): void
    {
        $report = $this->report();
        $survey = $this->survey(12000, 2500);
        $report->affectedFieldSurveys()->attach($survey->id);
        $block = $this->caseBlock($report);
        $this->assertSame('confirmed_field_maps', $block['area_source']);
        $this->assertSame([$survey->id], $block['field_survey_ids']);
        $this->assertSame('estimated', $block['estimated_yield']['status']);
        $this->assertEquals(1.2, $block['estimated_yield']['plot_hectares']);
        $this->assertEquals(48.0, $block['estimated_yield']['tonnes']);
        $this->assertEquals(4.0, $block['estimated_yield']['truckloads']);
        $this->assertEquals(0.25, $block['exposure']['affected_hectares']);
        $this->assertEquals(10.0, $block['exposure']['tonnes']);
        $this->assertEquals(26666.67, $block['exposure']['php_low']);
        $this->assertEquals(33333.33, $block['exposure']['php_high']);
        $this->assertSame(['status' => 'not_recorded'], $block['actual_loss']);
        $this->assertSame(1, $block['reference_set']['version']);
    }

    public function test_q2_the_estimate_does_not_depend_on_the_diagnosis(): void
    {
        $report = $this->report();
        $report->affectedFieldSurveys()->attach($this->survey(12000, 2500)->id);
        $json = json_encode($this->caseBlock($report));
        foreach (['confidence', 'predicted', 'portion', 'disease'] as $word) {
            $this->assertStringNotContainsString($word, $json);
        }
    }

    public function test_ac_c5_a_resurveyed_plot_counts_once_at_its_largest_affected_area(): void
    {
        $first = $this->survey(12000, 3000);
        $second = $this->survey(12000, 4000, $first->id);
        $report = $this->report();
        $report->affectedFieldSurveys()->attach([$first->id, $second->id]);
        $block = $this->caseBlock($report);
        $this->assertSame([$second->id], $block['field_survey_ids']);
        $this->assertEquals(0.4, $block['exposure']['affected_hectares']);
        $this->assertEquals(16.0, $block['exposure']['tonnes']);
        $this->assertEquals(42666.67, $block['exposure']['php_low']);
        $this->assertEquals(53333.33, $block['exposure']['php_high']);
        $this->assertEquals(48.0, $block['estimated_yield']['tonnes']);
        $this->assertStringNotContainsString('1.1', (string) json_encode($block['exposure']));
    }

    public function test_ac_c6_one_survey_shared_by_two_cases_resolves_once(): void
    {
        $survey = $this->survey(12000, 2500);
        $lineages = (new ResolveMeasuredGround)->lineages([$survey, $survey->fresh(), $survey]);
        $this->assertCount(1, $lineages);
        $this->assertSame(2500, $lineages[0]['affected_units']);
    }

    public function test_distinct_plots_are_summed_and_an_unmeasured_one_blocks_the_total(): void
    {
        $a = $this->survey(10000, 1000);
        $b = $this->survey(5000, 500);
        $report = $this->report();
        $report->affectedFieldSurveys()->attach([$a->id, $b->id]);
        $block = $this->caseBlock($report);
        $this->assertEquals(1.5, $block['estimated_yield']['plot_hectares']);
        $this->assertEquals(0.15, $block['exposure']['affected_hectares']);
        $c = $this->survey(5000, null);
        $report->affectedFieldSurveys()->attach($c->id);
        $block = $this->caseBlock($report);
        $this->assertSame('affected_not_measured', $block['exposure']['reason']);
        $this->assertNull($block['exposure']['php_low']);
        $this->assertSame('estimated', $block['estimated_yield']['status']);
    }

    public function test_ac_c4_measured_zero_and_ac_c3_unmeasured_stay_distinct(): void
    {
        $zero = $this->report();
        $zero->affectedFieldSurveys()->attach($this->survey(12000, 0)->id);
        $block = $this->caseBlock($zero);
        $this->assertSame('estimated', $block['exposure']['status']);
        $this->assertEquals(0, $block['exposure']['php_low']);

        $unmeasured = $this->report();
        $unmeasured->affectedFieldSurveys()->attach($this->survey(12000, null)->id);
        $this->assertSame('affected_not_measured', $this->caseBlock($unmeasured)['exposure']['reason']);
    }

    public function test_waiting_and_absent_field_maps_give_their_reasons_and_no_numbers(): void
    {
        $survey = $this->survey(12000, 2500);
        $waiting = Report::factory()->inDistrict($this->pilotDistrict())->create(['field_survey_client_uuid' => $survey->client_uuid]);
        $block = $this->caseBlock($waiting);
        $this->assertSame('field_not_confirmed', $block['estimated_yield']['reason']);
        $this->assertSame('field_not_confirmed', $block['exposure']['reason']);
        $this->assertSame([], $block['field_survey_ids']);
        $this->assertNull($block['exposure']['php_low']);

        $none = $this->caseBlock($this->report());
        $this->assertSame('no_field_map', $none['exposure']['reason']);
    }

    public function test_ac_c10_an_incomplete_reference_names_what_is_missing(): void
    {
        $report = $this->report();
        $report->affectedFieldSurveys()->attach($this->survey(12000, 2500)->id);
        DB::table('cane_reference_values')->where('key', 'truckload_t')->delete();
        $block = $this->caseBlock($report);
        $this->assertSame('reference_incomplete', $block['estimated_yield']['reason']);
        $this->assertSame('reference_incomplete', $block['exposure']['reason']);
        $this->assertSame(['truckload_t'], $block['missing_keys']);
    }

    public function test_admins_see_it_and_field_reporters_never_do(): void
    {
        $report = $this->report();
        $report->affectedFieldSurveys()->attach($this->survey(12000, 2500)->id);
        $this->assertNotNull($this->caseBlock($report, 'admin'));
        Auth::forgetGuards();
        $inspector = User::factory()->fieldReporter()->inDistrict($this->pilotDistrict())->create();
        $response = $this->actingAs($inspector, 'web')->getJson("/api/v1/reports/{$report->uuid}");
        if ($response->status() === 200) {
            $response->assertJsonMissingPath('data.cane_value');
        } else {
            $this->assertContains($response->status(), [401, 403, 404]);
        }
    }

    public function test_the_farmers_stated_truckloads_sit_beside_the_estimate_with_the_truckload_the_phone_showed(): void
    {
        $survey = $this->survey(12000, 2500);
        $survey->forceFill(['farmer_reported_truckloads' => 3, 'cane_reference_version' => 1])->save();
        $report = $this->report();
        $report->affectedFieldSurveys()->attach($survey->id);
        $field = $this->caseBlock($report)['fields'][0];
        $this->assertEquals(['truckloads' => 3, 'tonnes' => 36.0, 'field_survey_id' => $survey->id, 'conversion' => 'captured', 'cane_reference_version' => 1], $field['farmer_reported']);

        $other = $this->report();
        $other->affectedFieldSurveys()->attach($this->survey(12000, 2500)->id);
        $this->assertNull($this->caseBlock($other)['fields'][0]['farmer_reported']);
    }

    /** A newer reference set whose truckload is 15 t (version 1 is 12 t). */
    private function publishVersionTwo(): void
    {
        foreach (DB::table('cane_reference_values')->where('set_version', 1)->get() as $row) {
            $copy = (array) $row;
            unset($copy['id']);
            $copy['set_version'] = 2;
            if ($copy['key'] === 'truckload_t') {
                $copy['value'] = 15;
            }
            DB::table('cane_reference_values')->insert($copy);
        }
    }

    private function statedField(?int $version): array
    {
        $survey = $this->survey(12000, 2500);
        $survey->forceFill(['farmer_reported_truckloads' => 3, 'cane_reference_version' => $version])->save();
        $report = $this->report();
        $report->affectedFieldSurveys()->attach($survey->id);

        return $this->caseBlock($report)['fields'][0]['farmer_reported'];
    }

    public function test_an_unknown_explicit_version_keeps_the_count_and_withholds_tonnes(): void
    {
        $stated = $this->statedField(999999);
        $this->assertSame(3, $stated['truckloads']);
        $this->assertNull($stated['tonnes']);
        $this->assertSame('unavailable', $stated['conversion']);
        $this->assertSame(999999, $stated['cane_reference_version']);
    }

    public function test_a_legacy_survey_without_a_version_uses_the_current_set_and_says_approximate(): void
    {
        $stated = $this->statedField(null);
        $this->assertEquals(36.0, $stated['tonnes']);
        $this->assertSame('approximate', $stated['conversion']);
        $this->assertNull($stated['cane_reference_version']);
    }

    public function test_a_resolved_version_is_labelled_captured(): void
    {
        $stated = $this->statedField(1);
        $this->assertEquals(36.0, $stated['tonnes']);
        $this->assertSame('captured', $stated['conversion']);
    }

    public function test_the_captured_version_still_converts_after_a_newer_set_is_published(): void
    {
        $this->publishVersionTwo();
        $old = $this->statedField(1);
        $this->assertEquals(36.0, $old['tonnes']);
        $this->assertSame('captured', $old['conversion']);
        $new = $this->statedField(2);
        $this->assertEquals(45.0, $new['tonnes']);
        $this->assertSame('approximate', $this->statedField(null)['conversion']);
        $this->assertEquals(45.0, $this->statedField(null)['tonnes']);
    }

    public function test_the_case_and_the_local_evidence_agree_on_the_conversion(): void
    {
        $this->publishVersionTwo();
        $survey = $this->survey(12000, 2500);
        $survey->forceFill(['farmer_reported_truckloads' => 3, 'cane_reference_version' => 1])->save();
        $report = $this->report();
        $report->affectedFieldSurveys()->attach($survey->id);
        $tonnes = $this->caseBlock($report)['fields'][0]['farmer_reported']['tonnes'];

        Auth::forgetGuards();
        $this->actingAs(User::factory()->admin()->inDistrict($this->pilotDistrict())->create(), 'web');
        $group = $this->getJson('/api/v1/settings/yield-reference')->assertOk()->json('data.local_evidence.farmer_stated.survey_truckloads');
        $this->assertEquals(36.0, $tonnes);
        $this->assertEquals($tonnes / 1.2, $group['median_t_per_ha']);
    }
}
