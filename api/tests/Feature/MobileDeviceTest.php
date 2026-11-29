<?php

namespace Tests\Feature;

use App\Actions\Auth\IssueMobileToken;
use App\Actions\Auth\RevokeUserAuthentication;
use App\Models\NotificationDevice;
use App\Models\NotificationPreference;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class MobileDeviceTest extends TestCase
{
    use RefreshDatabase;

    private const TOKEN_A = 'ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]';

    private const TOKEN_B = 'ExpoPushToken[bbbbbbbbbbbbbbbbbbbbbb]';

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPilotFixtures();
    }

    private function reporter(): User
    {
        return User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create();
    }

    private function body(string $token = self::TOKEN_A): array
    {
        return ['expo_push_token' => $token, 'platform' => 'android', 'app_version' => '1.4.0'];
    }

    public function test_put_is_an_idempotent_upsert_that_never_echoes_the_token(): void
    {
        $user = $this->reporter();
        Sanctum::actingAs($user, ['device:write']);
        $id = (string) Str::uuid();

        $first = $this->putJson("/api/v1/mobile/devices/{$id}", $this->body())
            ->assertOk()
            ->assertJsonPath('data.installation_id', $id)
            ->assertJsonPath('data.platform', 'android')
            ->assertJsonMissingPath('data.expo_push_token');
        $this->assertStringNotContainsString('PushToken', $first->getContent());

        $this->putJson("/api/v1/mobile/devices/{$id}", [...$this->body(), 'app_version' => '1.5.0'])
            ->assertOk()->assertJsonPath('data.app_version', '1.5.0');

        $this->assertSame(1, NotificationDevice::query()->count());
        $device = NotificationDevice::query()->firstOrFail();
        $this->assertSame(self::TOKEN_A, $device->expo_push_token);
        $this->assertNotSame(self::TOKEN_A, $device->getRawOriginal('expo_push_token'), 'token is encrypted at rest');
    }

    public function test_installation_and_token_move_to_the_user_who_registers_them(): void
    {
        $a = $this->reporter();
        $b = $this->reporter();
        $id = (string) Str::uuid();

        Sanctum::actingAs($a, ['device:write']);
        $this->putJson("/api/v1/mobile/devices/{$id}", $this->body())->assertOk();

        Sanctum::actingAs($b, ['device:write']);
        $this->putJson("/api/v1/mobile/devices/{$id}", $this->body(self::TOKEN_B))->assertOk();
        $this->assertSame($b->id, NotificationDevice::query()->sole()->user_id);

        // Same token under a new installation id (reinstall) replaces the old row.
        $other = (string) Str::uuid();
        Sanctum::actingAs($a, ['device:write']);
        $this->putJson("/api/v1/mobile/devices/{$other}", $this->body(self::TOKEN_B))->assertOk();
        $row = NotificationDevice::query()->sole();
        $this->assertSame([$other, $a->id], [$row->installation_id, $row->user_id]);
    }

    public function test_validation_ability_and_role_checks(): void
    {
        $user = $this->reporter();
        $id = (string) Str::uuid();

        Sanctum::actingAs($user, ['device:write']);
        $this->putJson('/api/v1/mobile/devices/not-a-uuid', $this->body())
            ->assertUnprocessable()->assertJsonPath('code', 'VALIDATION_ERROR');
        $this->putJson("/api/v1/mobile/devices/{$id}", $this->body('not-a-token'))
            ->assertUnprocessable()->assertJsonPath('code', 'VALIDATION_ERROR');
        $this->putJson("/api/v1/mobile/devices/{$id}", [...$this->body(), 'platform' => 'web'])
            ->assertUnprocessable();

        Sanctum::actingAs($user, ['notification:read']);
        $this->putJson("/api/v1/mobile/devices/{$id}", $this->body())->assertForbidden();

        $reviewer = User::factory()->inDistrict($this->pilotDistrict())->reviewer()->create();
        Sanctum::actingAs($reviewer, ['device:write']);
        $this->putJson("/api/v1/mobile/devices/{$id}", $this->body())
            ->assertForbidden()->assertJsonPath('code', 'FORBIDDEN');
        $this->assertSame(0, NotificationDevice::query()->count());
    }

    public function test_farmers_can_register_and_the_endpoint_is_throttled(): void
    {
        Sanctum::actingAs(User::factory()->farmer()->create(), ['device:write']);
        $id = (string) Str::uuid();
        for ($i = 0; $i < 20; $i++) {
            $this->putJson("/api/v1/mobile/devices/{$id}", $this->body())->assertOk();
        }
        $this->putJson("/api/v1/mobile/devices/{$id}", $this->body())->assertStatus(429);
    }

    public function test_delete_is_idempotent_and_only_removes_the_callers_device(): void
    {
        $a = $this->reporter();
        $b = $this->reporter();
        $id = (string) Str::uuid();
        Sanctum::actingAs($a, ['device:write']);
        $this->putJson("/api/v1/mobile/devices/{$id}", $this->body())->assertOk();

        Sanctum::actingAs($b, ['device:write']);
        $this->deleteJson("/api/v1/mobile/devices/{$id}")->assertNoContent();
        $this->assertSame(1, NotificationDevice::query()->count());

        Sanctum::actingAs($a, ['device:write']);
        $this->deleteJson("/api/v1/mobile/devices/{$id}")->assertNoContent();
        $this->deleteJson("/api/v1/mobile/devices/{$id}")->assertNoContent();
        $this->assertSame(0, NotificationDevice::query()->count());
    }

    public function test_devices_are_removed_on_role_change_deactivation_and_token_revocation(): void
    {
        $make = function (): User {
            $user = $this->reporter();
            NotificationDevice::query()->create([
                'user_id' => $user->id, 'installation_id' => (string) Str::uuid(),
                'expo_push_token' => self::TOKEN_A.Str::random(4), 'expo_push_token_hash' => Str::random(64),
                'platform' => 'ios', 'last_registered_at' => now(),
            ]);

            return $user;
        };

        $roleChanged = $make();
        NotificationPreference::query()->create(['user_id' => $roleChanged->id, 'overrides' => ['categories' => ['update' => ['push' => true]]]]);
        $roleChanged->forceFill(['role' => User::ROLE_REVIEWER])->save();
        $this->assertSame(0, NotificationDevice::query()->where('user_id', $roleChanged->id)->count());
        $this->assertSame(0, NotificationPreference::query()->where('user_id', $roleChanged->id)->count());

        $deactivated = $make();
        $deactivated->forceFill(['is_active' => false])->save();
        $this->assertSame(0, NotificationDevice::query()->where('user_id', $deactivated->id)->count());

        $revoked = $make();
        app(RevokeUserAuthentication::class)->handle($revoked);
        $this->assertSame(0, NotificationDevice::query()->where('user_id', $revoked->id)->count());
    }

    public function test_signing_out_a_session_removes_only_that_phones_registration(): void
    {
        $user = $this->reporter();
        $token = $user->createToken('caneguard-mobile:Pixel', ['device:write'], now()->addDay());
        $token->accessToken->forceFill(['device_id' => 'phone-1'])->save();
        foreach (['phone-1' => self::TOKEN_A, 'phone-2' => self::TOKEN_B] as $authDevice => $expo) {
            NotificationDevice::query()->create([
                'user_id' => $user->id, 'installation_id' => (string) Str::uuid(), 'expo_push_token' => $expo,
                'expo_push_token_hash' => hash('sha256', $expo), 'platform' => 'ios',
                'auth_device_id' => $authDevice, 'last_registered_at' => now(),
            ]);
        }

        $token->accessToken->delete();

        $this->assertSame(['phone-2'], NotificationDevice::query()->pluck('auth_device_id')->all());
    }

    public function test_new_tokens_carry_device_write_and_older_sessions_gain_it_without_signing_in_again(): void
    {
        $this->assertContains('device:write', IssueMobileToken::abilities($this->reporter()));
        $this->assertContains('device:write', IssueMobileToken::abilities(User::factory()->farmer()->create()));
        $this->assertNotContains('device:write', IssueMobileToken::abilities(User::factory()->inDistrict($this->pilotDistrict())->reviewer()->create()));

        foreach ([$this->reporter(), User::factory()->farmer()->create()] as $user) {
            // A session minted before this change.
            $old = array_values(array_diff(IssueMobileToken::abilities($user), ['device:write']));
            $plain = $user->createToken(IssueMobileToken::TOKEN_NAME_PREFIX.'Old phone', $old, now()->addDay())->plainTextToken;

            $this->withHeader('Authorization', 'Bearer '.$plain)
                ->putJson('/api/v1/mobile/devices/'.Str::uuid(), $this->body('ExponentPushToken[old'.Str::random(12).']'))
                ->assertOk();
            $this->assertContains('device:write', $user->tokens()->first()->abilities);
            $this->flushHeaders();
            $this->app['auth']->forgetGuards();
        }
    }
}
