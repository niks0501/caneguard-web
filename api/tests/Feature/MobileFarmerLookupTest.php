<?php

namespace Tests\Feature;

use App\Actions\Auth\IssueMobileToken;
use App\Models\DistrictMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class MobileFarmerLookupTest extends TestCase
{
    use RefreshDatabase;

    private User $inspector;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPilotFixtures();
        $this->inspector = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create();
    }

    private function farmer(string $name, string $barangay = 'Aga', array $extra = []): User
    {
        return User::factory()->farmer()->create(array_merge(['name' => $name, 'barangay' => $barangay], $extra));
    }

    private function token(User $user, ?array $abilities = null): string
    {
        return $abilities === null
            ? app(IssueMobileToken::class)->handle($user, 'Phone', 'device-'.$user->id)->plainTextToken
            : $user->createToken('caneguard-mobile:Phone', $abilities, now()->addDay())->plainTextToken;
    }

    private function lookup(string $token, string $query = 'barangay=Aga&q=Juan'): TestResponse
    {
        // Sanctum caches the first user per test; each request must resolve its own token.
        Auth::forgetGuards();

        return $this->withToken($token)->getJson('/api/v1/mobile/farmers/lookup?'.$query);
    }

    public function test_an_inspector_gets_name_prefix_and_word_matches_in_their_barangay_ordered_by_name(): void
    {
        $this->farmer('Maria Juana Cruz');
        $this->farmer('Juan dela Cruz');
        $this->farmer('Pedro Juan Reyes');
        $this->farmer('Unrelated Person');
        $this->farmer('Juan Elsewhere', 'Bago');

        $response = $this->lookup($this->token($this->inspector))->assertOk();

        $this->assertSame(
            ['Juan dela Cruz', 'Maria Juana Cruz', 'Pedro Juan Reyes'],
            collect($response->json('data'))->pluck('name')->all(),
        );
    }

    public function test_the_barangay_match_is_case_insensitive_and_exact(): void
    {
        $this->farmer('Juan Aga', 'aga');
        $this->farmer('Juan Agana', 'Agana');

        $names = $this->lookup($this->token($this->inspector), 'barangay=AGA&q=juan')->assertOk()->json('data.*.name');

        $this->assertSame(['Juan Aga'], $names);
    }

    public function test_the_query_matches_inside_a_word_only_at_its_start(): void
    {
        $this->farmer('Marjuan Santos');

        $this->lookup($this->token($this->inspector), 'barangay=Aga&q=juan')->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_only_uuid_name_and_barangay_are_returned_and_no_email_leaks(): void
    {
        $farmer = $this->farmer('Juan Secret', 'Aga', ['email' => 'leaky.farmer@example.test']);

        $response = $this->lookup($this->token($this->inspector))->assertOk();

        $response->assertExactJson(['data' => [['uuid' => $farmer->uuid, 'name' => 'Juan Secret', 'barangay' => 'Aga']]]);
        $this->assertStringNotContainsString('leaky.farmer', $response->getContent());
        $this->assertStringNotContainsString('example.test', $response->getContent());
    }

    public function test_inactive_unverified_and_non_farmer_accounts_are_never_listed(): void
    {
        $this->farmer('Juan Disabled', 'Aga', ['is_active' => false]);
        User::factory()->farmer()->unverified()->create(['name' => 'Juan Unverified', 'barangay' => 'Aga']);
        User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create(['name' => 'Juan Inspector', 'barangay' => 'Aga']);
        $this->farmer('Juan Active');

        $this->assertSame(['Juan Active'], $this->lookup($this->token($this->inspector))->assertOk()->json('data.*.name'));
    }

    public function test_at_most_twenty_results(): void
    {
        foreach (range(1, 25) as $n) {
            $this->farmer(sprintf('Juan %02d', $n));
        }

        $this->lookup($this->token($this->inspector))->assertOk()->assertJsonCount(20, 'data');
    }

    public function test_wildcards_in_the_query_are_literal(): void
    {
        $this->farmer('Juan Cruz');

        $this->lookup($this->token($this->inspector), 'barangay=Aga&q=%25%25%25')->assertOk()->assertJsonCount(0, 'data');
        $this->lookup($this->token($this->inspector), 'barangay=Aga&q=J_a')->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_a_short_query_is_422_query_too_short_after_trimming(): void
    {
        $token = $this->token($this->inspector);

        foreach (['q=ab', 'q=%20%20ab%20%20', 'q=%20%20%20%20'] as $query) {
            $this->lookup($token, 'barangay=Aga&'.$query)
                ->assertUnprocessable()
                ->assertJsonPath('code', 'QUERY_TOO_SHORT')
                ->assertJsonStructure(['message', 'code']);
        }
    }

    public function test_barangay_is_required_and_a_missing_query_is_too_short(): void
    {
        $token = $this->token($this->inspector);

        $this->lookup($token, 'q=Juan')->assertUnprocessable()->assertJsonPath('code', 'VALIDATION_ERROR')->assertJsonValidationErrors('barangay');
        $this->lookup($token, 'barangay=Aga')->assertUnprocessable()->assertJsonPath('code', 'QUERY_TOO_SHORT');
    }

    public function test_authorization_matrix(): void
    {
        $this->farmer('Juan Cruz');

        $farmerToken = $this->token($this->farmer('Farmer Caller'));
        $reviewer = User::factory()->inDistrict($this->pilotDistrict())->reviewer()->create();
        $reviewerToken = $this->token($reviewer, ['account:security']);
        $unverified = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->unverified()->create();
        $unverifiedToken = $this->token($unverified, ['report:submit']);
        // Inspector access revoked after the session was issued.
        $revoked = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create();
        $noAccessToken = $this->token($revoked);
        DistrictMembership::query()->where('user_id', $revoked->id)->update(['revoked_at' => now()]);
        $wrongAbility = $this->token($this->inspector, ['report:status']);

        $this->lookup($this->token($this->inspector))->assertOk();
        $this->lookup($farmerToken)->assertForbidden();
        $this->lookup($reviewerToken)->assertForbidden();
        $this->lookup($unverifiedToken)->assertForbidden();
        $this->lookup($noAccessToken)->assertJsonPath('code', 'CAPABILITY_REVOKED');
        // A token that lacks report:submit is not a current inspector session.
        $this->lookup($wrongAbility)->assertUnauthorized();
        $this->getJson('/api/v1/mobile/farmers/lookup?barangay=Aga&q=Juan')->assertUnauthorized();
    }

    public function test_it_is_throttled(): void
    {
        $this->farmer('Juan Cruz');
        $token = $this->token($this->inspector);

        foreach (range(1, 30) as $_) {
            $this->lookup($token)->assertOk();
        }
        $this->lookup($token)->assertStatus(429);
    }
}
