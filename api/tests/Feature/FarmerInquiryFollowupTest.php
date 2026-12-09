<?php

namespace Tests\Feature;

use App\Models\FarmerInquiry;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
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
        return $farmer->createToken('phone', ['farmer:inquiry'])->plainTextToken;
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
