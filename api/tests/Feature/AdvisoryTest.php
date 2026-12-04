<?php

namespace Tests\Feature;

use App\Models\Advisory;
use App\Models\Report;
use App\Models\User;
use App\Notifications\AdvisoryAvailableNotification;
use Database\Seeders\AdvisorDemoSeeder;
use Database\Seeders\OfficeAdvisorySeeder;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\Support\SeedsDemoAccounts;
use Tests\TestCase;

class AdvisoryTest extends TestCase
{
    use RefreshDatabase;
    use SeedsDemoAccounts;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPilotFixtures();
    }

    public function test_advisory_library_requires_provenance_for_validation_and_retirement_is_terminal(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        Sanctum::actingAs($reviewer);

        // Drafts only exist from before the shared pool (POST now creates an active advisory).
        $draft = Advisory::factory()->create([
            'code' => 'ADV-SMUT-001',
            'title' => 'Smut sanitation steps',
            'content' => 'Remove affected stalks and disinfect tools.',
        ]);

        $this->postJson("/api/v1/advisories/{$draft->uuid}/validate", [])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('status');

        $validated = $this->postJson("/api/v1/advisories/{$draft->uuid}/validate", [
            'validation_provenance' => 'Validated against the 2026 office guidance register.',
        ])
            ->assertOk()
            ->assertJsonPath('data.status', Advisory::STATUS_VALIDATED)
            ->assertJsonPath('data.validation_provenance', 'Validated against the 2026 office guidance register.')
            ->json('data');

        // Q4 (shared co-managed pool): a validated advisory is now editable in place. The old
        // "validated advisories cannot be edited" rule is replaced; past cases are protected by the
        // wording snapshot on each report instead (see the snapshot tests below).
        $this->patchJson("/api/v1/advisories/{$validated['uuid']}", [
            'content' => 'Updated guidance after validation.',
        ])
            ->assertOk()
            ->assertJsonPath('data.content', 'Updated guidance after validation.')
            ->assertJsonPath('data.status', Advisory::STATUS_VALIDATED);

        $this->postJson("/api/v1/advisories/{$validated['uuid']}/retire", [])
            ->assertOk()
            ->assertJsonPath('data.status', Advisory::STATUS_RETIRED);

        $this->patchJson("/api/v1/advisories/{$validated['uuid']}", [
            'content' => 'Retired advisories stay frozen.',
        ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('status');

        $this->postJson("/api/v1/advisories/{$validated['uuid']}/validate", [
            'validation_provenance' => 'A second validation must not reopen retirement.',
        ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('status');
    }

    public function test_created_advisories_are_active_at_once_with_a_generated_or_given_code(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        Sanctum::actingAs($reviewer);

        $this->postJson('/api/v1/advisories', ['title' => 'Rust scouting', 'content' => 'Scout leaves weekly.', 'category' => 'rust'])
            ->assertCreated()
            ->assertJsonPath('data.code', 'ADV-RUST-001')
            ->assertJsonPath('data.category', 'rust')
            ->assertJsonPath('data.status', Advisory::STATUS_VALIDATED)
            ->assertJsonPath('data.validated_by.uuid', $reviewer->uuid);
        $this->postJson('/api/v1/advisories', ['title' => 'Rust follow-up', 'content' => 'Re-scout in a week.', 'category' => 'RUST', 'code' => ''])
            ->assertCreated()
            ->assertJsonPath('data.code', 'ADV-RUST-002');
        $this->postJson('/api/v1/advisories', ['title' => 'Field notes', 'content' => 'Keep the case notes together.'])
            ->assertCreated()
            ->assertJsonPath('data.code', 'ADV-GENERAL-001')
            ->assertJsonPath('data.category', null);
        $this->postJson('/api/v1/advisories', ['title' => 'Custom', 'content' => 'Custom code.', 'code' => 'OFFICE.CUSTOM-9'])
            ->assertCreated()
            ->assertJsonPath('data.code', 'OFFICE.CUSTOM-9');

        $this->postJson('/api/v1/advisories', ['title' => 'Dup', 'content' => 'Dup.', 'code' => 'OFFICE.CUSTOM-9'])
            ->assertUnprocessable()->assertJsonValidationErrors('code');
        $this->postJson('/api/v1/advisories', ['title' => 'Bad', 'content' => 'Bad.', 'category' => 'weeds'])
            ->assertUnprocessable()->assertJsonValidationErrors('category');
        $this->postJson('/api/v1/advisories', ['content' => 'No title.'])
            ->assertUnprocessable()->assertJsonValidationErrors('title');

        $this->patchJson('/api/v1/advisories/'.Advisory::query()->where('code', 'ADV-GENERAL-001')->value('uuid'), [
            'title' => 'Field notes v2', 'category' => 'smut', 'code' => 'ADV-SMUT-100',
        ])->assertOk()->assertJsonPath('data.category', 'smut')->assertJsonPath('data.code', 'ADV-SMUT-100');
    }

    public function test_only_office_users_can_create_edit_or_delete_advisories(): void
    {
        $advisory = Advisory::factory()->validated()->create();

        foreach ([User::factory()->fieldReporter()->create(), User::factory()->farmer()->create()] as $outsider) {
            Sanctum::actingAs($outsider);
            $this->postJson('/api/v1/advisories', ['title' => 'T', 'content' => 'C'])->assertForbidden();
            $this->patchJson("/api/v1/advisories/{$advisory->uuid}", ['title' => 'Edited'])->assertForbidden();
            $this->deleteJson("/api/v1/advisories/{$advisory->uuid}")->assertForbidden();
        }
        $this->assertDatabaseHas('advisories', ['id' => $advisory->getKey(), 'title' => $advisory->title, 'deleted_at' => null]);

        Sanctum::actingAs(User::factory()->admin()->create());
        $this->deleteJson("/api/v1/advisories/{$advisory->uuid}")->assertOk();
    }

    public function test_editing_an_advisory_never_rewrites_the_wording_a_past_case_was_sent(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        $reporter = User::factory()->fieldReporter()->create();
        $past = Report::factory()->create(['reporter_id' => $reporter]);
        $next = Report::factory()->create(['reporter_id' => $reporter]);
        $advisory = Advisory::factory()->validated($reviewer)->create([
            'title' => 'Original title',
            'content' => 'Original wording sent to the reporter.',
        ]);

        Sanctum::actingAs($reviewer);
        $this->patchJson("/api/v1/reports/{$past->uuid}/review", ['advisory_uuid' => $advisory->uuid, 'expected_version' => 0])
            ->assertOk()
            ->assertJsonPath('data.advisory.title', 'Original title');
        $this->assertDatabaseHas('reports', [
            'id' => $past->getKey(),
            'advisory_title_snapshot' => 'Original title',
            'advisory_content_snapshot' => 'Original wording sent to the reporter.',
        ]);

        $this->patchJson("/api/v1/advisories/{$advisory->uuid}", ['title' => 'Edited title', 'content' => 'Edited wording.'])->assertOk();

        $this->getJson("/api/v1/reports/{$past->uuid}")
            ->assertOk()
            ->assertJsonPath('data.advisory.uuid', $advisory->uuid)
            ->assertJsonPath('data.advisory.title', 'Original title')
            ->assertJsonPath('data.advisory.content', 'Original wording sent to the reporter.');

        $this->patchJson("/api/v1/reports/{$next->uuid}/review", ['advisory_uuid' => $advisory->uuid, 'expected_version' => 0])
            ->assertOk()
            ->assertJsonPath('data.advisory.title', 'Edited title')
            ->assertJsonPath('data.advisory.content', 'Edited wording.');

        $token = $reporter->createToken('advisory-snapshot', ['report:status'])->plainTextToken;
        Auth::forgetGuards();
        $statuses = collect($this->withToken($token)
            ->getJson('/api/v3/mobile/reports/statuses?sync_before='.urlencode(now()->addMinute()->toISOString()))
            ->assertOk()->json('data'))->keyBy('uuid');
        $this->assertSame('Original title', $statuses[$past->uuid]['advisory']['title']);
        $this->assertSame('Original wording sent to the reporter.', $statuses[$past->uuid]['advisory']['content']);
        $this->assertSame('Edited title', $statuses[$next->uuid]['advisory']['title']);
        $this->assertSame('Edited wording.', $statuses[$next->uuid]['advisory']['content']);
    }

    public function test_a_case_without_a_snapshot_falls_back_to_the_live_advisory_wording(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        $advisory = Advisory::factory()->validated($reviewer)->create(['title' => 'Live title', 'content' => 'Live wording.']);
        $report = Report::factory()->create([
            'advisory_id' => $advisory->getKey(),
            'advisory_selected_at' => now(),
            'advisory_delivery_state' => Report::ADVISORY_DELIVERY_DELIVERED,
        ]);

        Sanctum::actingAs($reviewer);
        $this->getJson("/api/v1/reports/{$report->uuid}")
            ->assertOk()
            ->assertJsonPath('data.advisory.title', 'Live title')
            ->assertJsonPath('data.advisory.content', 'Live wording.');
    }

    public function test_the_migration_backfills_the_current_wording_onto_reports_that_already_have_an_advisory(): void
    {
        $advisory = Advisory::factory()->validated()->create(['title' => 'Before deploy', 'content' => 'Wording before deploy.']);
        $withAdvisory = Report::factory()->create(['advisory_id' => $advisory->getKey()]);
        $without = Report::factory()->create();

        $migration = require database_path('migrations/2026_11_27_000100_add_advisory_snapshots_category_and_soft_deletes.php');
        $migration->down();
        $this->assertFalse(Schema::hasColumn('reports', 'advisory_title_snapshot'));
        $this->assertFalse(Schema::hasColumn('advisories', 'deleted_at'));
        $migration->up();

        $this->assertDatabaseHas('reports', [
            'id' => $withAdvisory->getKey(),
            'advisory_title_snapshot' => 'Before deploy',
            'advisory_content_snapshot' => 'Wording before deploy.',
        ]);
        $this->assertDatabaseHas('reports', [
            'id' => $without->getKey(),
            'advisory_title_snapshot' => null,
            'advisory_content_snapshot' => null,
        ]);
    }

    public function test_an_unused_advisory_is_deleted_for_good(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        Sanctum::actingAs($reviewer);
        $uuid = $this->postJson('/api/v1/advisories', ['title' => 'Throwaway', 'content' => 'Never used.'])->assertCreated()->json('data.uuid');

        $this->deleteJson("/api/v1/advisories/{$uuid}")
            ->assertOk()
            ->assertExactJson(['data' => ['uuid' => $uuid, 'deleted' => 'hard']]);

        $this->assertDatabaseMissing('advisories', ['uuid' => $uuid]);
        $this->deleteJson("/api/v1/advisories/{$uuid}")->assertNotFound();
    }

    public function test_an_advisory_used_by_a_case_is_archived_and_the_history_survives(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        $reporter = User::factory()->fieldReporter()->create();
        $report = Report::factory()->create(['reporter_id' => $reporter]);
        $other = Report::factory()->create(['reporter_id' => $reporter]);
        $advisory = Advisory::factory()->validated($reviewer)->create(['title' => 'Kept title', 'content' => 'Kept wording.']);

        Sanctum::actingAs($reviewer);
        $this->patchJson("/api/v1/reports/{$report->uuid}/review", ['advisory_uuid' => $advisory->uuid, 'expected_version' => 0])->assertOk();

        $this->deleteJson("/api/v1/advisories/{$advisory->uuid}")
            ->assertOk()
            ->assertExactJson(['data' => ['uuid' => $advisory->uuid, 'deleted' => 'archived']]);
        $this->assertSoftDeleted('advisories', ['id' => $advisory->getKey()]);
        // Repeating the request is harmless.
        $this->deleteJson("/api/v1/advisories/{$advisory->uuid}")->assertOk()->assertJsonPath('data.deleted', 'archived');

        $this->getJson('/api/v1/advisories')->assertOk()->assertJsonMissing(['uuid' => $advisory->uuid]);
        $this->getJson("/api/v1/reports/{$report->uuid}")
            ->assertOk()
            ->assertJsonPath('data.advisory.uuid', $advisory->uuid)
            ->assertJsonPath('data.advisory.title', 'Kept title')
            ->assertJsonPath('data.advisory.content', 'Kept wording.');

        $token = $reporter->createToken('advisory-archived', ['report:status'])->plainTextToken;
        Auth::forgetGuards();
        $status = collect($this->withToken($token)
            ->getJson('/api/v3/mobile/reports/statuses?sync_before='.urlencode(now()->addMinute()->toISOString()))
            ->assertOk()->json('data'))->firstWhere('uuid', $report->uuid);
        $this->assertSame('Kept wording.', $status['advisory']['content']);
        $this->withoutToken();
        Auth::forgetGuards();
        Sanctum::actingAs($reviewer);

        $this->patchJson("/api/v1/advisories/{$advisory->uuid}", ['title' => 'Too late'])
            ->assertUnprocessable()->assertJsonValidationErrors('status');
        $this->patchJson("/api/v1/reports/{$other->uuid}/review", ['advisory_uuid' => $advisory->uuid, 'expected_version' => 0])
            ->assertUnprocessable()
            ->assertJsonPath('errors.advisory_uuid.0', Advisory::REMOVED_FROM_LIBRARY_MESSAGE);
        $this->assertNull($other->fresh()->advisory_id);
    }

    public function test_a_retired_advisory_cannot_be_selected_for_a_case(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        $report = Report::factory()->create();
        $retired = Advisory::factory()->retired()->create();

        Sanctum::actingAs($reviewer);
        $this->patchJson("/api/v1/reports/{$report->uuid}/review", ['advisory_uuid' => $retired->uuid, 'expected_version' => 0])
            ->assertUnprocessable()
            ->assertJsonPath('errors.advisory_uuid.0', Advisory::REMOVED_FROM_LIBRARY_MESSAGE);
    }

    public function test_default_seeded_advisory_is_listed_and_can_be_attached_to_a_case(): void
    {
        config([
            'caneguard.demo_users.field_reporter_password' => 'field-test-password',
            'caneguard.demo_users.reviewer_password' => 'reviewer-test-password',
            'caneguard.demo_users.admin_password' => 'admin-test-password',
            'caneguard.demo_users.expert_password' => 'expert-test-password',
        ]);
        // The library claim needs only the advisory seeders; the demo case and PNG volume stays out.
        Storage::fake('local');
        $this->seedDemoAccounts([OfficeAdvisorySeeder::class, AdvisorDemoSeeder::class]);
        $this->approveSeededPilotFixtures();

        $reviewer = User::query()->where('email', 'mao@caneguard.test')->firstOrFail();
        $reporter = User::factory()->fieldReporter()->create();
        $report = Report::factory()->create(['reporter_id' => $reporter]);
        Sanctum::actingAs($reviewer);

        $advisory = $this->getJson('/api/v1/advisories')
            ->assertOk()
            ->assertJsonCount(4, 'data')
            ->json('data.0');
        $this->assertSame(Advisory::STATUS_VALIDATED, $advisory['status']);

        $this->patchJson("/api/v1/reports/{$report->uuid}/review", [
            'action_taken' => Report::ACTION_ADVISORY_PROVIDED,
            'advisory_uuid' => $advisory['uuid'],
            'notes' => 'Office reference guidance selected for the case.',
            'expected_version' => 0,
        ])
            ->assertOk()
            ->assertJsonPath('data.advisory.uuid', $advisory['uuid'])
            ->assertJsonPath('data.advisory.code', $advisory['code'])
            ->assertJsonPath('data.advisory.delivery_state', Report::ADVISORY_DELIVERY_DELIVERED);

        $this->assertDatabaseHas('reports', [
            'id' => $report->getKey(),
            'advisory_id' => Advisory::query()->where('uuid', $advisory['uuid'])->value('id'),
            'advisory_delivery_state' => Report::ADVISORY_DELIVERY_DELIVERED,
        ]);
    }

    public function test_only_validated_advisory_can_be_selected_and_delivery_reaches_both_mobile_channels(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        $reporter = User::factory()->fieldReporter()->create();
        $report = Report::factory()->create(['reporter_id' => $reporter]);
        $draft = Advisory::factory()->create(['code' => 'ADV-DRAFT-001']);
        $validated = Advisory::factory()->validated(
            $reviewer,
            'Validated from the current office field guide.',
        )->create([
            'code' => 'ADV-SMUT-002',
            'title' => 'Sanitize tools',
            'content' => 'Remove affected stalks and disinfect tools before the next row.',
        ]);

        Sanctum::actingAs($reviewer);
        $this->patchJson("/api/v1/reports/{$report->uuid}/review", [
            'advisory_uuid' => $draft->uuid,
            'expected_version' => 0,
        ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('advisory_uuid');

        $this->patchJson("/api/v1/reports/{$report->uuid}/review", [
            'action_taken' => Report::ACTION_ADVISORY_PROVIDED,
            'advisory_uuid' => $validated->uuid,
            'notes' => 'Office guidance selected for the field reporter.',
            'expected_version' => 0,
        ])
            ->assertOk()
            ->assertJsonPath('data.advisory.code', 'ADV-SMUT-002')
            ->assertJsonPath('data.advisory.delivery_state', Report::ADVISORY_DELIVERY_DELIVERED);

        $report->refresh();
        $this->assertSame(Report::ADVISORY_DELIVERY_DELIVERED, $report->advisory_delivery_state);
        $notification = $reporter->notifications()->sole();
        $this->assertSame(AdvisoryAvailableNotification::class, $notification->type);
        $this->assertSame('advisory_available', $notification->data['event_type']);
        $this->assertSame($validated->content, $notification->data['content']);
        $this->assertSame($validated->content, $notification->data['advisory']['content']);

        $token = $reporter->createToken('advisory-status', ['report:status'])->plainTextToken;
        Auth::forgetGuards();
        $this->withToken($token)
            ->getJson('/api/v3/mobile/reports/statuses?sync_before='.urlencode(now()->addMinute()->toISOString()))
            ->assertOk()
            ->assertJsonPath('data.0.advisory.uuid', $validated->uuid)
            ->assertJsonPath('data.0.advisory.content', $validated->content)
            ->assertJsonPath('data.0.advisory.delivery_state', Report::ADVISORY_DELIVERY_DELIVERED);

        $notificationToken = $reporter->createToken('advisory-notifications', ['notification:read'])->plainTextToken;
        Auth::forgetGuards();
        $this->withToken($notificationToken)
            ->getJson('/api/v1/mobile/notifications')
            ->assertOk()
            ->assertJsonPath('data.0.event_type', AdvisoryAvailableNotification::EVENT_TYPE)
            ->assertJsonPath('data.0.content', $validated->content)
            ->assertJsonPath('data.0.advisory.title', $validated->title);

        $this->withToken($notificationToken)
            ->patchJson("/api/v1/mobile/notifications/{$notification->id}/read")
            ->assertOk();
        $this->assertSame(
            Report::ADVISORY_DELIVERY_ACKNOWLEDGED,
            $report->fresh()->advisory_delivery_state,
        );

        $this->withoutToken();
        Auth::forgetGuards();
        Sanctum::actingAs($reviewer);
        $this->patchJson("/api/v1/reports/{$report->uuid}/review", [
            'advisory_uuid' => $validated->uuid,
            'expected_version' => 1,
        ])->assertOk();
        $this->assertCount(1, $reporter->notifications()->get());
    }

    public function test_a_stale_advisory_notification_cannot_acknowledge_a_replacement(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        $reporter = User::factory()->fieldReporter()->create();
        $report = Report::factory()->create(['reporter_id' => $reporter]);
        $first = Advisory::factory()->validated($reviewer, 'First guidance source.')->create([
            'code' => 'ADV-FIRST-001',
        ]);
        $replacement = Advisory::factory()->validated($reviewer, 'Replacement guidance source.')->create([
            'code' => 'ADV-REPLACEMENT-001',
        ]);

        Sanctum::actingAs($reviewer);
        $this->patchJson("/api/v1/reports/{$report->uuid}/review", [
            'advisory_uuid' => $first->uuid,
            'expected_version' => 0,
        ])->assertOk();

        $firstNotification = $reporter->notifications()->sole();

        $this->patchJson("/api/v1/reports/{$report->uuid}/review", [
            'advisory_uuid' => $replacement->uuid,
            'expected_version' => 1,
        ])->assertOk();

        $replacementNotification = $reporter->notifications()
            ->whereNotIn('id', [$firstNotification->getKey()])
            ->sole();
        $token = $reporter->createToken('advisory-stale-read', ['notification:read'])->plainTextToken;
        Auth::forgetGuards();

        $this->withToken($token)
            ->patchJson("/api/v1/mobile/notifications/{$firstNotification->id}/read")
            ->assertOk();
        $this->assertSame(
            Report::ADVISORY_DELIVERY_DELIVERED,
            $report->fresh()->advisory_delivery_state,
        );

        $this->withToken($token)
            ->patchJson("/api/v1/mobile/notifications/{$replacementNotification->id}/read")
            ->assertOk();
        $this->assertSame(
            Report::ADVISORY_DELIVERY_ACKNOWLEDGED,
            $report->fresh()->advisory_delivery_state,
        );
    }

    public function test_mobile_read_all_acknowledges_delivered_advice_and_stamps_seen_time(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        $reporter = User::factory()->fieldReporter()->create();
        $report = Report::factory()->create(['reporter_id' => $reporter]);
        $advisory = Advisory::factory()->validated($reviewer, 'Office field guide.')->create();

        Sanctum::actingAs($reviewer);
        $this->patchJson("/api/v1/reports/{$report->uuid}/review", [
            'advisory_uuid' => $advisory->uuid,
            'expected_version' => 0,
        ])->assertOk();
        $this->assertSame(Report::ADVISORY_DELIVERY_DELIVERED, $report->fresh()->advisory_delivery_state);
        $this->assertNull($report->fresh()->advisory_acknowledged_at);

        $token = $reporter->createToken('advisory-read-all', ['notification:read'])->plainTextToken;
        Auth::forgetGuards();
        $this->withToken($token)
            ->postJson('/api/v1/mobile/notifications/read-all')
            ->assertOk()
            ->assertExactJson(['data' => [], 'meta' => ['marked_count' => 1, 'unread_count' => 0]]);

        $fresh = $report->fresh();
        $this->assertSame(Report::ADVISORY_DELIVERY_ACKNOWLEDGED, $fresh->advisory_delivery_state);
        $seenAt = $fresh->advisory_acknowledged_at;
        $this->assertNotNull($seenAt);

        $this->travel(5)->minutes();
        $this->withToken($token)
            ->postJson('/api/v1/mobile/notifications/read-all')
            ->assertOk()
            ->assertExactJson(['data' => [], 'meta' => ['marked_count' => 0, 'unread_count' => 0]]);
        $this->assertTrue($seenAt->equalTo($report->fresh()->advisory_acknowledged_at));
    }

    public function test_mobile_read_all_acknowledges_previously_read_advice_without_touching_other_reporters(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        $reporter = User::factory()->fieldReporter()->create();
        $otherReporter = User::factory()->fieldReporter()->create();
        $report = Report::factory()->create(['reporter_id' => $reporter]);
        $otherReport = Report::factory()->create(['reporter_id' => $otherReporter]);
        $advisory = Advisory::factory()->validated($reviewer, 'Office field guide.')->create();

        Sanctum::actingAs($reviewer);
        foreach ([$report, $otherReport] as $case) {
            $this->patchJson("/api/v1/reports/{$case->uuid}/review", [
                'advisory_uuid' => $advisory->uuid,
                'expected_version' => 0,
            ])->assertOk();
        }

        $notification = $reporter->notifications()->sole();
        $notification->markAsRead();
        $originalReadAt = $notification->fresh()->read_at;
        $this->travel(5)->minutes();
        $token = $reporter->createToken('advisory-legacy-read', ['notification:read'])->plainTextToken;
        Auth::forgetGuards();

        $this->withToken($token)->postJson('/api/v1/mobile/notifications/read-all')
            ->assertOk()
            ->assertExactJson(['data' => [], 'meta' => ['marked_count' => 0, 'unread_count' => 0]]);
        $this->assertTrue($originalReadAt->equalTo($notification->fresh()->read_at));
        $this->assertSame(Report::ADVISORY_DELIVERY_ACKNOWLEDGED, $report->fresh()->advisory_delivery_state);
        $seenAt = $report->fresh()->advisory_acknowledged_at;
        $this->assertNotNull($seenAt);
        $this->assertTrue($originalReadAt->equalTo($seenAt));
        $this->assertSame(Report::ADVISORY_DELIVERY_DELIVERED, $otherReport->fresh()->advisory_delivery_state);

        $this->travel(5)->minutes();
        $this->withToken($token)->postJson('/api/v1/mobile/notifications/read-all')->assertOk();
        $this->assertTrue($seenAt->equalTo($report->fresh()->advisory_acknowledged_at));
    }

    public function test_single_read_recovers_advice_at_the_original_read_time(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        $reporter = User::factory()->fieldReporter()->create();
        $report = Report::factory()->create(['reporter_id' => $reporter]);
        $advisory = Advisory::factory()->validated($reviewer, 'Office field guide.')->create();

        Sanctum::actingAs($reviewer);
        $this->patchJson("/api/v1/reports/{$report->uuid}/review", [
            'advisory_uuid' => $advisory->uuid,
            'expected_version' => 0,
        ])->assertOk();
        $notification = $reporter->notifications()->sole();
        $notification->markAsRead();
        $readAt = $notification->fresh()->read_at;
        $this->travel(5)->minutes();
        $token = $reporter->createToken('advisory-legacy-single', ['notification:read'])->plainTextToken;
        Auth::forgetGuards();

        $this->withToken($token)->patchJson("/api/v1/mobile/notifications/{$notification->id}/read")->assertOk();
        $this->assertSame(Report::ADVISORY_DELIVERY_ACKNOWLEDGED, $report->fresh()->advisory_delivery_state);
        $this->assertTrue($readAt->equalTo($report->fresh()->advisory_acknowledged_at));
    }

    public function test_read_all_does_not_acknowledge_a_notification_arriving_after_the_read_update(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        $reporter = User::factory()->fieldReporter()->create();
        $report = Report::factory()->create(['reporter_id' => $reporter]);
        $advisory = Advisory::factory()->validated($reviewer, 'Office field guide.')->create();

        Sanctum::actingAs($reviewer);
        $this->patchJson("/api/v1/reports/{$report->uuid}/review", [
            'advisory_uuid' => $advisory->uuid,
            'expected_version' => 0,
        ])->assertOk();
        $notification = $reporter->notifications()->sole();
        $notification->delete();
        $token = $reporter->createToken('advisory-late-arrival', ['notification:read'])->plainTextToken;
        Auth::forgetGuards();

        $inserted = false;
        DB::listen(function (QueryExecuted $query) use (&$inserted, $notification): void {
            if ($inserted || ! str_starts_with(strtolower(ltrim($query->sql)), 'update ')
                || ! str_contains($query->sql, 'notifications')) {
                return;
            }
            $inserted = true;
            $notification->save();
        });

        $this->withToken($token)->postJson('/api/v1/mobile/notifications/read-all')->assertOk();
        $this->assertTrue($inserted);
        $this->assertNull($notification->fresh()->read_at);
        $this->assertSame(Report::ADVISORY_DELIVERY_DELIVERED, $report->fresh()->advisory_delivery_state);
        $this->assertNull($report->fresh()->advisory_acknowledged_at);
    }

    public function test_reselecting_the_same_advisory_starts_a_new_seen_event(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        $reporter = User::factory()->fieldReporter()->create();
        $report = Report::factory()->create(['reporter_id' => $reporter]);
        $a = Advisory::factory()->validated($reviewer, 'Guide A.')->create();
        $b = Advisory::factory()->validated($reviewer, 'Guide B.')->create();

        Sanctum::actingAs($reviewer);
        foreach ([[$a, 0], [$b, 1], [$a, 2]] as [$advisory, $version]) {
            $this->travel(1)->minutes();
            $this->patchJson("/api/v1/reports/{$report->uuid}/review", [
                'advisory_uuid' => $advisory->uuid,
                'expected_version' => $version,
            ])->assertOk();
        }
        $this->assertSame(Report::ADVISORY_DELIVERY_DELIVERED, $report->fresh()->advisory_delivery_state);
        $firstA = $reporter->notifications()->where('data->advisory_uuid', $a->uuid)->reorder('created_at')->firstOrFail();
        $reselected = $reporter->notifications()->where('data->advisory_uuid', $a->uuid)->reorder('created_at', 'desc')->firstOrFail();
        $this->assertNotSame($firstA->id, $reselected->id);

        $token = $reporter->createToken('advisory-reselect', ['notification:read'])->plainTextToken;
        Auth::forgetGuards();
        $this->travel(1)->minutes();

        $this->withToken($token)->patchJson("/api/v1/mobile/notifications/{$firstA->id}/read")->assertOk();
        $this->assertSame(Report::ADVISORY_DELIVERY_DELIVERED, $report->fresh()->advisory_delivery_state);
        $this->assertNull($report->fresh()->advisory_acknowledged_at);

        $this->travel(2)->minutes();
        $this->withToken($token)->postJson('/api/v1/mobile/notifications/read-all')->assertOk();
        $fresh = $report->fresh();
        $this->assertSame(Report::ADVISORY_DELIVERY_ACKNOWLEDGED, $fresh->advisory_delivery_state);
        $this->assertTrue($fresh->advisory_acknowledged_at->equalTo($reselected->fresh()->read_at));
        $this->assertTrue($fresh->advisory_acknowledged_at->greaterThan($firstA->fresh()->read_at));
    }

    public function test_legacy_notifications_only_acknowledge_the_current_selection(): void
    {
        foreach (['single', 'all'] as $path) {
            foreach ([false, true] as $sameSecond) {
                $this->assertLegacySelectionMatching($path, $sameSecond);
            }
        }
    }

    private function assertLegacySelectionMatching(string $path, bool $sameSecond): void
    {
        $this->travelTo(now()->startOfSecond()->addMilliseconds(500));
        $reviewer = User::factory()->reviewer()->create();
        $reporter = User::factory()->fieldReporter()->create();
        $report = Report::factory()->create(['reporter_id' => $reporter]);
        $a = Advisory::factory()->validated($reviewer, 'Guide A.')->create();
        $b = Advisory::factory()->validated($reviewer, 'Guide B.')->create();
        $this->withoutToken();
        Auth::forgetGuards();
        Sanctum::actingAs($reviewer);
        $this->patchJson("/api/v1/reports/{$report->uuid}/review", [
            'advisory_uuid' => $a->uuid,
            'expected_version' => 0,
        ])->assertOk();
        $old = $reporter->notifications()->sole();
        $data = $old->data;
        unset($data['selection_generation']);
        $old->data = $data;
        $old->save();
        $old->markAsRead();
        $oldReadAt = $old->fresh()->read_at;

        foreach ([[$b, 1], [$a, 2]] as [$advisory, $version]) {
            if ($sameSecond) {
                $this->travelTo(now()->addMilliseconds(100));
            } else {
                $this->travel(1)->minutes();
            }
            $this->patchJson("/api/v1/reports/{$report->uuid}/review", [
                'advisory_uuid' => $advisory->uuid,
                'expected_version' => $version,
            ])->assertOk();
        }
        $current = $reporter->notifications()->where('data->advisory_uuid', $a->uuid)
            ->where('id', '!=', $old->id)->sole();
        $data = $current->data;
        unset($data['selection_generation']);
        $current->data = $data;
        $current->save();
        $this->assertTrue($current->created_at->lessThan($report->fresh()->advisory_selected_at));
        if ($path === 'all') {
            $current->delete();
        }
        $token = $reporter->createToken('legacy-selection', ['notification:read'])->plainTextToken;
        Auth::forgetGuards();

        if ($path === 'single') {
            $this->withToken($token)->patchJson("/api/v1/mobile/notifications/{$old->id}/read")->assertOk();
        } else {
            $this->withToken($token)->postJson('/api/v1/mobile/notifications/read-all')->assertOk();
        }
        $this->assertSame(Report::ADVISORY_DELIVERY_DELIVERED, $report->fresh()->advisory_delivery_state);
        $this->assertNull($report->fresh()->advisory_acknowledged_at);

        if ($path === 'all') {
            $current->exists = false;
            $current->save();
        }
        $this->travel(1)->minutes();
        $current->markAsRead();
        $currentReadAt = $current->fresh()->read_at;
        $this->travel(1)->minutes();
        if ($path === 'single') {
            $this->withToken($token)->patchJson("/api/v1/mobile/notifications/{$current->id}/read")->assertOk();
        } else {
            $this->withToken($token)->postJson('/api/v1/mobile/notifications/read-all')->assertOk();
        }
        $fresh = $report->fresh();
        $this->assertSame(Report::ADVISORY_DELIVERY_ACKNOWLEDGED, $fresh->advisory_delivery_state);
        $this->assertTrue($currentReadAt->equalTo($fresh->advisory_acknowledged_at));
        $this->assertTrue($fresh->advisory_acknowledged_at->greaterThan($oldReadAt));
    }

    public function test_read_paths_do_not_acknowledge_a_selection_replaced_during_matching(): void
    {
        foreach (['single', 'all'] as $path) {
            foreach (['replacement', 'reselection'] as $change) {
                $this->assertSelectionChangeIsNotAcknowledged($path, $change);
            }
        }
    }

    private function assertSelectionChangeIsNotAcknowledged(string $path, string $change): void
    {
        $reviewer = User::factory()->reviewer()->create();
        $reporter = User::factory()->fieldReporter()->create();
        $report = Report::factory()->create(['reporter_id' => $reporter]);
        $advisory = Advisory::factory()->validated($reviewer, 'Guide A.')->create();
        $replacement = Advisory::factory()->validated($reviewer, 'Guide B.')->create();
        $this->withoutToken();
        Auth::forgetGuards();
        Sanctum::actingAs($reviewer);
        $this->patchJson("/api/v1/reports/{$report->uuid}/review", [
            'advisory_uuid' => $advisory->uuid,
            'expected_version' => 0,
        ])->assertOk();
        $notification = $reporter->notifications()->sole();
        $token = $reporter->createToken('selection-race', ['notification:read'])->plainTextToken;
        Auth::forgetGuards();

        $changed = false;
        DB::listen(function (QueryExecuted $query) use (&$changed, $report, $advisory, $replacement, $change): void {
            if ($changed || ! str_starts_with(strtolower(ltrim($query->sql)), 'select ')
                || ! str_contains($query->sql, 'advisories')) {
                return;
            }
            $changed = true;
            DB::table('reports')->where('id', $report->getKey())->update([
                'advisory_id' => $change === 'replacement' ? $replacement->getKey() : $advisory->getKey(),
                'advisory_selected_at' => now()->addMinute()->format('Y-m-d H:i:s.v'),
            ]);
        });

        if ($path === 'single') {
            $this->withToken($token)->patchJson("/api/v1/mobile/notifications/{$notification->id}/read")->assertOk();
        } else {
            $this->withToken($token)->postJson('/api/v1/mobile/notifications/read-all')->assertOk();
        }
        $this->assertTrue($changed);
        $this->assertSame(Report::ADVISORY_DELIVERY_DELIVERED, $report->fresh()->advisory_delivery_state);
        $this->assertNull($report->fresh()->advisory_acknowledged_at);
    }

    public function test_read_all_acknowledges_backlogs_in_batches(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        $reporter = User::factory()->fieldReporter()->create();
        $advisory = Advisory::factory()->validated($reviewer, 'Guide.')->create();
        $reports = Report::factory()->count(101)->create([
            'reporter_id' => $reporter,
            'advisory_id' => $advisory->getKey(),
            'advisory_selected_at' => now(),
            'advisory_delivery_state' => Report::ADVISORY_DELIVERY_DELIVERED,
        ]);
        foreach ($reports as $report) {
            $reporter->notify(new AdvisoryAvailableNotification(
                $reporter->uuid, $report->uuid, $report->reference_code, $advisory, '1',
                Report::selectionGeneration($report->advisory_selected_at),
            ));
        }
        $token = $reporter->createToken('batch-read', ['notification:read'])->plainTextToken;
        Auth::forgetGuards();
        $updates = 0;
        DB::listen(function (QueryExecuted $query) use (&$updates): void {
            if (str_starts_with(strtolower(ltrim($query->sql)), 'update reports set advisory_delivery_state')) {
                $updates++;
            }
        });

        $this->withToken($token)->postJson('/api/v1/mobile/notifications/read-all')
            ->assertOk()->assertJsonPath('meta.marked_count', 101);
        $this->assertSame(101, Report::query()->whereIn('id', $reports->modelKeys())
            ->where('advisory_delivery_state', Report::ADVISORY_DELIVERY_ACKNOWLEDGED)->count());
        $this->assertGreaterThan(0, $updates);
        $this->assertLessThan($reports->count(), $updates);
    }

    public function test_printable_referral_summary_includes_selected_advisory_content_and_provenance(): void
    {
        $reviewer = User::factory()->reviewer()->create(['name' => 'Office Reviewer']);
        $report = Report::factory()->create();
        $advisory = Advisory::factory()->validated(
            $reviewer,
            'Validated by the 2026 office field guide.',
        )->create([
            'title' => 'Field sanitation',
            'content' => 'Disinfect tools between rows.',
        ]);
        $report->update([
            'advisory_id' => $advisory->getKey(),
            'advisory_selected_by_id' => $reviewer->getKey(),
            'advisory_selected_at' => now()->utc(),
            'advisory_delivery_state' => Report::ADVISORY_DELIVERY_DELIVERED,
            'advisory_delivered_at' => now()->utc(),
        ]);
        $report->referrals()->create([
            'referred_by_id' => $reviewer->getKey(),
            'destination' => 'Regional crop protection office',
            'reference' => 'REF-ADVISORY-001',
            'referral_date' => now()->toDateString(),
            'office_case_state' => Report::CASE_STATE_OPEN,
            'office_verification_outcome' => Report::VERIFICATION_OUTCOME_NOT_DETERMINED,
            'office_field_validation_state' => Report::FIELD_VALIDATION_STATE_UNASSIGNED,
            'office_action_taken' => Report::ACTION_REFERRED_FOR_EXPERT_VALIDATION,
        ]);

        Sanctum::actingAs($reviewer);
        $this->getJson("/api/v1/reports/{$report->uuid}/referral/summary")
            ->assertOk()
            ->assertJsonPath('data.advisory.title', 'Field sanitation')
            ->assertJsonPath('data.advisory.content', 'Disinfect tools between rows.')
            ->assertJsonPath('data.advisory.validation_provenance', 'Validated by the 2026 office field guide.');

        $this->get("/api/v1/reports/{$report->uuid}/referral/summary")
            ->assertOk()
            ->assertSee('Office advisory')
            ->assertSee('Disinfect tools between rows.')
            ->assertSee('Validated by the 2026 office field guide.');
    }
}
