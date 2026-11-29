<?php

namespace Tests\Feature;

use App\Models\Report;
use App\Models\ReportFarmer;
use App\Models\ReportReviewEvent;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ReportFarmerOfficeApiTest extends TestCase
{
    use RefreshDatabase;

    private User $reviewer;

    private Report $report;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPilotFixtures();
        $this->reviewer = User::factory()->reviewer()->create();
        $this->report = Report::factory()->create([
            'barangay' => 'Aga',
            'farmer_or_farm_owner_name' => 'Juan dela Cruz',
        ]);
    }

    private function farmer(array $attributes = []): User
    {
        return User::factory()->farmer()->create(array_merge(['barangay' => 'Aga'], $attributes));
    }

    private function base(?Report $report = null): string
    {
        return '/api/v1/reports/'.($report ?? $this->report)->uuid;
    }

    private function as(?User $user = null): static
    {
        Sanctum::actingAs($user ?? $this->reviewer);

        return $this;
    }

    public function test_reviewer_and_admin_can_link_list_and_unlink(): void
    {
        $farmer = $this->farmer(['name' => 'Juan Cruz']);

        $this->as()->postJson($this->base().'/farmers', ['farmer_uuid' => $farmer->uuid])
            ->assertCreated()
            ->assertJsonPath('data.uuid', $farmer->uuid)
            ->assertJsonPath('data.name', 'Juan Cruz')
            ->assertJsonPath('data.barangay', 'Aga')
            ->assertJsonPath('data.method', 'office_linked')
            ->assertJsonPath('warnings', []);

        $this->as(User::factory()->admin()->create())->getJson($this->base().'/farmers')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.uuid', $farmer->uuid);

        $this->as()->deleteJson($this->base().'/farmers/'.$farmer->uuid, ['reason' => 'Wrong person'])
            ->assertOk()->assertJsonPath('meta.changed', true);

        $this->as()->getJson($this->base().'/farmers')->assertOk()->assertJsonCount(0, 'data');
        $this->assertSame(ReportFarmer::STATE_UNLINKED, ReportFarmer::query()->sole()->state);
    }

    public function test_responses_never_expose_the_full_email_or_extra_account_fields(): void
    {
        $farmer = $this->farmer(['email' => 'juan.farmer@example.test']);

        $body = $this->as()->postJson($this->base().'/farmers', ['farmer_uuid' => $farmer->uuid])->assertCreated()->json('data');

        $this->assertSame('j***@example.test', $body['masked_email']);
        $this->assertSame(['uuid', 'name', 'barangay', 'masked_email', 'method', 'linked_at'], array_keys($body));
        $this->assertStringNotContainsString('juan.farmer', json_encode($this->as()->getJson($this->base().'/farmers')->json()));
    }

    public function test_link_is_idempotent(): void
    {
        $farmer = $this->farmer();
        $this->as()->postJson($this->base().'/farmers', ['farmer_uuid' => $farmer->uuid])->assertCreated();
        $this->as()->postJson($this->base().'/farmers', ['farmer_uuid' => $farmer->uuid])->assertOk();

        $this->assertSame(1, ReportFarmer::query()->count());
        $this->assertSame(1, ReportReviewEvent::query()->count());
    }

    public function test_unlink_is_idempotent_and_requires_a_reason_up_to_200_characters(): void
    {
        $farmer = $this->farmer();
        $url = $this->base().'/farmers/'.$farmer->uuid;
        $this->as()->postJson($this->base().'/farmers', ['farmer_uuid' => $farmer->uuid])->assertCreated();

        $this->as()->deleteJson($url)->assertStatus(422)->assertJsonPath('code', 'VALIDATION_ERROR');
        $this->as()->deleteJson($url, ['reason' => '   '])->assertStatus(422);
        $this->as()->deleteJson($url, ['reason' => str_repeat('a', 201)])->assertStatus(422);
        $this->assertTrue(ReportFarmer::query()->sole()->isActive());

        $this->as()->deleteJson($url, ['reason' => str_repeat('a', 200)])->assertOk()->assertJsonPath('meta.changed', true);
        $this->as()->deleteJson($url, ['reason' => 'Again'])->assertOk()->assertJsonPath('meta.changed', false);
        $this->assertSame(2, ReportReviewEvent::query()->count());

        $this->as()->deleteJson($this->base().'/farmers/'.$this->farmer()->uuid, ['reason' => 'Never linked'])
            ->assertOk()->assertJsonPath('meta.changed', false);
    }

    public function test_relink_after_unlink_reuses_the_row(): void
    {
        $farmer = $this->farmer();
        $this->as()->postJson($this->base().'/farmers', ['farmer_uuid' => $farmer->uuid])->assertCreated();
        $this->as()->deleteJson($this->base().'/farmers/'.$farmer->uuid, ['reason' => 'Mistake'])->assertOk();
        $this->as()->postJson($this->base().'/farmers', ['farmer_uuid' => $farmer->uuid])->assertCreated();

        $this->assertSame(1, ReportFarmer::query()->count());
        $this->assertTrue(ReportFarmer::query()->sole()->isActive());
    }

    /** @return array<int, array{0: string, 1: string, 2: array<string, mixed>}> */
    private function calls(User $farmer): array
    {
        return [
            ['getJson', '/farmers', []],
            ['postJson', '/farmers', ['farmer_uuid' => $farmer->uuid]],
            ['deleteJson', '/farmers/'.$farmer->uuid, ['reason' => 'x']],
            ['getJson', '/farmer-suggestions', []],
            ['getJson', '/farmer-search?q=abc', []],
        ];
    }

    public function test_farmers_and_field_reporters_are_forbidden_on_every_endpoint(): void
    {
        $farmer = $this->farmer();

        foreach ([$this->farmer(), User::factory()->fieldReporter()->create()] as $user) {
            foreach ($this->calls($farmer) as [$method, $path, $body]) {
                $this->as($user)->{$method}($this->base().$path, $body)->assertStatus(403);
            }
        }
        $this->assertSame(0, ReportFarmer::query()->count());
    }

    public function test_disabled_unverified_and_anonymous_callers_are_refused_on_every_endpoint(): void
    {
        $farmer = $this->farmer();

        foreach ([
            User::factory()->reviewer()->unverified()->create(),
            User::factory()->reviewer()->create(['is_active' => false]),
        ] as $user) {
            foreach ($this->calls($farmer) as [$method, $path, $body]) {
                $status = $this->as($user)->{$method}($this->base().$path, $body)->getStatusCode();
                $this->assertContains($status, [401, 403]);
            }
        }
        $this->assertSame(0, ReportFarmer::query()->count());
    }

    public function test_anonymous_callers_get_401(): void
    {
        foreach ($this->calls($this->farmer()) as [$method, $path, $body]) {
            $this->{$method}($this->base().$path, $body)->assertStatus(401);
        }
    }

    public function test_ineligible_accounts_are_refused_with_a_code(): void
    {
        $cases = [
            'NOT_A_FARMER' => User::factory()->fieldReporter()->create(),
            'FARMER_DISABLED' => $this->farmer(['is_active' => false]),
            'FARMER_UNVERIFIED' => User::factory()->farmer()->unverified()->create(),
        ];

        foreach ($cases as $code => $account) {
            $this->as()->postJson($this->base().'/farmers', ['farmer_uuid' => $account->uuid])
                ->assertStatus(422)
                ->assertJsonPath('code', $code)
                ->assertJsonStructure(['message', 'code']);
        }
        $this->as()->postJson($this->base().'/farmers', ['farmer_uuid' => (string) Str::uuid()])
            ->assertStatus(404)->assertJsonPath('code', 'FARMER_NOT_FOUND');
        $this->as()->postJson($this->base().'/farmers', ['farmer_uuid' => 'nope'])
            ->assertStatus(422)->assertJsonPath('code', 'VALIDATION_ERROR');
        $this->assertSame(0, ReportFarmer::query()->count());
    }

    public function test_barangay_mismatch_is_a_warning_and_the_link_is_still_made(): void
    {
        $farmer = $this->farmer(['barangay' => 'Bilaran']);

        $this->as()->postJson($this->base().'/farmers', ['farmer_uuid' => $farmer->uuid])
            ->assertCreated()
            ->assertJsonPath('warnings.0.code', 'BARANGAY_MISMATCH');
        $this->assertSame(1, ReportFarmer::query()->active()->count());
    }

    public function test_two_farmers_can_be_linked_to_one_case(): void
    {
        $this->as()->postJson($this->base().'/farmers', ['farmer_uuid' => $this->farmer()->uuid])->assertCreated();
        $this->as()->postJson($this->base().'/farmers', ['farmer_uuid' => $this->farmer()->uuid])->assertCreated();

        $this->as()->getJson($this->base().'/farmers')->assertJsonCount(2, 'data');
    }

    public function test_report_resource_lists_linked_farmers_and_the_timeline_shows_link_events(): void
    {
        $farmer = $this->farmer(['name' => 'Juan Cruz']);
        $this->as()->postJson($this->base().'/farmers', ['farmer_uuid' => $farmer->uuid])->assertCreated();
        $this->as()->deleteJson($this->base().'/farmers/'.$farmer->uuid, ['reason' => 'Wrong person'])->assertOk();
        $this->as()->postJson($this->base().'/farmers', ['farmer_uuid' => $this->farmer(['name' => 'Maria Cruz'])->uuid])->assertCreated();

        $response = $this->as()->getJson($this->base())->assertOk();

        $response->assertJsonCount(1, 'data.farmers');
        $response->assertJsonPath('data.farmers.0.name', 'Maria Cruz');
        $types = collect($response->json('data.case_history.entries'))->pluck('type');
        $this->assertSame(3, $types->filter(fn ($t) => $t === 'farmer_link')->count());
    }

    public function test_suggestions_rank_by_name_overlap_and_barangay_and_cap_at_five(): void
    {
        $exact = $this->farmer(['name' => 'Juan dela Cruz', 'barangay' => 'Aga']);
        $elsewhere = $this->farmer(['name' => 'Juan dela Cruz', 'barangay' => 'Bilaran']);
        $partial = $this->farmer(['name' => 'Pedro Cruz', 'barangay' => 'Aga']);
        $this->farmer(['name' => 'Maria Santos']);
        $this->farmer(['name' => 'Juan Disabled', 'is_active' => false]);
        User::factory()->farmer()->unverified()->create(['name' => 'Juan Unverified']);
        User::factory()->fieldReporter()->create(['name' => 'Juan Inspector']);

        $data = $this->as()->getJson($this->base().'/farmer-suggestions')->assertOk()->json('data');

        $this->assertSame([$exact->uuid, $elsewhere->uuid, $partial->uuid], array_column($data, 'uuid'));
        $this->assertTrue($data[0]['barangay_match']);
        $this->assertFalse($data[1]['barangay_match']);
        $this->assertSame(['uuid', 'name', 'barangay', 'masked_email', 'barangay_match'], array_keys($data[0]));

        for ($i = 0; $i < 8; $i++) {
            $this->farmer(['name' => "Juan Cruz {$i}"]);
        }
        $this->assertCount(5, $this->as()->getJson($this->base().'/farmer-suggestions')->json('data'));
    }

    public function test_suggestions_skip_linked_farmers_and_need_a_typed_name(): void
    {
        $linked = $this->farmer(['name' => 'Juan dela Cruz']);
        $this->as()->postJson($this->base().'/farmers', ['farmer_uuid' => $linked->uuid])->assertCreated();

        $this->as()->getJson($this->base().'/farmer-suggestions')->assertOk()->assertJsonCount(0, 'data');

        $blank = Report::factory()->create(['farmer_or_farm_owner_name' => null]);
        $this->as()->getJson($this->base($blank).'/farmer-suggestions')->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_search_needs_three_characters_filters_by_barangay_and_flags_linked(): void
    {
        $linked = $this->farmer(['name' => 'Ana Reyes', 'barangay' => 'Aga']);
        $this->farmer(['name' => 'Ana Lim', 'barangay' => 'Bilaran']);
        $this->as()->postJson($this->base().'/farmers', ['farmer_uuid' => $linked->uuid])->assertCreated();

        $this->as()->getJson($this->base().'/farmer-search?q=an')->assertStatus(422);
        $this->as()->getJson($this->base().'/farmer-search')->assertOk()->assertJsonCount(0, 'data');
        $this->as()->getJson($this->base().'/farmer-search?q=Ana')->assertOk()->assertJsonCount(2, 'data');

        $only = $this->as()->getJson($this->base().'/farmer-search?q=Ana&barangay=Aga')->assertOk()->json('data');
        $this->assertCount(1, $only);
        $this->assertTrue($only[0]['linked']);

        $byBarangay = $this->as()->getJson($this->base().'/farmer-search?barangay=Bilaran')->assertOk()->json('data');
        $this->assertSame('Ana Lim', $byBarangay[0]['name']);
    }

    public function test_search_is_throttled(): void
    {
        for ($i = 0; $i < 30; $i++) {
            $this->as()->getJson($this->base().'/farmer-search?q=abc')->assertOk();
        }
        $this->as()->getJson($this->base().'/farmer-search?q=abc')->assertStatus(429);
    }

    public function test_no_farmer_linked_filter_for_the_backfill_queue(): void
    {
        $named = $this->report;
        $linked = Report::factory()->create(['farmer_or_farm_owner_name' => 'Ana Reyes']);
        Report::factory()->create(['farmer_or_farm_owner_name' => null]);
        Report::factory()->create(['farmer_or_farm_owner_name' => '  ']);
        $this->as()->postJson($this->base($linked).'/farmers', ['farmer_uuid' => $this->farmer()->uuid])->assertCreated();

        $all = $this->as()->getJson('/api/v1/reports')->assertOk()->json('meta.total');
        $res = $this->as()->getJson('/api/v1/reports?farmer_link=none')->assertOk();

        $this->assertSame(4, $all);
        $this->assertSame([$named->uuid], array_column($res->json('data'), 'uuid'));
        $this->assertSame(1, $res->json('meta.total'));
        $this->as()->getJson('/api/v1/reports?farmer_link=all')->assertStatus(422);
    }
}
