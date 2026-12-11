<?php

namespace Tests\MySql;

use App\Models\FarmerInquiry;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

/** The accepted follow-up plan requires the real MySQL lifecycle and stale-write guard. */
class FarmerInquiryFollowupMySqlTest extends TestCase
{
    use DatabaseTransactions;

    public function test_followup_lifecycle_and_conflicting_versions_on_mysql(): void
    {
        $this->assertSame('mysql', DB::connection()->getDriverName());
        $this->assertMatchesRegularExpression('/^(caneguard_test|firstmate_[a-z0-9_]+)$/D', DB::connection()->getDatabaseName());
        config(['caneguard.farmer.followups_enabled' => true]);
        Storage::fake('local');
        $farmer = User::factory()->farmer()->create();
        $reviewer = User::factory()->reviewer()->create();
        $token = $farmer->createToken('phone', ['farmer:inquiry'])->plainTextToken;
        $image = imagecreatetruecolor(40, 30);
        imagefill($image, 0, 0, (int) imagecolorallocate($image, 30, 120, 40));
        ob_start();
        imagejpeg($image);
        $jpeg = (string) ob_get_clean();
        $picture = fn () => UploadedFile::fake()->createWithContent('leaf.jpg', $jpeg);
        $created = $this->withToken($token)->post('/api/v1/mobile/farmer/inquiries', [
            'client_uuid' => (string) Str::uuid(), 'barangay' => 'Aga', 'photos' => [$picture(), $picture()],
        ], ['Accept' => 'application/json'])->assertCreated();
        $uuid = $created->json('data.uuid');
        Auth::forgetGuards();
        $this->flushHeaders();
        $this->actingAs($reviewer, 'web')->postJson("/api/v1/farmer-inquiries/$uuid/review", ['expected_lock_version' => 1])->assertOk();
        $ask = ['client_uuid' => (string) Str::uuid(), 'expected_lock_version' => 2, 'requested' => 'both', 'prompt' => 'Show the leaf underside.'];
        $round = $this->postJson("/api/v1/farmer-inquiries/$uuid/followups", $ask)->assertOk()->json('data.followups.0.uuid');
        $this->postJson("/api/v1/farmer-inquiries/$uuid/followups", [...$ask, 'client_uuid' => (string) Str::uuid()])->assertStatus(409);
        $this->postJson("/api/v1/farmer-inquiries/$uuid/followups", $ask)->assertOk()->assertJsonCount(1, 'data.followups');
        Auth::forgetGuards();
        $key = (string) Str::uuid();
        $this->withToken($token)->post("/api/v1/mobile/farmer/inquiries/$uuid/followups/$round/answer", ['client_uuid' => $key, 'photo' => $picture()], ['Accept' => 'application/json'])
            ->assertOk()->assertJsonPath('data.status', 'reviewing')->assertJsonPath('data.followups.0.missing_information', true)->assertJsonCount(2, 'data.photos');
        $this->assertCount(3, Storage::disk('local')->allFiles('farmer-inquiries'));
        Auth::forgetGuards();
        $this->flushHeaders();
        $this->actingAs($reviewer, 'web')->postJson("/api/v1/farmer-inquiries/$uuid/replies", ['expected_lock_version' => 4, 'body' => 'Check the new leaves.'])->assertOk()->assertJsonPath('data.status', 'replied');
        $this->assertSame(5, FarmerInquiry::query()->where('uuid', $uuid)->firstOrFail()->lock_version);
    }
}
