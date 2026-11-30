<?php

namespace Tests\Feature;

use App\Actions\Reports\BuildWeeklyReportContent;
use App\Actions\Reports\BuildWeeklyRssiReport;
use App\Actions\Reports\DistrictReportWorkflow;
use App\Actions\Reports\ExportWeeklyRssiCsv;
use App\Actions\Reports\RenderWeeklyReport;
use App\Models\District;
use App\Models\DistrictGrant;
use App\Models\FieldSurvey;
use App\Models\Report;
use App\Models\User;
use App\Support\Cane\CaneReferenceSet;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Exposure by disease in weekly content v3, and the RSSI export columns (plan sections 08 and 14). */
class WeeklyReportExposureTest extends TestCase
{
    use RefreshDatabase;

    private const WEEK = '2026-W40';

    private function survey(District $district, float $plotSqm, ?float $affectedSqm, ?int $outlineFrom = null): FieldSurvey
    {
        return FieldSurvey::query()->create([
            'client_uuid' => (string) Str::uuid(), 'inspector_id' => User::factory()->inDistrict($district)->create()->id, 'district_id' => $district->id,
            'polygon' => ['type' => 'Polygon', 'coordinates' => [[[122.95, 10.7], [122.951, 10.7], [122.95, 10.701], [122.95, 10.7]]]],
            'area_sqm' => $plotSqm, 'affected_area_sqm' => $affectedSqm, 'affected_area_measurement' => $affectedSqm === null ? 'not_measured' : 'measured',
            'outline_from_survey_id' => $outlineFrom, 'captured_at' => '2026-09-29 01:14:00.000000',
        ]);
    }

    private function validated(District $district, string $condition, array $surveys = [], array $extra = []): Report
    {
        $report = Report::factory()->inDistrict($district)->create(array_replace([
            'submitted_at' => '2026-09-29 10:00:00', 'observed_at' => '2026-09-29 09:00:00', 'predicted_label' => 'unknown',
            'authority_classified_condition' => $condition, 'verification_outcome' => 'verified', 'reviewer_id' => null,
            'action_taken' => null, 'case_state' => 'open', 'field_validation_state' => 'unassigned', 'canonical_report_id' => null,
            'barangay' => 'Banilad', 'farmer_or_farm_owner_name' => 'Synthetic farm', 'affected_area_hectares' => null, 'affected_area_measurement' => 'measured',
        ], $extra));
        if ($surveys !== []) {
            $report->affectedFieldSurveys()->attach(array_map(fn (FieldSurvey $s) => $s->id, $surveys));
        }

        return $report;
    }

    private function exposure(District $district): array
    {
        return app(BuildWeeklyReportContent::class)->handle($district, self::WEEK)['exposure'];
    }

    private function row(array $exposure, string $key): array
    {
        return collect($exposure['by_disease'])->firstWhere('key', $key);
    }

    public function test_ac_c5_a_resurveyed_plot_and_a_duplicate_count_0_40_ha_not_1_10(): void
    {
        $district = $this->pilotDistrict();
        $map101 = $this->survey($district, 12000, 3000);
        $map115 = $this->survey($district, 12000, 4000, $map101->id);
        $this->validated($district, 'rssi', [$map101], ['reference_code' => 'C-2611']);
        $c2618 = $this->validated($district, 'rssi', [$map115], ['reference_code' => 'C-2618']);
        $this->validated($district, 'rssi', [$map115], ['reference_code' => 'C-2620', 'canonical_report_id' => $c2618->id]);

        $exposure = $this->exposure($district);
        $rssi = $this->row($exposure, 'rssi');
        $this->assertSame(2, $rssi['cases']);
        $this->assertSame(1, $rssi['lineages']);
        $this->assertEquals(0.4, $rssi['ground_hectares']);
        $this->assertEquals(16.0, $rssi['tonnes']);
        $this->assertEquals(42666.67, $rssi['php_low']);
        $this->assertEquals(53333.33, $rssi['php_high']);
        $this->assertEquals(0.4, $exposure['all_diseases']['ground_hectares']);
        $this->assertStringNotContainsString('1.1', json_encode($exposure));
    }

    public function test_ac_c6_a_survey_on_two_cases_counts_once_and_all_diseases_never_exceeds_the_sum(): void
    {
        $district = $this->pilotDistrict();
        $mixed = $this->survey($district, 12000, 2500);
        $other = $this->survey($district, 10000, 1000);
        $this->validated($district, 'rssi', [$mixed]);
        $this->validated($district, 'rssi', [$mixed]);
        $this->validated($district, 'smut', [$mixed]);
        $this->validated($district, 'smut', [$other]);

        $exposure = $this->exposure($district);
        $this->assertEquals(0.25, $this->row($exposure, 'rssi')['ground_hectares']);
        $this->assertEquals(0.35, $this->row($exposure, 'smut')['ground_hectares']);
        $sum = array_sum(array_column($exposure['by_disease'], 'php_low'));
        $this->assertEquals(0.35, $exposure['all_diseases']['ground_hectares']);
        $this->assertLessThanOrEqual($sum, $exposure['all_diseases']['php_low']);
        $this->assertLessThan(0.60, $exposure['all_diseases']['ground_hectares']);
    }

