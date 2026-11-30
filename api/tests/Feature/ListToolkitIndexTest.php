<?php

namespace Tests\Feature;

use App\Models\FarmerInquiry;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/** The shared list toolkit parameters: sort whitelist, search, status filter and meta.counts. */
class ListToolkitIndexTest extends TestCase
{
    use RefreshDatabase;

    private function admin(): User
    {
        $admin = User::factory()->admin()->create(['name' => 'Mid Admin', 'created_at' => '2026-01-02 00:00:00']);
        $this->actingAs($admin, 'web');

        return $admin;
    }

    private function names(string $path): array
    {
        return collect($this->getJson($path)->assertOk()->json('data'))->pluck('name')->all();
    }

    public function test_web_users_sort_keys_and_unknown_key(): void
    {
        $this->admin();
        User::factory()->reviewer()->create(['name' => 'Zed Reviewer', 'created_at' => '2026-01-01 00:00:00']);
        User::factory()->reviewer()->create(['name' => 'Ann Reviewer', 'created_at' => '2026-01-03 00:00:00', 'is_active' => false]);

        $this->assertSame(['Ann Reviewer', 'Mid Admin', 'Zed Reviewer'], $this->names('/api/v1/admin/accounts'));
        $this->assertSame(['Ann Reviewer', 'Mid Admin', 'Zed Reviewer'], $this->names('/api/v1/admin/accounts?sort=name'));
        $this->assertSame(['Ann Reviewer', 'Mid Admin', 'Zed Reviewer'], $this->names('/api/v1/admin/accounts?sort=-created_at'));
        // Active accounts first, then disabled.
        $this->assertSame(['Mid Admin', 'Zed Reviewer', 'Ann Reviewer'], $this->names('/api/v1/admin/accounts?sort=status'));
        $this->getJson('/api/v1/admin/accounts?sort=password')->assertStatus(422)->assertJsonValidationErrors('sort');
        $this->getJson('/api/v1/admin/accounts?sort=created_at')->assertStatus(422);
    }

    public function test_farmer_accounts_sort_keys_filters_and_unknown_key(): void
    {
        $this->admin();
        User::factory()->farmer()->create(['name' => 'Cora', 'barangay' => 'Aga', 'created_at' => '2026-02-01 00:00:00']);
        User::factory()->farmer()->unverified()->create(['name' => 'Ben', 'barangay' => 'Aga', 'created_at' => '2026-02-03 00:00:00']);
        User::factory()->farmer()->create(['name' => 'Abe', 'barangay' => 'Banilad', 'is_active' => false, 'created_at' => '2026-02-02 00:00:00']);

        $this->assertSame(['Abe', 'Ben', 'Cora'], $this->names('/api/v1/admin/accounts/farmers'));
        $this->assertSame(['Abe', 'Ben', 'Cora'], $this->names('/api/v1/admin/accounts/farmers?sort=name'));
        $this->assertSame(['Ben', 'Abe', 'Cora'], $this->names('/api/v1/admin/accounts/farmers?sort=-created_at'));
        $this->assertSame(['Cora', 'Ben', 'Abe'], $this->names('/api/v1/admin/accounts/farmers?sort=status'));
        // Sort combines with the existing barangay, status and search filters.
        $this->assertSame(['Ben', 'Cora'], $this->names('/api/v1/admin/accounts/farmers?barangay=Aga&sort=-created_at'));
        $this->assertSame(['Ben'], $this->names('/api/v1/admin/accounts/farmers?barangay=Aga&status=invite_pending&search=be&sort=status'));
        $this->getJson('/api/v1/admin/accounts/farmers?sort=email')->assertStatus(422)->assertJsonValidationErrors('sort');
    }

    public function test_field_accounts_sort_keys_status_filter_and_unknown_key(): void
    {
        $this->pilotDistrict();
        $this->admin();
        User::factory()->fieldReporter()->create(['name' => 'Fay', 'created_at' => '2026-03-01 00:00:00']);
        User::factory()->fieldReporter()->unverified()->create(['name' => 'Eli', 'created_at' => '2026-03-03 00:00:00']);
        User::factory()->fieldReporter()->create(['name' => 'Dan', 'is_active' => false, 'created_at' => '2026-03-02 00:00:00']);

        $this->assertSame(['Dan', 'Eli', 'Fay'], $this->names('/api/v1/admin/accounts/field'));
        $this->assertSame(['Dan', 'Eli', 'Fay'], $this->names('/api/v1/admin/accounts/field?sort=name'));
        $this->assertSame(['Eli', 'Dan', 'Fay'], $this->names('/api/v1/admin/accounts/field?sort=-created_at'));
        $this->assertSame(['Fay', 'Eli', 'Dan'], $this->names('/api/v1/admin/accounts/field?sort=status'));

        $this->assertSame(['Dan'], $this->names('/api/v1/admin/accounts/field?status=disabled'));
        $this->assertSame(['Eli'], $this->names('/api/v1/admin/accounts/field?status=invite_pending'));
        $this->assertSame(['Fay'], $this->names('/api/v1/admin/accounts/field?status=active'));
        $this->assertSame(['Eli'], $this->names('/api/v1/admin/accounts/field?status=invite_pending&search=e&sort=-created_at'));
        $this->getJson('/api/v1/admin/accounts/field?status=active')->assertJsonPath('data.0.status', 'active');
        $this->getJson('/api/v1/admin/accounts/field?status=banned')->assertStatus(422)->assertJsonValidationErrors('status');
        $this->getJson('/api/v1/admin/accounts/field?sort=role')->assertStatus(422)->assertJsonValidationErrors('sort');
    }

