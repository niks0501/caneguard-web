<?php

namespace Tests\Feature;

use App\Models\NotificationPreference;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class NotificationPreferencesTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPilotFixtures();
    }

    public function test_defaults_per_role(): void
    {
        $expect = [
            [User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create(), ['action_needed' => true, 'advisory' => true, 'update' => false, 'reminder' => false]],
            [User::factory()->farmer()->create(), ['action_needed' => true, 'advisory' => true, 'update' => false, 'reminder' => false]],
            [User::factory()->inDistrict($this->pilotDistrict())->reviewer()->create(), ['action_needed' => false, 'advisory' => false, 'update' => false, 'reminder' => false]],
        ];

        foreach ($expect as [$user, $push]) {
            Sanctum::actingAs($user, ['device:write']);
            $url = $user->role === User::ROLE_REVIEWER ? '/api/v1/me/notification-preferences' : '/api/v1/mobile/me/notification-preferences';
            $response = $this->getJson($url)->assertOk();
            foreach ($push as $category => $on) {
                $response->assertJsonPath("data.categories.$category.push", $on)
                    ->assertJsonPath("data.categories.$category.in_app", true);
            }
            $response->assertJsonPath('data.quiet_hours', ['enabled' => true, 'start' => '21:00', 'end' => '06:00', 'timezone' => 'Asia/Manila']);
        }
    }

    public function test_patch_is_partial_stores_only_differences_and_returns_the_full_preferences(): void
    {
        $user = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create();
        Sanctum::actingAs($user, ['device:write']);

        $this->patchJson('/api/v1/mobile/me/notification-preferences', [
            'categories' => ['update' => ['push' => true]],
            'quiet_hours' => ['enabled' => false],
        ])->assertOk()
            ->assertJsonPath('data.categories.update.push', true)
            ->assertJsonPath('data.categories.action_needed.push', true)
            ->assertJsonPath('data.quiet_hours.enabled', false)
            ->assertJsonPath('data.quiet_hours.start', '21:00');
        $this->assertSame(
            ['categories' => ['update' => ['push' => true]], 'quiet_hours' => ['enabled' => false]],
            NotificationPreference::query()->sole()->overrides,
        );

        // Turning things back to the defaults leaves nothing stored; repeating is idempotent.
        $reset = ['categories' => ['update' => ['push' => false]], 'quiet_hours' => ['enabled' => true]];
        $this->patchJson('/api/v1/mobile/me/notification-preferences', $reset)->assertOk();
        $this->patchJson('/api/v1/mobile/me/notification-preferences', $reset)->assertOk();
        $this->assertSame(0, NotificationPreference::query()->count());
    }

    public function test_invalid_changes_answer_422_with_a_code(): void
    {
        Sanctum::actingAs(User::factory()->inDistrict($this->pilotDistrict())->reviewer()->create());
        $url = '/api/v1/me/notification-preferences';

        $this->patchJson($url, ['categories' => ['gossip' => ['push' => true]]])
            ->assertUnprocessable()->assertJsonPath('code', 'UNKNOWN_CATEGORY');
        $this->patchJson($url, ['categories' => ['update' => ['in_app' => false]]])
            ->assertUnprocessable()->assertJsonPath('code', 'IN_APP_ALWAYS_ON');
        $this->patchJson($url, ['categories' => ['update' => ['in_app' => true, 'push' => true]]])->assertOk();
        foreach (['25:00', '9:00', '12:60', 'noon'] as $bad) {
            $this->patchJson($url, ['quiet_hours' => ['start' => $bad]])
                ->assertUnprocessable()->assertJsonPath('code', 'INVALID_TIME');
        }
        $this->patchJson($url, ['quiet_hours' => ['timezone' => 'Mars/Base']])
            ->assertUnprocessable()->assertJsonPath('code', 'VALIDATION_ERROR');
        $this->patchJson($url, ['categories' => ['update' => ['push' => 'maybe']]])
            ->assertUnprocessable()->assertJsonPath('code', 'VALIDATION_ERROR');
    }

    public function test_mobile_mirror_needs_the_device_write_ability_and_web_route_needs_office_access(): void
    {
        $reporter = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create();
        Sanctum::actingAs($reporter, ['notification:read']);
        $this->getJson('/api/v1/mobile/me/notification-preferences')->assertForbidden();
        $this->getJson('/api/v1/me/notification-preferences')->assertForbidden();
    }
}
