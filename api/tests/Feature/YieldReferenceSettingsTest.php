<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\Cane\CaneReferenceSet;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class YieldReferenceSettingsTest extends TestCase
{
    use RefreshDatabase;

    private const URL = '/api/v1/settings/yield-reference';

    private function admin(): User
    {
        $admin = User::factory()->admin()->inDistrict($this->pilotDistrict())->create();
        $this->actingAs($admin, 'web');

        return $admin;
    }

    private function payload(array $over = []): array
    {
        return [
            'key' => CaneReferenceSet::KEY_YIELD, 'value' => 45, 'source_kind' => 'sra_official',
            'citation' => 'SRA Balayan crop estimate 2026', 'source_year' => 2026,
            'office_reference' => 'office-memo-12', 'current_password' => 'password', ...$over,
        ];
    }

    public function test_migration_seeds_the_sourced_reference_rows_and_derives_the_rate(): void
    {
        $this->admin();
        $data = $this->getJson(self::URL)->assertOk()->json('data');
        $this->assertSame(1, $data['version']);
        $byKey = collect($data['items'])->keyBy('key');
        $this->assertEquals(40, $byKey['reference_yield_t_per_ha']['value']);
        $this->assertEquals(12, $byKey['truckload_t']['value']);
        $this->assertEquals(32000, $byKey['truck_payment_php']['value']);
        $this->assertEquals(40000, $byKey['truck_payment_php']['value_high']);
        $this->assertEquals(58953.84, $byKey['production_cost_php_per_ha']['value']);
        $this->assertStringContainsString('Fernandez et al. (2022)', $byKey['production_cost_php_per_ha']['citation']);
        $this->assertStringContainsString('10.11648/j.ijae.20220705.16', $byKey['production_cost_php_per_ha']['citation']);
        $this->assertSame(4, DB::table('cane_reference_values')->count());
        $this->assertEqualsWithDelta(2666.6667, $data['derived']['rate_per_tonne_low'], 0.001);
        $this->assertEqualsWithDelta(3333.3333, $data['derived']['rate_per_tonne_high'], 0.001);
        $this->assertEqualsWithDelta(47713.0, $data['derived']['net_return_per_ha_low'], 1);
        $this->assertSame([], $data['missing_keys']);
        $this->assertSame('Asia/Manila', $data['timezone']);
        $this->assertFalse(Schema::hasColumn('cane_reference_values', 'rate_per_tonne'));
        $this->assertCount(4, $data['history']);
    }

    public function test_a_save_appends_set_v2_and_keeps_v1_intact_with_audit(): void
    {
        $admin = $this->admin();
        $this->postJson(self::URL, $this->payload())->assertCreated()->assertJsonPath('data.version', 2);
        $this->assertSame(8, DB::table('cane_reference_values')->count());
        $v1 = CaneReferenceSet::atVersion(1);
        $v2 = CaneReferenceSet::atVersion(2);
        $this->assertSame(40.0, $v1->yieldTonnesPerHectare());
        $this->assertSame(45.0, $v2->yieldTonnesPerHectare());
        $this->assertSame(12.0, $v2->truckloadTonnes());
        $this->assertSame(45.0, CaneReferenceSet::current()->yieldTonnesPerHectare());
        $this->assertSame($v2->snapshot(), CaneReferenceSet::fromSnapshot($v2->snapshot())->snapshot());
        $this->assertDatabaseHas('security_audits', ['actor_id' => $admin->id, 'action' => 'yield_reference_changed', 'outcome' => 'success']);
        $history = $this->getJson(self::URL)->json('data.history');
        $this->assertSame(2, $history[0]['set_version']);
        $this->assertEquals(40, $history[0]['from']['value']);
        $this->assertEquals(45, $history[0]['to']['value']);
        $this->assertSame($admin->name, $history[0]['recorded_by']);
        $this->assertSame(1, collect($history)->where('set_version', 2)->count());
    }

    public function test_step_up_password_citation_bounds_and_office_reference_are_enforced(): void
    {
        $this->admin();
        $this->postJson(self::URL, $this->payload(['current_password' => 'wrong']))->assertForbidden();
        $this->postJson(self::URL, $this->payload(['citation' => 'short']))->assertUnprocessable()->assertJsonValidationErrors('citation');
        $this->postJson(self::URL, $this->payload(['office_reference' => '']))->assertUnprocessable()->assertJsonValidationErrors('office_reference');
        $this->postJson(self::URL, $this->payload(['value' => 300]))->assertUnprocessable()->assertJsonValidationErrors('value');
        $this->postJson(self::URL, $this->payload(['key' => 'truckload_t', 'value' => 41]))->assertUnprocessable()->assertJsonValidationErrors('value');
        $this->postJson(self::URL, $this->payload(['key' => 'truck_payment_php', 'value' => 40000, 'value_high' => 32000]))->assertUnprocessable()->assertJsonValidationErrors('value');
        $this->postJson(self::URL, $this->payload(['key' => 'truck_payment_php', 'value' => 32000]))->assertUnprocessable()->assertJsonValidationErrors('value_high');
        $this->postJson(self::URL, $this->payload(['value_high' => 50]))->assertUnprocessable()->assertJsonValidationErrors('value_high');
        $this->postJson(self::URL, $this->payload(['value' => 40, 'citation' => 'Local farmer interview (stakeholder), 2026', 'source_kind' => 'stakeholder_interview', 'source_year' => 2026, 'sample_note' => '1 farmer']))
            ->assertUnprocessable()->assertJsonValidationErrors('value');
        $this->assertSame(4, DB::table('cane_reference_values')->count());
    }

    public function test_only_active_admins_can_read_or_change_reference_values(): void
    {
        $district = $this->pilotDistrict();
        $this->actingAs(User::factory()->reviewer()->inDistrict($district)->create(), 'web');
        $this->getJson(self::URL)->assertForbidden();
        $this->postJson(self::URL, $this->payload())->assertForbidden();
        Auth::forgetGuards();
        $this->actingAs(User::factory()->fieldReporter()->inDistrict($district)->create(), 'web');
        $this->getJson(self::URL)->assertForbidden();
        $this->assertSame(4, DB::table('cane_reference_values')->count());
    }

    public function test_an_empty_or_broken_set_reports_the_missing_keys(): void
    {
        DB::table('cane_reference_values')->delete();
        $this->assertSame(CaneReferenceSet::REQUIRED_FOR_ESTIMATE, CaneReferenceSet::current()->missingKeys());
        DB::table('cane_reference_values')->insert(['set_version' => 1, 'key' => 'truck_payment_php', 'value' => 40000, 'value_high' => 32000, 'unit' => 'PHP/truck', 'source_kind' => 'office_record', 'citation' => 'synthetic low above high', 'source_year' => 2026, 'recorded_at' => now()]);
        $this->assertContains('truck_payment_php', CaneReferenceSet::current()->missingKeys());
        $this->assertFalse(CaneReferenceSet::current()->isComplete());
    }
}