    public function test_ac_c7_the_aggregate_is_summed_hectares_times_the_rate(): void
    {
        $district = $this->pilotDistrict();
        foreach ([3333, 4001, 777] as $sqm) {
            $this->validated($district, 'mosaic', [$this->survey($district, 20000, $sqm)]);
        }
        $row = $this->row($this->exposure($district), 'mosaic');
        $units = 3333 + 4001 + 777;
        $this->assertEqualsWithDelta($units / 10000 * 40, $row['tonnes'], 0.0001);
        $this->assertEqualsWithDelta($units / 10000 * 40 * 32000 / 12, $row['php_low'], 0.01);
        $this->assertEqualsWithDelta($units / 10000 * 40 * 40000 / 12, $row['php_high'], 0.01);
    }

    public function test_suspected_cases_unconfirmed_maps_and_unmeasured_areas_are_left_out_and_counted(): void
    {
        $district = $this->pilotDistrict();
        $this->validated($district, 'rssi', [$this->survey($district, 12000, 2500)]);
        $this->validated($district, 'rssi');
        $this->validated($district, 'rssi', [$this->survey($district, 12000, null)]);
        $suspected = $this->validated($district, 'rssi', [$this->survey($district, 12000, 9000)], ['verification_outcome' => 'not_determined']);
        $this->assertNotNull($suspected);

        $exposure = $this->exposure($district);
        $rssi = $this->row($exposure, 'rssi');
        $this->assertSame(1, $rssi['cases']);
        $this->assertEquals(0.25, $rssi['ground_hectares']);
        $this->assertSame(1, $exposure['not_included']['no_confirmed_field_map']);
        $this->assertSame(1, $exposure['not_included']['affected_not_measured']);
        $this->assertSame(3, $exposure['not_included']['validated_cases']);
        $this->assertSame(0, $this->row($exposure, 'smut')['cases']);
    }

    public function test_ac_c10_a_missing_reference_value_is_reference_incomplete_and_never_zero(): void
    {
        $district = $this->pilotDistrict();
        $this->validated($district, 'rssi', [$this->survey($district, 12000, 2500)]);
        DB::table('cane_reference_values')->where('key', 'truck_payment_php')->delete();
        $exposure = $this->exposure($district);
        $rssi = $this->row($exposure, 'rssi');
        $this->assertSame('not_estimated', $rssi['status']);
        $this->assertSame('reference_incomplete', $rssi['reason']);
        $this->assertNull($rssi['php_low']);
        $this->assertNull($exposure['all_diseases']['php_high']);
    }

    public function test_ac_c9_a_sealed_version_re_renders_byte_identical_after_the_reference_changes(): void
    {
        $district = $this->pilotDistrict();
        $officer = User::factory()->admin()->inDistrict($district)->create();
        DistrictGrant::query()->create(['user_id' => $officer->id, 'district_id' => $district->id, 'ability' => 'report:approve']);
        $this->validated($district, 'rssi', [$this->survey($district, 12000, 2500)]);
        $workflow = app(DistrictReportWorkflow::class);
        $version = $workflow->prepare($officer, self::WEEK);
        $this->assertSame('weekly-report-content-v3', $version->content['contract']);
        $this->assertSame(1, $version->content['reference_set']['version']);
        $this->assertEquals(26666.67, $this->row($version->content['exposure'], 'rssi')['php_low']);
        $before = view('reports.weekly-document', app(RenderWeeklyReport::class)->data($version))->render();

        $rows = DB::table('cane_reference_values')->where('set_version', 1)->get()->map(fn ($r) => (array) $r)->all();
        foreach ($rows as $row) {
            unset($row['id']);
            $row['set_version'] = 2;
            if ($row['key'] === 'reference_yield_t_per_ha') {
                $row['value'] = 80;
            }
            DB::table('cane_reference_values')->insert($row);
        }
        $this->assertSame(80.0, CaneReferenceSet::current()->yieldTonnesPerHectare());

        $reloaded = $version->fresh();
        $after = view('reports.weekly-document', app(RenderWeeklyReport::class)->data($reloaded))->render();
        $this->assertSame($before, $after);
        $this->assertEquals(26666.67, $this->row($reloaded->content['exposure'], 'rssi')['php_low']);

        $next = $workflow->prepare($officer, self::WEEK);
        $this->assertSame(2, $next->version);
        $this->assertSame(2, $next->content['reference_set']['version']);
        $this->assertEquals(53333.33, $this->row($next->content['exposure'], 'rssi')['php_low']);
    }

