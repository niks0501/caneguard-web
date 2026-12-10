<?php

namespace Tests\Feature;

use App\Models\FarmerInquiry;
use App\Models\User;
use App\Notifications\Push\PushEligibility;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Notifications\Channels\DatabaseChannel;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class FarmerInquiryFollowupTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        config(['caneguard.farmer.followups_enabled' => true]);
    }

    private function picture(): UploadedFile
    {
        $image = imagecreatetruecolor(40, 30);
        imagefill($image, 0, 0, (int) imagecolorallocate($image, 30, 120, 40));
        ob_start();
        imagejpeg($image);

        return UploadedFile::fake()->createWithContent('leaf.jpg', (string) ob_get_clean());
    }

    private function token(User $farmer): string
    {
        return $farmer->createToken('phone', ['farmer:inquiry', 'farmer:notification'])->plainTextToken;
    }

    private function office(User $user): static
    {
        $this->flushHeaders();
        $this->app['auth']->forgetGuards();

        return $this->actingAs($user, 'web');
    }

    private function mobile(string $token): static
    {
        $this->app['auth']->forgetGuards();

        return $this->withToken($token);
    }

    public function test_partial_followup_with_two_original_photos_stays_open_and_replays_without_another_file(): void
    {
        $farmer = User::factory()->farmer()->create();
        $token = $this->token($farmer);
        $reviewer = User::factory()->reviewer()->create();
        $created = $this->mobile($token)->post('/api/v1/mobile/farmer/inquiries', [
            'client_uuid' => (string) Str::uuid(), 'barangay' => 'Aga', 'photos' => [$this->picture(), $this->picture()],
        ], ['Accept' => 'application/json'])->assertCreated();
        $uuid = $created->json('data.uuid');
        $this->office($reviewer)->postJson("/api/v1/farmer-inquiries/$uuid/review", ['expected_lock_version' => 1])->assertOk();
        $ask = ['client_uuid' => (string) Str::uuid(), 'expected_lock_version' => 2, 'requested' => 'both', 'prompt' => 'Show the underside of the leaf.'];
        $round = $this->office($reviewer)->postJson("/api/v1/farmer-inquiries/$uuid/followups", $ask)->assertOk()->json('data.followups.0.uuid');
        $this->office($reviewer)->postJson("/api/v1/farmer-inquiries/$uuid/followups", $ask)->assertOk()->assertJsonCount(1, 'data.followups');
        $key = (string) Str::uuid();
        $url = "/api/v1/mobile/farmer/inquiries/$uuid/followups/$round/answer";
        $this->mobile($token)->post($url, ['client_uuid' => $key, 'photo' => $this->picture()], ['Accept' => 'application/json'])
            ->assertOk()->assertJsonPath('data.status', 'reviewing')->assertJsonPath('data.followups.0.state', 'answered')
            ->assertJsonPath('data.followups.0.missing_information', true)->assertJsonPath('data.followups.0.missing_photo', false)
            ->assertJsonCount(2, 'data.photos');
        $files = Storage::disk('local')->allFiles('farmer-inquiries');
        $this->assertCount(3, $files);
        $this->mobile($token)->post($url, ['client_uuid' => $key, 'photo' => $this->picture()], ['Accept' => 'application/json'])->assertOk();
        $this->assertCount(3, Storage::disk('local')->allFiles('farmer-inquiries'));
        $photoUrl = $this->mobile($token)->getJson("/api/v1/mobile/farmer/inquiries/$uuid")->assertOk()->json('data.followups.0.photo.url');
        $this->mobile($this->token(User::factory()->farmer()->create()))->get($photoUrl)->assertNotFound();
        $this->mobile($token)->get($photoUrl)->assertOk()->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->office($reviewer)->postJson("/api/v1/farmer-inquiries/$uuid/replies", ['expected_lock_version' => 4, 'body' => 'Check the new leaves.'])->assertOk()->assertJsonPath('data.status', 'replied');
    }

    public function test_one_active_ask_accepts_an_explanation_without_a_requested_photo(): void
    {
        $farmer = User::factory()->farmer()->create();
        $reviewer = User::factory()->reviewer()->create();
        $record = FarmerInquiry::query()->create(['user_id' => $farmer->id, 'client_uuid' => (string) Str::uuid(), 'barangay' => 'Aga', 'status' => 'reviewing']);
        $url = "/api/v1/farmer-inquiries/{$record->uuid}/followups";
        $ask = ['client_uuid' => (string) Str::uuid(), 'expected_lock_version' => 1, 'requested' => 'photo', 'prompt' => 'Show the affected leaf.'];
        $round = $this->office($reviewer)->postJson($url, $ask)->assertOk()->json('data.followups.0.uuid');
        $this->office($reviewer)->postJson($url, [...$ask, 'client_uuid' => (string) Str::uuid(), 'expected_lock_version' => 2])->assertStatus(409);
        config(['caneguard.farmer.followups_enabled' => false]);
        $this->mobile($this->token($farmer))->postJson("/api/v1/mobile/farmer/inquiries/{$record->uuid}/followups/$round/answer", [
            'client_uuid' => (string) Str::uuid(), 'body' => 'I cannot take a photo today.',
        ])->assertOk()->assertJsonPath('data.followups.0.missing_photo', true)->assertJsonPath('data.status', 'reviewing');
        $this->office($reviewer)->postJson($url, [...$ask, 'client_uuid' => (string) Str::uuid(), 'expected_lock_version' => 3])->assertStatus(503);
    }

    public function test_ask_creates_one_owner_only_notification_with_an_inquiry_target_on_retry(): void
    {
        config(['caneguard.farmer.notifications_enabled' => true]);
        $farmer = User::factory()->farmer()->create();
        $other = User::factory()->farmer()->create();
        $reviewer = User::factory()->reviewer()->create();
        $inquiry = FarmerInquiry::query()->create(['user_id' => $farmer->id, 'client_uuid' => (string) Str::uuid(), 'barangay' => 'Aga', 'status' => 'reviewing']);
        $payload = ['client_uuid' => (string) Str::uuid(), 'expected_lock_version' => 1, 'requested' => 'photo', 'prompt' => 'Show the underside.'];
        $url = "/api/v1/farmer-inquiries/{$inquiry->uuid}/followups";
        $this->office($reviewer)->postJson($url, $payload)->assertOk();
        $this->office($reviewer)->postJson($url, $payload)->assertOk();
        $this->assertSame(1, $farmer->notifications()->count());
        $this->assertSame(0, $other->notifications()->count());
        $notification = $farmer->notifications()->firstOrFail();
        $this->assertSame('farmer_inquiry_followup', $notification->data['event_type']);
        $this->assertSame($inquiry->uuid, $notification->data['inquiry_uuid']);
        $this->assertStringNotContainsString('underside', json_encode($notification->data));
        $this->mobile($this->token($farmer))->getJson('/api/v1/mobile/notifications')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.event_type', 'farmer_inquiry_followup')
            ->assertJsonPath('data.0.actions.0.id', 'open_inquiry')->assertJsonPath('data.0.actions.0.target.uuid', $inquiry->uuid);
        $this->mobile($this->token($other))->getJson('/api/v1/mobile/notifications')->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_accepted_ask_queues_one_private_owner_push_and_replay_queues_no_more(): void
    {
        config(['caneguard.farmer.notifications_enabled' => true, 'services.expo.enabled' => true, 'services.expo.access_token' => null, 'services.expo.burst_window_seconds' => 30]);
        Http::preventStrayRequests();
        Http::fake(['exp.host/*' => Http::response(['data' => [['status' => 'ok', 'id' => 'ticket']]])]);
        $this->travelTo('2026-12-08 02:00:00');
        $farmer = User::factory()->farmer()->create(['preferred_language' => 'en']);
        $reviewer = User::factory()->reviewer()->create();
        $token = $farmer->createToken('phone', ['farmer:inquiry', 'farmer:notification', 'device:write'])->plainTextToken;
        $pushToken = 'ExpoPushToken['.Str::random(24).']';
        $this->mobile($token)->putJson('/api/v1/mobile/devices/'.Str::uuid(), ['expo_push_token' => $pushToken, 'platform' => 'android', 'app_version' => '3.9.0'])->assertOk();
        $inquiry = FarmerInquiry::query()->create(['user_id' => $farmer->id, 'client_uuid' => (string) Str::uuid(), 'barangay' => 'Aga', 'status' => 'reviewing']);
        $payload = ['client_uuid' => (string) Str::uuid(), 'expected_lock_version' => 1, 'requested' => 'photo', 'prompt' => 'Show the underside of the leaf.'];
        $url = "/api/v1/farmer-inquiries/{$inquiry->uuid}/followups";
        $this->office($reviewer)->postJson($url, $payload)->assertOk();
        $this->office($reviewer)->postJson($url, $payload)->assertOk();
        $this->travel(31)->seconds();
        $this->assertSame(0, Artisan::call('notifications:flush-pushes'));
        Http::assertSentCount(1);
        $messages = collect(Http::recorded())->flatMap(fn ($exchange) => $exchange[0]->data());
        $this->assertCount(1, $messages);
        $message = $messages->first();
        $this->assertSame($pushToken, $message['to']);
        $this->assertSame('farmer_inquiry_followup', $message['data']['event_type']);
        $this->assertSame('open_inquiry', $message['data']['action_id']);
        $this->assertSame($inquiry->uuid, $message['data']['inquiry_uuid']);
        $this->assertStringNotContainsString('underside', json_encode($message));
        $this->assertSame(1, $farmer->notifications()->count());
    }

    public function test_push_eligibility_failure_does_not_lose_owner_inbox_item(): void
    {
        config(['caneguard.farmer.notifications_enabled' => true]);
        $farmer = User::factory()->farmer()->create();
        $reviewer = User::factory()->reviewer()->create();
        $inquiry = FarmerInquiry::query()->create(['user_id' => $farmer->id, 'client_uuid' => (string) Str::uuid(), 'barangay' => 'Aga', 'status' => 'reviewing']);
        $this->app->bind(PushEligibility::class, fn () => throw new \RuntimeException('Push unavailable'));
        $payload = ['client_uuid' => (string) Str::uuid(), 'expected_lock_version' => 1, 'requested' => 'information', 'prompt' => 'When did it start?'];
        $url = "/api/v1/farmer-inquiries/{$inquiry->uuid}/followups";
        $this->office($reviewer)->postJson($url, $payload)->assertOk();
        $this->office($reviewer)->postJson($url, $payload)->assertOk();
        $this->assertSame(1, $inquiry->followups()->count());
        $this->assertSame(1, $farmer->notifications()->count());
        $this->assertSame(2, $inquiry->fresh()->lock_version);
    }

    public function test_failed_owner_inbox_write_rolls_back_the_ask(): void
    {
        config(['caneguard.farmer.notifications_enabled' => true]);
        $farmer = User::factory()->farmer()->create();
        $reviewer = User::factory()->reviewer()->create();
        $inquiry = FarmerInquiry::query()->create(['user_id' => $farmer->id, 'client_uuid' => (string) Str::uuid(), 'barangay' => 'Aga', 'status' => 'reviewing']);
        $channel = \Mockery::mock(DatabaseChannel::class);
        $channel->shouldReceive('send')->once()->andThrow(new \RuntimeException('Inbox unavailable'));
        $this->app->instance(DatabaseChannel::class, $channel);
        $payload = ['client_uuid' => (string) Str::uuid(), 'expected_lock_version' => 1, 'requested' => 'information', 'prompt' => 'When did it start?'];
        $this->office($reviewer)->postJson("/api/v1/farmer-inquiries/{$inquiry->uuid}/followups", $payload)->assertStatus(500);
        $this->assertSame(1, $inquiry->fresh()->lock_version);
        $this->assertSame(0, $inquiry->followups()->count());
        $this->assertSame(0, $farmer->notifications()->count());
        $this->app->forgetInstance(DatabaseChannel::class);
        $this->office($reviewer)->postJson("/api/v1/farmer-inquiries/{$inquiry->uuid}/followups", $payload)->assertOk();
        $this->assertSame(1, $farmer->notifications()->count());
    }

    public function test_lists_expose_only_the_latest_state_while_detail_keeps_history(): void
    {
        $farmer = User::factory()->farmer()->create();
        $reviewer = User::factory()->reviewer()->create();
        $inquiry = FarmerInquiry::query()->create(['user_id' => $farmer->id, 'client_uuid' => (string) Str::uuid(), 'barangay' => 'Aga', 'status' => 'reviewing']);
        $inquiry->followups()->create(['ask_key' => (string) Str::uuid(), 'requested' => 'information', 'prompt' => 'First question', 'answer' => 'First answer', 'answered_at' => now()]);
        $inquiry->followups()->create(['ask_key' => (string) Str::uuid(), 'requested' => 'photo', 'prompt' => 'Second question', 'withdrawn_at' => now()]);
        $this->office($reviewer)->getJson('/api/v1/farmer-inquiries')->assertOk()->assertJsonPath('data.0.followup_state', 'withdrawn')->assertJsonMissingPath('data.0.followups');
        $this->mobile($this->token($farmer))->getJson('/api/v1/mobile/farmer/inquiries')->assertOk()->assertJsonPath('data.0.followup_state', 'withdrawn')->assertJsonMissingPath('data.0.followups');
        $this->office($reviewer)->getJson("/api/v1/farmer-inquiries/{$inquiry->uuid}")->assertOk()->assertJsonCount(2, 'data.followups')->assertJsonPath('data.followups.0.prompt', 'First question');
    }

    public function test_only_owner_can_answer_and_withdrawal_or_stale_versions_do_not_change_the_round(): void
    {
        $farmer = User::factory()->farmer()->create();
        $other = User::factory()->farmer()->create();
        $reviewer = User::factory()->reviewer()->create();
        $inquiry = FarmerInquiry::query()->create(['user_id' => $farmer->id, 'client_uuid' => (string) Str::uuid(), 'barangay' => 'Aga', 'status' => 'reviewing']);
        $uuid = $inquiry->uuid;
        $ask = ['client_uuid' => (string) Str::uuid(), 'expected_lock_version' => 1, 'requested' => 'photo', 'prompt' => 'Show the leaf.'];
        $round = $this->office($reviewer)->postJson("/api/v1/farmer-inquiries/$uuid/followups", $ask)->assertOk()->json('data.followups.0.uuid');
        $this->mobile($this->token($other))->postJson("/api/v1/mobile/farmer/inquiries/$uuid/followups/$round/answer", ['client_uuid' => (string) Str::uuid(), 'body' => 'No photo available.'])->assertNotFound();
        $this->mobile($this->token($farmer))->post("/api/v1/mobile/farmer/inquiries/$uuid/followups/$round/answer", ['client_uuid' => (string) Str::uuid(), 'photo' => UploadedFile::fake()->createWithContent('leaf.jpg', 'not an image')], ['Accept' => 'application/json'])->assertUnprocessable();
        $this->assertCount(0, Storage::disk('local')->allFiles('farmer-inquiries'));
        $this->office($reviewer)->postJson("/api/v1/farmer-inquiries/$uuid/replies", ['expected_lock_version' => 2, 'body' => 'A reply.'])->assertStatus(409);
        $this->office($reviewer)->postJson("/api/v1/farmer-inquiries/$uuid/followups/$round/withdraw", ['expected_lock_version' => 1])->assertStatus(409);
        $this->office($reviewer)->postJson("/api/v1/farmer-inquiries/$uuid/followups/$round/withdraw", ['expected_lock_version' => 2])->assertOk();
        $this->mobile($this->token($farmer))->postJson("/api/v1/mobile/farmer/inquiries/$uuid/followups/$round/answer", ['client_uuid' => (string) Str::uuid(), 'body' => 'No photo available.'])->assertStatus(409);
        $this->assertCount(0, Storage::disk('local')->allFiles('farmer-inquiries'));
    }
}
