<?php

namespace Tests\Feature;

use App\Models\DistrictMembership;
use App\Models\Report;
use App\Models\ReportFarmer;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class MobileReportUploadFarmerLinkTest extends TestCase
{
    use RefreshDatabase;

    private User $reporter;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPilotFixtures();
        Storage::fake('local');
        $this->reporter = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create();
    }

    private function farmer(array $attributes = []): User
    {
        return User::factory()->farmer()->create(array_merge(['barangay' => 'Mabini'], $attributes));
    }

    private function submit(string $clientUuid, array $overrides = [], string $version = 'v3'): TestResponse
    {
        $image = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', true);

        return $this->withToken($this->reporter->createToken('upload', ['report:submit'])->plainTextToken)
            ->withHeader('Accept', 'application/json')
            ->post("/api/{$version}/mobile/reports", array_replace([
                'client_uuid' => $clientUuid,
                'image' => UploadedFile::fake()->createWithContent('leaf.png', $image),
                'image_source_type' => 'camera',
                'predicted_label' => Report::LABEL_SMUT,
                'confidence' => 0.97,
                'class_scores' => ['healthy' => 0.01, 'mosaic' => 0.01, 'rust' => 0.01, 'smut' => 0.97],
                'symptom_keys' => [Report::LABEL_SMUT],
                'checklist_consistency' => 'consistent',
                'barangay' => 'Mabini',
                'model_version' => 'v1.0-mobilenetv2',
                'preprocess_ms' => 12.5,
                'inference_ms' => 95.75,
                'total_ms' => 122.25,
                'captured_at' => '2026-09-13T10:00:00.000Z',
            ], $overrides));
    }

    private function links(string $clientUuid)
    {
        return ReportFarmer::query()->whereHas('report', fn ($q) => $q->where('client_uuid', $clientUuid))->get();
    }

    public function test_a_valid_farmer_is_linked_as_inspector_confirmed_and_audited(): void
    {
        $farmer = $this->farmer();
        $clientUuid = fake()->uuid();

        $response = $this->submit($clientUuid, ['farmer_user_uuid' => $farmer->uuid])->assertCreated();

        $response->assertJsonMissingPath('meta');
        $response->assertJsonPath('data.farmer_link', ['status' => 'linked', 'reason_code' => null]);
        $link = $this->links($clientUuid)->sole();
        $this->assertSame($farmer->id, $link->farmer_user_id);
        $this->assertSame(ReportFarmer::METHOD_INSPECTOR_CONFIRMED, $link->method);
        $this->assertSame(ReportFarmer::STATE_ACTIVE, $link->state);
        $this->assertSame($this->reporter->id, $link->linked_by_id);

        $event = $link->report->reviewEvents()->where('action_taken', 'farmer_linked')->sole();
        $this->assertSame($this->reporter->id, $event->actor_id);
        $this->assertStringNotContainsString('Warning', (string) $event->notes);
    }

    public function test_an_uppercase_uuid_still_links(): void
    {
        $farmer = $this->farmer();
        $clientUuid = fake()->uuid();

        $this->submit($clientUuid, ['farmer_user_uuid' => strtoupper($farmer->uuid)])->assertCreated()->assertJsonMissingPath('meta');

        $this->assertCount(1, $this->links($clientUuid));
    }

    public function test_a_barangay_mismatch_is_still_linked_and_recorded_in_the_audit_notes(): void
    {
        $farmer = $this->farmer(['barangay' => 'Elsewhere']);
        $clientUuid = fake()->uuid();

        $this->submit($clientUuid, ['farmer_user_uuid' => $farmer->uuid])->assertCreated()->assertJsonMissingPath('meta');

        $link = $this->links($clientUuid)->sole();
        $notes = (string) $link->report->reviewEvents()->where('action_taken', 'farmer_linked')->sole()->notes;
        $this->assertStringContainsString('Warning', $notes);
        $this->assertStringContainsString('Elsewhere', $notes);
    }

    public function test_an_unknown_uuid_saves_the_report_with_no_link_and_a_warning(): void
    {
        $clientUuid = fake()->uuid();

        $response = $this->submit($clientUuid, ['farmer_user_uuid' => fake()->uuid()])->assertCreated();

        $response->assertJsonPath('meta.warnings.0.code', 'FARMER_LINK_REJECTED')
            ->assertJsonCount(1, 'meta.warnings');
        $this->assertIsString($response->json('meta.warnings.0.message'));
        $this->assertSame(1, Report::query()->where('client_uuid', $clientUuid)->count());
        $this->assertCount(0, $this->links($clientUuid));
    }

    public function test_ineligible_accounts_are_rejected_with_a_warning_and_the_report_is_kept(): void
    {
        $cases = [
            'disabled farmer' => $this->farmer(['is_active' => false]),
            'unverified farmer' => User::factory()->farmer()->unverified()->create(['barangay' => 'Mabini']),
            'not a farmer' => User::factory()->inDistrict($this->pilotDistrict())->reviewer()->create(),
        ];

        foreach ($cases as $label => $account) {
            $clientUuid = fake()->uuid();

            $this->submit($clientUuid, ['farmer_user_uuid' => $account->uuid])
                ->assertCreated()
                ->assertJsonPath('meta.warnings.0.code', 'FARMER_LINK_REJECTED');

            $this->assertSame(1, Report::query()->where('client_uuid', $clientUuid)->count(), $label);
            $this->assertCount(0, $this->links($clientUuid), $label);
        }
    }

    public function test_a_malformed_uuid_is_a_normal_validation_error(): void
    {
        $this->submit(fake()->uuid(), ['farmer_user_uuid' => 'not-a-uuid'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('farmer_user_uuid');
        $this->assertSame(0, Report::query()->count());
    }

    public function test_an_empty_value_means_no_link_and_no_warning(): void
    {
        $clientUuid = fake()->uuid();

        $this->submit($clientUuid, ['farmer_user_uuid' => ''])->assertCreated()->assertJsonMissingPath('meta');

        $this->assertCount(0, $this->links($clientUuid));
    }

    public function test_an_idempotent_replay_does_not_duplicate_the_link_or_the_audit(): void
    {
        $farmer = $this->farmer();
        $other = $this->farmer();
        $clientUuid = fake()->uuid();

        $this->submit($clientUuid, ['farmer_user_uuid' => $farmer->uuid])->assertCreated();
        $this->submit($clientUuid, ['farmer_user_uuid' => $farmer->uuid])->assertOk()->assertJsonMissingPath('meta');
        $this->submit($clientUuid, ['farmer_user_uuid' => $other->uuid])->assertOk();

        $this->assertSame(1, Report::query()->where('client_uuid', $clientUuid)->count());
        $links = $this->links($clientUuid);
        $this->assertCount(1, $links);
        $this->assertSame($farmer->id, $links->sole()->farmer_user_id);
        $this->assertSame(1, $links->sole()->report->reviewEvents()->where('action_taken', 'farmer_linked')->count());
    }

    public function test_a_replay_of_a_rejected_link_returns_the_original_outcome_and_does_not_create_one_later(): void
    {
        $farmer = $this->farmer();
        $clientUuid = fake()->uuid();

        $first = $this->submit($clientUuid, ['farmer_user_uuid' => fake()->uuid()])->assertCreated();
        $first->assertJsonPath('data.farmer_link', ['status' => 'rejected', 'reason_code' => 'NOT_A_FARMER']);

        // The first response was lost after the commit. The retry even names a valid farmer.
        $replay = $this->submit($clientUuid, ['farmer_user_uuid' => $farmer->uuid])->assertOk();

        $replay->assertJsonPath('data.farmer_link', ['status' => 'rejected', 'reason_code' => 'NOT_A_FARMER'])
            ->assertJsonPath('meta.warnings.0.code', 'FARMER_LINK_REJECTED');
        $this->assertSame($first->json('meta'), $replay->json('meta'));
        $this->assertSame($first->json('data.identity.uuid'), $replay->json('data.identity.uuid'));
        $this->assertSame(1, Report::query()->where('client_uuid', $clientUuid)->count());
        $this->assertCount(0, $this->links($clientUuid));
    }

    public function test_every_rejection_reason_survives_a_replay(): void
    {
        $cases = [
            'FARMER_DISABLED' => $this->farmer(['is_active' => false]),
            'FARMER_UNVERIFIED' => User::factory()->farmer()->unverified()->create(['barangay' => 'Mabini']),
            'NOT_A_FARMER' => User::factory()->inDistrict($this->pilotDistrict())->reviewer()->create(),
        ];

        foreach ($cases as $code => $account) {
            $clientUuid = fake()->uuid();
            $first = $this->submit($clientUuid, ['farmer_user_uuid' => $account->uuid])->assertCreated();
            $replay = $this->submit($clientUuid)->assertOk();

            $this->assertSame($code, $replay->json('data.farmer_link.reason_code'), $code);
            $this->assertSame($first->json('meta'), $replay->json('meta'), $code);
        }
    }

    public function test_a_replay_of_a_linked_upload_returns_linked_even_if_the_retry_names_no_farmer_or_the_farmer_is_disabled_since(): void
    {
        $farmer = $this->farmer();
        $clientUuid = fake()->uuid();

        $first = $this->submit($clientUuid, ['farmer_user_uuid' => $farmer->uuid])->assertCreated();
        $first->assertJsonPath('data.farmer_link', ['status' => 'linked', 'reason_code' => null]);

        $farmer->forceFill(['is_active' => false])->save();
        $replay = $this->submit($clientUuid)->assertOk();

        $replay->assertJsonPath('data.farmer_link', ['status' => 'linked', 'reason_code' => null])
            ->assertJsonMissingPath('meta');
        $this->assertSame(1, Report::query()->where('client_uuid', $clientUuid)->count());
        $this->assertCount(1, $this->links($clientUuid));
    }

    public function test_a_report_without_a_farmer_answers_not_requested_on_first_upload_and_replay(): void
    {
        $clientUuid = fake()->uuid();

        $this->submit($clientUuid)->assertCreated()
            ->assertJsonPath('data.farmer_link', ['status' => 'not_requested', 'reason_code' => null]);
        $this->submit($clientUuid, ['farmer_user_uuid' => $this->farmer()->uuid])->assertOk()
            ->assertJsonPath('data.farmer_link', ['status' => 'not_requested', 'reason_code' => null])
            ->assertJsonMissingPath('meta');

        $this->assertCount(0, $this->links($clientUuid));
    }

    public function test_a_report_accepted_before_the_receipt_existed_replays_without_a_link_outcome(): void
    {
        $clientUuid = fake()->uuid();
        $this->submit($clientUuid)->assertCreated();
        Report::query()->where('client_uuid', $clientUuid)->update(['farmer_link_outcome' => null]);

        $this->submit($clientUuid)->assertOk()->assertJsonMissingPath('data.farmer_link')->assertJsonMissingPath('meta');
    }

    public function test_the_receipt_survives_a_replay_after_the_reporter_lost_inspector_access(): void
    {
        $clientUuid = fake()->uuid();
        $this->submit($clientUuid, ['farmer_user_uuid' => fake()->uuid()])->assertCreated();

        DistrictMembership::query()->where('user_id', $this->reporter->getKey())->update(['revoked_at' => now()]);

        $this->submit($clientUuid)->assertOk()
            ->assertJsonPath('replayed', true)
            ->assertJsonPath('data.farmer_link', ['status' => 'rejected', 'reason_code' => 'NOT_A_FARMER'])
            ->assertJsonPath('meta.warnings.0.code', 'FARMER_LINK_REJECTED')
            ->assertJsonMissingPath('data.review');
        $this->assertSame(1, Report::query()->where('client_uuid', $clientUuid)->count());
    }

    public function test_v1_and_v2_responses_carry_no_link_outcome(): void
    {
        $clientUuid = fake()->uuid();
        $this->submit($clientUuid, [], 'v2')->assertCreated()->assertJsonMissingPath('data.farmer_link');
        $this->submit($clientUuid, [], 'v2')->assertOk()->assertJsonMissingPath('data.farmer_link');
    }

    public function test_v2_and_v1_ignore_the_field(): void
    {
        $farmer = $this->farmer();

        $v1 = ['predicted_label' => Report::LABEL_RUST, 'symptom_keys' => [Report::LABEL_RUST],
            'class_scores' => ['healthy' => 0.01, 'mosaic' => 0.01, 'rust' => 0.98], 'model_version' => 'v1.0-mobilenetv2'];

        foreach (['v2' => [], 'v1' => $v1] as $version => $overrides) {
            $clientUuid = fake()->uuid();
            $this->submit($clientUuid, ['farmer_user_uuid' => $farmer->uuid] + $overrides, $version)
                ->assertCreated()->assertJsonMissingPath('meta');
            $this->assertCount(0, $this->links($clientUuid), $version);
        }
    }

    public function test_the_response_does_not_leak_the_farmer(): void
    {
        $farmer = $this->farmer(['email' => 'leaky@example.test']);

        $content = $this->submit(fake()->uuid(), ['farmer_user_uuid' => $farmer->uuid])->assertCreated()->getContent();

        $this->assertStringNotContainsString('leaky@example.test', $content);
        $this->assertStringNotContainsString($farmer->name, $content);
    }
}
