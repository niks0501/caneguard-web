<?php

namespace Tests\Feature;

use App\Models\Report;
use App\Models\User;
use App\Notifications\FieldValidationAssignedNotification;
use App\Notifications\NewCaseSubmittedNotification;
use App\Notifications\NotificationTaxonomy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Notifications\DatabaseNotification;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class NotificationInboxTest extends TestCase
{
    use RefreshDatabase;

    private User $reviewer;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPilotFixtures();
        $this->reviewer = User::factory()->inDistrict($this->pilotDistrict())->reviewer()->create();
    }

    /** @return array<string, mixed> */
    private function insert(User $owner, string $eventType, ?Report $report, array $overrides = []): string
    {
        $id = (string) Str::uuid();
        $data = [
            'event_type' => $eventType,
            'title' => 'Title '.$eventType,
            'message' => 'Message '.$eventType,
            'report_uuid' => $report?->uuid,
            'reference_code' => $report?->reference_code,
            'assignment_uuid' => null,
        ];
        $taxonomy = NotificationTaxonomy::classify($eventType);
        DatabaseNotification::query()->insert([
            'id' => $id,
            'type' => NewCaseSubmittedNotification::class,
            'notifiable_type' => $owner->getMorphClass(),
            'notifiable_id' => $owner->getKey(),
            'data' => json_encode($data),
            'category' => $taxonomy['category'],
            'priority' => $taxonomy['priority'],
            'group_key' => NotificationTaxonomy::groupKey($eventType, $report?->uuid),
            'created_at' => now()->subMinutes(10),
            'updated_at' => now()->subMinutes(10),
            ...$overrides,
        ]);

        return $id;
    }

    private function report(string $reference): Report
    {
        return Report::factory()->inDistrict($this->pilotDistrict())->create(['reference_code' => $reference]);
    }

    public function test_taxonomy_matches_the_agreed_table_and_unknown_events_fall_back(): void
    {
        $expected = [
            'follow_up_due' => ['action_needed', 'urgent', 'open_assignment'],
            'field_validation_assigned' => ['action_needed', 'high', 'open_assignment'],
            'details_requested' => ['action_needed', 'high', 'answer_request'],
            'new_case_submitted' => ['action_needed', 'high', 'review_case'],
            'field_validation_completed' => ['action_needed', 'high', 'finish_review'],
            'details_received' => ['action_needed', 'normal', 'read_answer'],
            'advisory_available' => ['advisory', 'normal', 'read_advisory'],
            'office_review_completed' => ['update', 'normal', 'view_result'],
            'field_validation_assignment_changed' => ['update', 'normal', 'open_assignment'],
            'field_validation_assignment_reassigned' => ['update', 'low', null],
            'details_request_withdrawn' => ['update', 'low', null],
            'weekly_report_reminder' => ['reminder', 'normal', 'open_weekly_report'],
        ];
        foreach ($expected as $event => [$category, $priority, $action]) {
            $this->assertSame(['category' => $category, 'priority' => $priority], NotificationTaxonomy::classify($event), $event);
            $actions = NotificationTaxonomy::actions(['event_type' => $event, 'report_uuid' => 'r', 'assignment_uuid' => 'a']);
            $this->assertSame($action, $actions[0]['id'] ?? null, $event);
        }

        $this->assertSame(['category' => 'update', 'priority' => 'normal'], NotificationTaxonomy::classify('something_new'));
        $this->assertSame([], NotificationTaxonomy::actions(['event_type' => 'something_new']));
        $this->assertSame('case:abc', NotificationTaxonomy::groupKey('x', 'abc'));
        $this->assertSame('event:weekly_report_reminder', NotificationTaxonomy::groupKey('weekly_report_reminder', null));
    }

    public function test_creating_a_notification_stamps_the_taxonomy_columns(): void
    {
        $report = $this->report('CG-2026-0142');
        $this->reviewer->notify(new NewCaseSubmittedNotification($report->uuid, $report->reference_code));

        $row = DatabaseNotification::query()->sole();
        $this->assertSame('action_needed', $row->category);
        $this->assertSame('high', $row->priority);
        $this->assertSame('case:'.$report->uuid, $row->group_key);
        $this->assertNull($row->archived_at);

        $resource = $this->actingAs($this->reviewer, 'web')->getJson('/api/v1/notifications')
            ->assertOk()->json('data.0');
        $this->assertSame('new_case_submitted', $resource['title_key']);
        $this->assertSame(['reference_code' => $report->reference_code], $resource['params']);
        $this->assertSame([['id' => 'review_case', 'primary' => true, 'target' => ['type' => 'case', 'uuid' => $report->uuid]]], $resource['actions']);
        $this->assertNull($resource['archived_at']);
    }

    public function test_patch_changes_state_partially_and_idempotently(): void
    {
        $id = $this->insert($this->reviewer, 'new_case_submitted', $this->report('CG-2026-0001'));
        $this->actingAs($this->reviewer, 'web');

        $first = $this->patchJson("/api/v1/notifications/{$id}", ['is_read' => true])->assertOk()
            ->assertJsonPath('data.is_read', true)->assertJsonPath('data.archived_at', null);
        $readAt = $first->json('data.read_at');
        $this->assertNotNull($readAt);

        $this->travel(5)->seconds();
        $this->patchJson("/api/v1/notifications/{$id}", ['is_read' => true])->assertOk()
            ->assertJsonPath('data.read_at', $readAt);

        $archived = $this->patchJson("/api/v1/notifications/{$id}", ['archived' => true])->assertOk()
            ->assertJsonPath('data.is_read', true)->json('data.archived_at');
        $this->assertNotNull($archived);
        $this->patchJson("/api/v1/notifications/{$id}", ['archived' => true])->assertOk()
            ->assertJsonPath('data.archived_at', $archived);

        $this->patchJson("/api/v1/notifications/{$id}", ['archived' => false, 'is_read' => false])->assertOk()
            ->assertJsonPath('data.is_read', false)->assertJsonPath('data.read_at', null)
            ->assertJsonPath('data.archived_at', null);
    }

    public function test_patch_rejects_an_empty_body_and_wrong_types_with_a_code(): void
    {
        $id = $this->insert($this->reviewer, 'new_case_submitted', $this->report('CG-2026-0001'));
        $this->actingAs($this->reviewer, 'web');

        foreach ([[], ['is_read' => 'maybe'], ['archived' => ['x']], ['unrelated' => true]] as $body) {
            $this->patchJson("/api/v1/notifications/{$id}", $body)->assertStatus(422)
                ->assertJsonPath('code', 'VALIDATION_ERROR');
        }
    }

    public function test_out_of_scope_notifications_answer_404_not_403(): void
    {
        $other = User::factory()->inDistrict($this->pilotDistrict())->reviewer()->create();
        $theirs = $this->insert($other, 'new_case_submitted', $this->report('CG-2026-0002'));

        $this->actingAs($this->reviewer, 'web');
        $this->patchJson("/api/v1/notifications/{$theirs}", ['archived' => true])->assertNotFound();
        $this->patchJson('/api/v1/notifications/'.Str::uuid(), ['archived' => true])->assertNotFound();
        $this->assertNull(DatabaseNotification::query()->whereKey($theirs)->value('archived_at'));

        $inspector = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create();
        $foreignCase = Report::factory()->inDistrict($this->pilotDistrict())->create();
        $held = $this->insert($inspector, 'office_review_completed', $foreignCase);
        Sanctum::actingAs($inspector, ['notification:read']);
        $this->patchJson("/api/v1/mobile/notifications/{$held}", ['archived' => true])->assertNotFound();
    }

    public function test_bulk_patch_archives_and_reads_every_id_and_undo_restores_them(): void
    {
        $report = $this->report('CG-2026-0001');
        $ids = [
            $this->insert($this->reviewer, 'new_case_submitted', $report),
            $this->insert($this->reviewer, 'details_received', $report),
        ];
        $this->actingAs($this->reviewer, 'web');

        $this->patchJson('/api/v1/notifications', ['action' => 'read', 'ids' => $ids])->assertOk()
            ->assertJsonPath('meta.ok_count', 2)->assertJsonPath('meta.failed_count', 0)
            ->assertJsonPath('meta.unread_counts.total', 0)
            ->assertJsonPath('data.0', ['id' => $ids[0], 'status' => 'ok', 'changed' => true])
            ->assertJsonPath('data.1', ['id' => $ids[1], 'status' => 'ok', 'changed' => true]);

        // Repeating the call changes nothing, so a client's Undo must not touch these rows.
        $this->patchJson('/api/v1/notifications', ['action' => 'read', 'ids' => $ids])->assertOk()
            ->assertJsonPath('data.0.changed', false)->assertJsonPath('data.1.changed', false);
        $this->assertSame(2, DatabaseNotification::query()->whereIn('id', $ids)->whereNotNull('read_at')->count());

        $this->patchJson('/api/v1/notifications', ['action' => 'archive', 'ids' => $ids])->assertOk()
            ->assertJsonPath('meta.ok_count', 2);
        $this->assertSame(2, DatabaseNotification::query()->whereIn('id', $ids)->whereNotNull('archived_at')->count());

        // Undo: the inverse actions put both flags back.
        $this->patchJson('/api/v1/notifications', ['action' => 'unarchive', 'ids' => $ids])->assertOk();
        $this->assertSame(0, DatabaseNotification::query()->whereIn('id', $ids)->whereNotNull('archived_at')->count());
        $this->patchJson('/api/v1/notifications', ['action' => 'unread', 'ids' => $ids])->assertOk()
            ->assertJsonPath('meta.unread_counts.total', 2);
        $this->assertSame(2, DatabaseNotification::query()->whereIn('id', $ids)->whereNull('read_at')->count());
    }

    public function test_bulk_patch_reports_foreign_and_missing_ids_per_id_without_acting_on_them(): void
    {
        $other = User::factory()->inDistrict($this->pilotDistrict())->reviewer()->create();
        $mine = $this->insert($this->reviewer, 'new_case_submitted', $this->report('CG-2026-0001'));
        $theirs = $this->insert($other, 'new_case_submitted', $this->report('CG-2026-0002'));
        $missing = (string) Str::uuid();
        $this->actingAs($this->reviewer, 'web');

        $response = $this->patchJson('/api/v1/notifications', [
            'action' => 'archive',
            'ids' => [$mine, $theirs, $missing],
        ])->assertOk()
            ->assertJsonPath('meta.ok_count', 1)->assertJsonPath('meta.failed_count', 2);

        $this->assertSame([
            ['id' => $mine, 'status' => 'ok', 'changed' => true],
            ['id' => $theirs, 'status' => 'failed', 'reason' => 'not_found'],
            ['id' => $missing, 'status' => 'failed', 'reason' => 'not_found'],
        ], $response->json('data'));
        $this->assertNotNull(DatabaseNotification::query()->whereKey($mine)->value('archived_at'));
        $this->assertNull(DatabaseNotification::query()->whereKey($theirs)->value('archived_at'));
    }

    public function test_bulk_patch_validates_the_batch(): void
    {
        $id = $this->insert($this->reviewer, 'new_case_submitted', $this->report('CG-2026-0001'));
        $this->actingAs($this->reviewer, 'web');

        $tooMany = array_map(fn () => (string) Str::uuid(), range(1, 51));
        $atLimit = array_slice($tooMany, 0, 50);
        $this->patchJson('/api/v1/notifications', ['action' => 'read', 'ids' => $tooMany])->assertStatus(422)
            ->assertJsonPath('code', 'VALIDATION_ERROR');
        $this->patchJson('/api/v1/notifications', ['action' => 'read', 'ids' => $atLimit])->assertOk()
            ->assertJsonPath('meta.failed_count', 50);

        foreach ([
            ['action' => 'read', 'ids' => []],
            ['action' => 'read'],
            ['action' => 'read', 'ids' => [$id, $id]],
            ['action' => 'read', 'ids' => ['not-a-uuid']],
            ['action' => 'delete', 'ids' => [$id]],
            ['ids' => [$id]],
        ] as $body) {
            $this->patchJson('/api/v1/notifications', $body)->assertStatus(422)
                ->assertJsonPath('code', 'VALIDATION_ERROR');
        }
        $this->assertNull(DatabaseNotification::query()->whereKey($id)->value('read_at'));
    }

    public function test_bulk_patch_is_web_only_and_throttled(): void
    {
        $this->actingAs($this->reviewer, 'web');
        for ($i = 0; $i < 30; $i++) {
            $this->patchJson('/api/v1/notifications', ['action' => 'read', 'ids' => [(string) Str::uuid()]])->assertOk();
        }
        $this->patchJson('/api/v1/notifications', ['action' => 'read', 'ids' => [(string) Str::uuid()]])->assertStatus(429);

        $inspector = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create();
        $id = $this->insert($inspector, 'office_review_completed', $this->report('CG-2026-0003'));
        Sanctum::actingAs($inspector, ['notification:read']);
        $this->patchJson('/api/v1/mobile/notifications', ['action' => 'read', 'ids' => [$id]])->assertStatus(405);
        $this->assertNull(DatabaseNotification::query()->whereKey($id)->value('read_at'));
    }

    public function test_read_all_with_and_without_a_watermark_and_a_category(): void
    {
        $report = $this->report('CG-2026-0003');
        $old = $this->insert($this->reviewer, 'new_case_submitted', $report, ['created_at' => now()->subMinutes(10)]);
        $late = $this->insert($this->reviewer, 'advisory_available', $report, ['created_at' => now()->addMinute()]);
        $archived = $this->insert($this->reviewer, 'new_case_submitted', $report, ['archived_at' => now()]);
        $this->actingAs($this->reviewer, 'web');

        $this->postJson('/api/v1/notifications/read-all', ['category' => 'bogus'])->assertStatus(422)
            ->assertJsonPath('code', 'VALIDATION_ERROR');
        $this->postJson('/api/v1/notifications/read-all', ['before' => 'yesterday'])->assertStatus(422);

        $this->postJson('/api/v1/notifications/read-all', ['category' => 'advisory'])->assertOk()
            ->assertJsonPath('meta.marked_count', 1)->assertJsonPath('meta.unread_count', 1);
        $this->assertNotNull(DatabaseNotification::query()->whereKey($late)->value('read_at'));
        DatabaseNotification::query()->whereKey($late)->update(['read_at' => null]);

        $before = now()->toISOString();
        $this->postJson('/api/v1/notifications/read-all', ['before' => $before])->assertOk()
            ->assertJsonPath('meta.marked_count', 1)->assertJsonPath('meta.unread_count', 1);
        $this->assertNotNull(DatabaseNotification::query()->whereKey($old)->value('read_at'));
        $this->assertNull(DatabaseNotification::query()->whereKey($late)->value('read_at'));

        $this->postJson('/api/v1/notifications/read-all')->assertOk()
            ->assertJsonPath('meta.marked_count', 1)->assertJsonPath('meta.unread_count', 0);
        $this->assertNull(DatabaseNotification::query()->whereKey($archived)->value('read_at'));
    }

    public function test_read_all_leaves_items_from_the_watermark_second_unread(): void
    {
        $report = $this->report('CG-2026-0004');
        $watermark = now()->startOfSecond()->addMilliseconds(500);
        $sameSecond = $this->insert($this->reviewer, 'new_case_submitted', $report, ['created_at' => $watermark->copy()->startOfSecond()]);
        $earlier = $this->insert($this->reviewer, 'new_case_submitted', $report, ['created_at' => $watermark->copy()->subSecond()]);
        $this->actingAs($this->reviewer, 'web');

        $this->postJson('/api/v1/notifications/read-all', ['before' => $watermark->toISOString()])->assertOk()
            ->assertJsonPath('meta.marked_count', 1);
        $this->assertNotNull(DatabaseNotification::query()->whereKey($earlier)->value('read_at'));
        $this->assertNull(DatabaseNotification::query()->whereKey($sameSecond)->value('read_at'));
    }

    public function test_feed_paginates_with_an_opaque_cursor_and_filters_on_columns(): void
    {
        $alpha = $this->report('CG-2026-0100');
        $beta = $this->report('CG-2026-0200');
        foreach (range(1, 5) as $i) {
            $this->insert($this->reviewer, 'new_case_submitted', $alpha, ['created_at' => now()->subMinutes(30 - $i)]);
        }
        $advisory = $this->insert($this->reviewer, 'advisory_available', $beta, ['read_at' => now()]);
        $gone = $this->insert($this->reviewer, 'weekly_report_reminder', null, ['archived_at' => now()]);
        $this->actingAs($this->reviewer, 'web');

        $seen = [];
        $url = '/api/v1/notifications?per_page=4';
        do {
            $page = $this->getJson($url)->assertOk()->json();
            $seen = [...$seen, ...array_column($page['data'], 'id')];
            $url = $page['links']['next'] ?? null;
        } while ($url !== null);
        $this->assertCount(6, $seen);
        $this->assertCount(6, array_unique($seen));
        $this->assertNotContains($gone, $seen);

        $this->getJson('/api/v1/notifications?per_page=51')->assertStatus(422);
        $this->getJson('/api/v1/notifications?cursor=garbage')->assertStatus(422)->assertJsonPath('code', 'VALIDATION_ERROR');
        $this->getJson('/api/v1/notifications?category=advisory')->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $advisory);
        $this->getJson('/api/v1/notifications?unread=1')->assertJsonCount(5, 'data');
        $this->getJson('/api/v1/notifications?archived=1')->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $gone);
        $this->getJson('/api/v1/notifications?case=CG-2026-0100')->assertJsonCount(5, 'data');
        $this->getJson('/api/v1/notifications?case=CG-2026-02')->assertJsonCount(1, 'data');
        $this->getJson('/api/v1/notifications?case=CG-2099')->assertJsonCount(0, 'data');
        // The bell's legacy limit still works.
        $this->getJson('/api/v1/notifications?limit=2')->assertOk()->assertJsonCount(2, 'data')
            ->assertJsonPath('meta.returned_count', 2);
    }

    public function test_unread_counts_exclude_archived_and_report_a_watermark(): void
    {
        $report = $this->report('CG-2026-0300');
        $this->insert($this->reviewer, 'new_case_submitted', $report);
        $this->insert($this->reviewer, 'new_case_submitted', $report);
        $this->insert($this->reviewer, 'advisory_available', $report);
        $this->insert($this->reviewer, 'details_request_withdrawn', $report, ['archived_at' => now()]);
        $this->insert($this->reviewer, 'weekly_report_reminder', null, ['read_at' => now()]);
        $this->actingAs($this->reviewer, 'web');

        $meta = $this->getJson('/api/v1/notifications')->assertOk()->json('meta');
        $this->assertSame(['total' => 3, 'action_needed' => 2, 'advisory' => 1, 'update' => 0, 'reminder' => 0], $meta['unread_counts']);
        $this->assertSame(3, $meta['unread_count']);
        $this->assertMatchesRegularExpression('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z$/', $meta['generated_at']);
    }

    public function test_migration_backfills_taxonomy_from_the_payload_in_chunks(): void
    {
        $report = $this->report('CG-2026-0400');
        $ids = [];
        foreach (range(1, 12) as $i) {
            $ids[] = $this->insert($this->reviewer, $i % 2 ? 'follow_up_due' : 'mystery_event', $report, [
                'category' => null, 'priority' => null, 'group_key' => null,
            ]);
        }
        $weekly = $this->insert($this->reviewer, 'weekly_report_reminder', null, ['category' => null, 'priority' => null, 'group_key' => null]);
        DB::table('notifications')->where('id', $ids[1])->update(['data' => 'not json']);

        $migration = require database_path('migrations/2026_11_30_000100_add_taxonomy_and_archive_to_notifications.php');
        $migration->backfill();

        $row = DatabaseNotification::query()->whereKey($ids[0])->first();
        $this->assertSame(['action_needed', 'urgent', 'case:'.$report->uuid], [$row->category, $row->priority, $row->group_key]);
        $unknown = DatabaseNotification::query()->whereKey($ids[3])->first();
        $this->assertSame(['update', 'normal'], [$unknown->category, $unknown->priority]);
        $broken = DatabaseNotification::query()->whereKey($ids[1])->first();
        $this->assertSame(['update', 'normal', 'event:unknown'], [$broken->category, $broken->priority, $broken->group_key]);
        $this->assertSame('event:weekly_report_reminder', DatabaseNotification::query()->whereKey($weekly)->value('group_key'));
        $this->assertSame(0, DatabaseNotification::query()->whereNull('category')->count());

        $before = DB::table('notifications')->where('id', $ids[0])->value('updated_at');
        $migration->backfill();
        $this->assertSame($before, DB::table('notifications')->where('id', $ids[0])->value('updated_at'));
    }

    public function test_mobile_archive_moves_the_sync_version_and_leaves_the_window(): void
    {
        $inspector = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create();
        $report = Report::factory()->inDistrict($this->pilotDistrict())->create(['reporter_id' => $inspector->getKey()]);
        $keep = $this->insert($inspector, 'office_review_completed', $report);
        $target = $this->insert($inspector, 'advisory_available', $report);
        Sanctum::actingAs($inspector, ['notification:read']);

        $feed = $this->getJson('/api/v1/mobile/notifications')->assertOk()->json();
        $this->assertCount(2, $feed['data']);

        $this->patchJson("/api/v1/mobile/notifications/{$target}", ['archived' => true])->assertOk()
            ->assertJsonPath('data.archived_at', fn ($value) => $value !== null);

        $after = $this->getJson('/api/v1/mobile/notifications?since='.$feed['sync']['version'])->assertOk()->json();
        $this->assertFalse($after['sync']['unchanged']);
        $this->assertNotSame($feed['sync']['version'], $after['sync']['version']);
        $this->assertSame([$keep], array_column($after['data'], 'id'));
        $this->assertSame(1, $after['sync']['total']);

        $this->patchJson("/api/v1/mobile/notifications/{$target}", ['archived' => false])->assertOk();
        $restored = $this->getJson('/api/v1/mobile/notifications')->assertOk()->json();
        $this->assertSame($feed['sync']['version'], $restored['sync']['version']);

        $this->postJson('/api/v1/mobile/notifications/read-all', ['category' => 'bogus'])->assertStatus(422);
        $this->postJson('/api/v1/mobile/notifications/read-all', ['category' => 'advisory'])->assertOk()
            ->assertJsonPath('meta.marked_count', 1)->assertJsonPath('meta.unread_count', 1);
    }

    public function test_archiving_the_last_cached_item_returns_an_authoritative_empty_full_snapshot(): void
    {
        $inspector = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create();
        $report = Report::factory()->inDistrict($this->pilotDistrict())->create(['reporter_id' => $inspector->getKey()]);
        $only = $this->insert($inspector, 'advisory_available', $report);
        Sanctum::actingAs($inspector, ['notification:read']);

        $cached = $this->getJson('/api/v1/mobile/notifications')->assertOk()->json();
        $this->assertSame([$only], array_column($cached['data'], 'id'));
        $this->assertSame('full_snapshot', $cached['sync']['mode']);

        // Archived through the shared inbox action (the web office writes the same archived_at).
        $this->patchJson("/api/v1/mobile/notifications/{$only}", ['archived' => true])->assertOk();

        $after = $this->getJson('/api/v1/mobile/notifications?since='.$cached['sync']['version'])->assertOk()->json();
        $this->assertSame([], $after['data']);
        $this->assertSame(0, $after['sync']['total']);
        $this->assertFalse($after['sync']['unchanged']);
        $this->assertNotSame($cached['sync']['version'], $after['sync']['version']);
        $this->assertSame('full_snapshot', $after['sync']['mode']);
    }

    public function test_sync_mode_is_unchanged_when_the_version_matches(): void
    {
        $inspector = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create();
        $report = Report::factory()->inDistrict($this->pilotDistrict())->create(['reporter_id' => $inspector->getKey()]);
        $this->insert($inspector, 'advisory_available', $report);
        Sanctum::actingAs($inspector, ['notification:read']);

        $feed = $this->getJson('/api/v1/mobile/notifications')->assertOk()->json();
        $same = $this->getJson('/api/v1/mobile/notifications?since='.$feed['sync']['version'])->assertOk()->json();

        $this->assertSame([], $same['data']);
        $this->assertTrue($same['sync']['unchanged']);
        $this->assertSame('unchanged', $same['sync']['mode']);
    }

    public function test_sync_mode_is_partial_until_the_final_page_then_full_snapshot(): void
    {
        $inspector = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create();
        $report = Report::factory()->inDistrict($this->pilotDistrict())->create(['reporter_id' => $inspector->getKey()]);
        foreach (range(1, 3) as $minute) {
            $this->insert($inspector, 'advisory_available', $report, ['created_at' => now()->subMinutes($minute + 10)]);
        }
        Sanctum::actingAs($inspector, ['notification:read']);

        $first = $this->getJson('/api/v1/mobile/notifications?per_page=2')->assertOk()->json();
        $this->assertCount(2, $first['data']);
        $this->assertNotNull($first['links']['next']);
        $this->assertSame('partial', $first['sync']['mode']);

        $last = $this->getJson($first['links']['next'])->assertOk()->json();
        $this->assertCount(1, $last['data']);
        $this->assertNull($last['links']['next']);
        $this->assertSame('full_snapshot', $last['sync']['mode']);
    }

    public function test_assignment_actions_target_the_assignment(): void
    {
        $actions = NotificationTaxonomy::actions([
            'event_type' => FieldValidationAssignedNotification::EVENT_TYPE,
            'report_uuid' => 'case-1',
            'assignment_uuid' => 'assign-1',
        ]);
        $this->assertSame(['type' => 'assignment', 'uuid' => 'assign-1'], $actions[0]['target']);
    }
}