    public function test_account_counts_are_whole_directory_totals_on_every_index(): void
    {
        $this->pilotDistrict();
        $this->admin();
        User::factory()->reviewer()->create();
        User::factory()->fieldReporter()->count(2)->create();
        User::factory()->farmer()->count(3)->create(['barangay' => 'Aga']);
        User::factory()->farmer()->create(['barangay' => 'Banilad', 'name' => 'Needle']);

        foreach (['/api/v1/admin/accounts', '/api/v1/admin/accounts/field', '/api/v1/admin/accounts/farmers'] as $path) {
            $this->getJson($path)->assertOk()->assertJsonPath('meta.counts', ['web' => 2, 'field' => 2, 'farmers' => 4]);
        }
        // Search and filters narrow the rows but never the tab badges.
        $this->getJson('/api/v1/admin/accounts/farmers?search=Needle&barangay=Banilad')
            ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('meta.counts.farmers', 4);
        $this->getJson('/api/v1/admin/accounts')->assertJsonPath('meta.total', 2)->assertJsonStructure(['meta' => ['page', 'per_page', 'total', 'counts']]);
    }

    private function inquiry(User $farmer, array $attributes): FarmerInquiry
    {
        return FarmerInquiry::query()->create($attributes + [
            'user_id' => $farmer->id, 'client_uuid' => (string) Str::uuid(), 'barangay' => 'Aga', 'status' => 'new',
        ]);
    }

    private function inquiryNames(string $query = ''): array
    {
        return collect($this->getJson('/api/v1/farmer-inquiries'.$query)->assertOk()->json('data'))->pluck('landmark')->all();
    }

    public function test_farmer_inquiry_sort_keys_search_filters_and_counts(): void
    {
        $this->actingAs(User::factory()->reviewer()->create(), 'web');
        $maria = User::factory()->farmer()->create(['name' => 'Maria Santos']);
        $jose = User::factory()->farmer()->create(['name' => 'Jose Ramos']);
        // Created oldest to newest; the replied one sits last under "waiting".
        $this->inquiry($maria, ['landmark' => 'old mill', 'created_at' => '2026-05-01 00:00:00']);
        $this->inquiry($jose, ['landmark' => 'river bend', 'barangay' => 'Banilad', 'status' => 'reviewing', 'created_at' => '2026-05-02 00:00:00']);
        $this->inquiry($maria, ['landmark' => 'chapel', 'status' => 'replied', 'created_at' => '2026-05-03 00:00:00']);
        $this->inquiry($jose, ['landmark' => 'mill road', 'created_at' => '2026-05-04 00:00:00']);

        $this->assertSame(['old mill', 'river bend', 'mill road', 'chapel'], $this->inquiryNames());
        $this->assertSame(['old mill', 'river bend', 'mill road', 'chapel'], $this->inquiryNames('?sort=waiting'));
        $this->assertSame(['mill road', 'chapel', 'river bend', 'old mill'], $this->inquiryNames('?sort=-created_at'));
        $this->getJson('/api/v1/farmer-inquiries?sort=created_at')->assertStatus(422)->assertJsonValidationErrors('sort');
        $this->getJson('/api/v1/farmer-inquiries?sort=id;drop')->assertStatus(422);

        // Search matches the farmer name or the landmark, ignoring case, and combines with the filters.
        $this->assertSame(['old mill', 'chapel'], $this->inquiryNames('?search=maria'));
        $this->assertSame(['old mill', 'mill road'], $this->inquiryNames('?search=MILL'));
        $this->assertSame(['river bend', 'mill road'], $this->inquiryNames('?search=ramos'));
        $this->assertSame(['mill road'], $this->inquiryNames('?search=ramos&status=new'));
        $this->assertSame(['river bend'], $this->inquiryNames('?search=ramos&barangay=Banilad'));
        $this->assertSame(['chapel', 'old mill'], $this->inquiryNames('?search=maria&sort=-created_at'));
        $this->assertSame([], $this->inquiryNames('?search=nobody'));
        $this->assertSame([], $this->inquiryNames('?search=%25'));

        // Counts are per status, honor search and barangay, ignore the status filter; waiting stays global.
        $this->getJson('/api/v1/farmer-inquiries')->assertJsonPath('meta.counts', ['new' => 2, 'reviewing' => 1, 'replied' => 1])
            ->assertJsonPath('meta.waiting', 3);
        $this->getJson('/api/v1/farmer-inquiries?status=replied')->assertJsonPath('meta.total', 1)
            ->assertJsonPath('meta.counts', ['new' => 2, 'reviewing' => 1, 'replied' => 1]);
        $this->getJson('/api/v1/farmer-inquiries?search=maria')->assertJsonPath('meta.counts', ['new' => 1, 'reviewing' => 0, 'replied' => 1])
            ->assertJsonPath('meta.waiting', 3);
        $this->getJson('/api/v1/farmer-inquiries?barangay=Banilad')->assertJsonPath('meta.counts', ['new' => 0, 'reviewing' => 1, 'replied' => 0]);
    }
}
