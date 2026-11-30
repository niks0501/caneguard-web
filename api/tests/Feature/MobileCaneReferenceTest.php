<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class MobileCaneReferenceTest extends TestCase
{
    use RefreshDatabase;

    private const ENDPOINT = '/api/v1/mobile/cane-reference';

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPilotFixtures();
    }

    private function inspectorToken(): void
    {
        Auth::forgetGuards();
        $inspector = User::factory()->inDistrict($this->pilotDistrict())->create();
        $this->withToken($inspector->createToken('Pilot phone', ['report:submit'])->plainTextToken);
    }

    /** AC-W6: exactly version, yield and truckload. No payment, cost or peso key, however deep. */
    public function test_returns_only_version_yield_and_truckload_and_no_payment_keys(): void
    {
        $this->inspectorToken();
        $response = $this->getJson(self::ENDPOINT)->assertOk();
        $response->assertExactJson(['version' => 1, 'yield_t_per_ha' => 40, 'truckload_t' => 12]);
        $json = strtolower((string) $response->getContent());
        foreach (['payment', 'php', 'peso', '₱', 'cost', 'rate', 'exposure', 'value_high', 'citation'] as $word) {
            $this->assertStringNotContainsString($word, $json);
        }
    }

    public function test_follows_the_current_set_version_after_an_admin_change(): void
    {
        DB::table('cane_reference_values')->insert(DB::table('cane_reference_values')->where('set_version', 1)->get()->map(function ($row) {
            $copy = (array) $row;
            unset($copy['id']);
            $copy['set_version'] = 2;
            if ($copy['key'] === 'reference_yield_t_per_ha') {
                $copy['value'] = 45;
            }

            return $copy;
        })->all());
        $this->inspectorToken();
        $this->getJson(self::ENDPOINT)->assertOk()->assertExactJson(['version' => 2, 'yield_t_per_ha' => 45, 'truckload_t' => 12]);
    }

    public function test_an_unset_reference_returns_nulls_so_the_phone_hides_the_line(): void
    {
        DB::table('cane_reference_values')->delete();
        $this->inspectorToken();
        $this->getJson(self::ENDPOINT)->assertOk()->assertExactJson(['version' => 0, 'yield_t_per_ha' => null, 'truckload_t' => null]);
    }

    public function test_only_an_inspector_session_may_read_it(): void
    {
        Auth::forgetGuards();
        $this->getJson(self::ENDPOINT)->assertUnauthorized();
        foreach (['farmer', 'reviewer', 'admin'] as $role) {
            Auth::forgetGuards();
            $user = User::factory()->{$role}()->inDistrict($this->pilotDistrict())->create();
            $this->withToken($user->createToken('phone', ['*'])->plainTextToken);
            $this->getJson(self::ENDPOINT)->assertForbidden();
        }
    }
}
