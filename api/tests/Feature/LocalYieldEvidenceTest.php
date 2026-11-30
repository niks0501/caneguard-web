<?php

namespace Tests\Feature;

use App\Models\FieldHarvestOutcome;
use App\Models\FieldSurvey;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class LocalYieldEvidenceTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPilotFixtures();
    }

    private function harvest(float $tonnes, string $source, ?int $affectedUnits, int $plotUnits = 10000, int $cropYear = 2026): void
    {
        $inspector = User::factory()->inDistrict($this->pilotDistrict())->create();
        $survey = FieldSurvey::query()->create([
            'client_uuid' => (string) Str::uuid(), 'inspector_id' => $inspector->id, 'district_id' => $this->pilotDistrict()->id,
            'polygon' => ['type' => 'Polygon', 'coordinates' => [[[122.95, 10.7], [122.951, 10.7], [122.95, 10.701], [122.95, 10.7]]]],
            'area_sqm' => $plotUnits, 'affected_area_measurement' => 'not_measured', 'captured_at' => '2026-11-27 01:14:00.000000',
        ]);
        FieldHarvestOutcome::query()->create([
            'lineage_root_id' => $survey->id, 'crop_year' => $cropYear, 'harvested_tonnes' => $tonnes, 'entered_unit' => 'tonnes', 'entered_amount' => $tonnes,
            'harvest_date' => ($cropYear + 1).'-03-01', 'source' => $source, 'plot_units' => $plotUnits, 'affected_units' => $affectedUnits, 'recorded_at' => now(),
        ]);
    }

    private function evidence(): array
    {
        $this->actingAs(User::factory()->admin()->inDistrict($this->pilotDistrict())->create(), 'web');

        return $this->getJson('/api/v1/settings/yield-reference')->assertOk()->json('data.local_evidence');
    }

    public function test_with_no_harvests_there_is_no_evidence_and_no_suggestion(): void
    {
        $e = $this->evidence();
        $this->assertSame(0, $e['weighed']['unaffected']['n']);
        $this->assertNull($e['weighed']['unaffected']['median_t_per_ha']);
        $this->assertFalse($e['suggestion']['available']);
        $this->assertSame(10, $e['suggestion']['minimum']);
    }

    public function test_medians_split_weighed_harvests_and_keep_farmer_figures_apart(): void
    {
        foreach ([30, 34, 38] as $t) {
            $this->harvest($t, 'weight_ticket', 0);
        }
        $this->harvest(20, 'mill_record', 2000);
        $this->harvest(28, 'mill_record', 5000);
        $this->harvest(33, 'weight_ticket', null);
        $this->harvest(60, 'farmer_reported', 0);
        $this->harvest(70, 'farmer_reported', 0);

        $e = $this->evidence();
        $this->assertSame(3, $e['weighed']['unaffected']['n']);
        $this->assertEquals(34.0, $e['weighed']['unaffected']['median_t_per_ha']);
        $this->assertSame(2, $e['weighed']['affected']['n']);
        $this->assertEquals(24.0, $e['weighed']['affected']['median_t_per_ha']);
        $this->assertSame(1, $e['weighed']['unclassified']);
        $this->assertSame(2, $e['farmer_stated']['harvests']['n']);
        $this->assertEquals(65.0, $e['farmer_stated']['harvests']['median_t_per_ha']);
    }

    public function test_ten_weighed_unaffected_harvests_offer_a_prefilled_suggestion_and_farmer_figures_never_count(): void
    {
        foreach (range(1, 9) as $i) {
            $this->harvest(30 + $i, 'weight_ticket', 0);
        }
        for ($i = 0; $i < 20; $i++) {
            $this->harvest(90, 'farmer_reported', 0);
        }
        $this->assertFalse($this->evidence()['suggestion']['available']);

        $this->harvest(40, 'mill_record', 0, cropYear: 2027);
        $suggestion = $this->evidence()['suggestion'];
        $this->assertTrue($suggestion['available']);
        $this->assertSame(10, $suggestion['n']);
        $this->assertEquals(35.5, $suggestion['yield_t_per_ha']);
        $this->assertSame('office_record', $suggestion['source_kind']);
        $this->assertGreaterThanOrEqual(10, strlen($suggestion['citation']));
        $this->assertStringContainsString('10 weighed harvests', $suggestion['citation']);
        $this->assertStringContainsString('2026–2027 to 2027–2028', $suggestion['citation']);
    }

    public function test_farmer_stated_survey_truckloads_are_listed_apart_and_never_suggest_a_yield(): void
    {
        $inspector = User::factory()->inDistrict($this->pilotDistrict())->create();
        $make = fn (int $truckloads, ?int $outline = null) => FieldSurvey::query()->create([
            'client_uuid' => (string) Str::uuid(), 'inspector_id' => $inspector->id, 'district_id' => $this->pilotDistrict()->id,
            'polygon' => ['type' => 'Polygon', 'coordinates' => [[[122.95, 10.7], [122.951, 10.7], [122.95, 10.701], [122.95, 10.7]]]],
            'area_sqm' => 10000, 'affected_area_measurement' => 'not_measured', 'captured_at' => '2026-11-27 01:14:00.000000',
            'farmer_reported_truckloads' => $truckloads, 'cane_reference_version' => 1, 'outline_from_survey_id' => $outline,
        ]);
        $first = $make(3);
        $make(4, $first->id);      // same plot, newer: counts once, at the newer figure
        $make(5);                  // 5 x 12 t / 1 ha = 60 t/ha
        $make(0);                  // zero is left out
        for ($i = 0; $i < 12; $i++) {
            $make(6);
        }
        $e = $this->evidence();
        $this->assertSame(14, $e['farmer_stated']['survey_truckloads']['n']);
        $this->assertSame(0, $e['weighed']['unaffected']['n']);
        $this->assertFalse($e['suggestion']['available']);
    }

    public function test_survey_truckloads_follow_the_same_rule_as_the_case_value(): void
    {
        $inspector = User::factory()->inDistrict($this->pilotDistrict())->create();
        $make = fn (?int $version) => FieldSurvey::query()->create([
            'client_uuid' => (string) Str::uuid(), 'inspector_id' => $inspector->id, 'district_id' => $this->pilotDistrict()->id,
            'polygon' => ['type' => 'Polygon', 'coordinates' => [[[122.95, 10.7], [122.951, 10.7], [122.95, 10.701], [122.95, 10.7]]]],
            'area_sqm' => 10000, 'affected_area_measurement' => 'not_measured', 'captured_at' => '2026-11-27 01:14:00.000000',
            'farmer_reported_truckloads' => 5, 'cane_reference_version' => $version,
        ]);
        $make(1);         // captured: 5 x 12 t / 1 ha = 60 t/ha
        $make(null);      // legacy: current set (12 t), approximate
        $make(999999);    // unknown: withheld, never converted with the current size
        $group = $this->evidence()['farmer_stated']['survey_truckloads'];
        $this->assertSame(2, $group['n']);
        $this->assertEquals(60.0, $group['median_t_per_ha']);
        $this->assertSame(1, $group['approximate']);
        $this->assertSame(1, $group['withheld']);
    }
}