    public function test_the_document_prints_the_exposure_section_and_older_contracts_render_unchanged(): void
    {
        $district = $this->pilotDistrict();
        $officer = User::factory()->admin()->inDistrict($district)->create();
        DistrictGrant::query()->create(['user_id' => $officer->id, 'district_id' => $district->id, 'ability' => 'report:approve']);
        $this->validated($district, 'rssi', [$this->survey($district, 12000, 2500)]);
        $this->validated($district, 'smut');
        $version = app(DistrictReportWorkflow::class)->prepare($officer, self::WEEK);
        $this->actingAs($officer, 'web');
        $path = '/api/v1/district-reports/'.$version->uuid;
        $this->get($path.'/document')->assertOk()
            ->assertSee('Exposure by disease')->assertSee('RSSI · 1 case', false)->assertSee('₱26,700 – ₱33,300', false)
            ->assertSee('10.0 t')->assertSee('All diseases, each field once')->assertSee('Reference set v1')
            ->assertSee('Not included: 1 validated case without a confirmed field map', false)
            ->assertSee('Loss: not known until harvest');
        $this->get($path.'/document?disease=smut')->assertOk()->assertDontSee('All diseases, each field once');

        $v2 = $version->content;
        $v2['contract'] = 'weekly-report-content-v2';
        unset($v2['exposure'], $v2['reference_set']);
        DB::table('district_report_versions')->where('id', $version->id)->update(['content' => json_encode($v2)]);
        $this->get($path.'/document')->assertOk()->assertDontSee('Exposure by disease')->assertSee('vs previous week');
        $this->assertStringStartsWith('%PDF-', app(RenderWeeklyReport::class)->pdf($version->fresh()));
    }

    public function test_ac_w2_rssi_export_fills_the_two_columns_for_validated_rows_only_and_keeps_the_rest(): void
    {
        $district = $this->pilotDistrict();
        $this->validated($district, 'rssi', [$this->survey($district, 12000, 2500)], ['reference_code' => 'CG-V-FIELD', 'affected_area_hectares' => 0.25]);
        $this->validated($district, 'rssi', [], ['reference_code' => 'CG-V-NOFIELD']);
        $this->validated($district, 'rssi', [$this->survey($district, 12000, 2500)], ['reference_code' => 'CG-SUSPECT', 'verification_outcome' => 'not_determined']);
        $this->validated($district, 'rssi', [$this->survey($district, 12000, 0)], ['reference_code' => 'CG-V-ZERO']);

        $report = app(BuildWeeklyRssiReport::class)->handleForDistrict($district, self::WEEK, 'test');
        $csv = app(ExportWeeklyRssiCsv::class)->handle($report);
        $rows = array_map('str_getcsv', array_values(array_filter(explode("\n", $csv), fn ($l) => trim($l) !== '')));
        $this->assertSame([
            'report_section', 'case_reference', 'submitted_date', 'barangay', 'staff_classification', 'verification_outcome',
            'reported_affected_area_hectares', 'area_measurement', 'cane_at_stake_t', 'value_at_stake_php',
        ], ExportWeeklyRssiCsv::HEADERS);
        $byRef = collect($rows)->filter(fn ($r) => in_array($r[0] ?? '', ['validated', 'suspected'], true))->keyBy(fn ($r) => $r[1]);
        $this->assertSame('10.0', $byRef['CG-V-FIELD'][8]);
        $this->assertSame('26700 to 33300', $byRef['CG-V-FIELD'][9]);
        $this->assertSame(['', ''], array_slice($byRef['CG-V-NOFIELD'], 8, 2));
        $this->assertSame(['', ''], array_slice($byRef['CG-SUSPECT'], 8, 2));
        $this->assertSame(['0', '0'], array_slice($byRef['CG-V-ZERO'], 8, 2));
        $this->assertSame('validated', $byRef['CG-V-FIELD'][0]);
        $this->assertSame('Verified', $byRef['CG-V-FIELD'][5]);
        $this->assertSame('0.25', $byRef['CG-V-FIELD'][6]);
    }

    public function test_ac_c10_the_rssi_columns_are_blank_not_zero_when_the_reference_is_incomplete(): void
    {
        $district = $this->pilotDistrict();
        $this->validated($district, 'rssi', [$this->survey($district, 12000, 2500)], ['reference_code' => 'CG-V-FIELD']);
        DB::table('cane_reference_values')->where('key', 'reference_yield_t_per_ha')->delete();
        $csv = app(ExportWeeklyRssiCsv::class)->handle(app(BuildWeeklyRssiReport::class)->handleForDistrict($district, self::WEEK, 'test'));
        $row = collect(array_map('str_getcsv', explode("\n", $csv)))->first(fn ($r) => ($r[1] ?? '') === 'CG-V-FIELD');
        $this->assertSame(['', ''], array_slice($row, 8, 2));
    }
}
