<?php

namespace Tests\Feature;

use App\Models\Report;
use App\Models\ReportAerialAnalysis;
use App\Models\SecurityAudit;
use App\Models\User;
use Closure;
use Illuminate\Contracts\Process\ProcessResult;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Process\PendingProcess;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Proposal tests: the flag-off contract, access, validation and persistence of
 * the experimental aerial check. Python is faked; no model runs here.
 */
class ReportAerialAnalysisTest extends TestCase
{
    use RefreshDatabase;

    private const SHA = 'bf086c5ea11ecf83bbbbef6df1b515ba341fde2b0d90d23e87728268fcde2bf4';

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPilotFixtures();
        Storage::fake('local');
    }

    private function enable(): void
    {
        DB::table('feature_switches')->updateOrInsert(['name' => 'aerial_analysis'], ['enabled' => true]);
        config([
            'caneguard.aerial.enabled' => true,
            'caneguard.aerial.model_path' => '/srv/aerial/model.onnx',
            'caneguard.aerial.weights_sha256' => self::SHA,
        ]);
    }

    /** @param array<string, mixed> $override */
    private function fakeSegmenter(array $override = [], ?Closure $whileRunning = null): void
    {
        Process::fake(function (PendingProcess $pending) use ($override, $whileRunning): ProcessResult {
            $whileRunning?->__invoke();
            $mask = $pending->command[array_search('--mask-out', $pending->command, true) + 1];
            file_put_contents($mask, 'png');

            return Process::result(json_encode([...[
                'image_width' => 400,
                'image_height' => 300,
                'mask_width' => 400,
                'mask_height' => 300,
                'normal_canopy_percent' => 82.0,
                'abnormal_canopy_percent' => 18.0,
                'canopy_coverage_percent' => 71.0,
                'model_sha256' => self::SHA,
                'inference_ms' => 480,
            ], ...$override]));
        });
    }

    private function photo(string $name = 'field.jpg'): UploadedFile
    {
        return UploadedFile::fake()->image($name, 400, 300);
    }

    public function test_flag_off_routes_404_and_the_case_has_no_aerial_key(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        $report = Report::factory()->create();
        $this->actingAs($reviewer, 'web');

        $this->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses", ['image' => $this->photo()])->assertNotFound();
        $this->getJson("/api/v1/reports/{$report->uuid}")
            ->assertOk()
            ->assertJsonMissingPath('data.aerial_analyses');
        $this->assertDatabaseCount('report_aerial_analyses', 0);
    }

    public function test_installed_but_not_switched_on_stays_dark(): void
    {
        config(['caneguard.aerial.enabled' => true]);
        $reviewer = User::factory()->reviewer()->create();
        $report = Report::factory()->create();
        $this->actingAs($reviewer, 'web');

        $this->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses", ['image' => $this->photo()])->assertNotFound();
        $this->getJson("/api/v1/reports/{$report->uuid}")->assertOk()->assertJsonMissingPath('data.aerial_analyses');
    }

    public function test_switched_on_without_the_install_flag_stays_dark(): void
    {
        DB::table('feature_switches')->insert(['name' => 'aerial_analysis', 'enabled' => true]);
        $reviewer = User::factory()->reviewer()->create();
        $report = Report::factory()->create();
        $this->actingAs($reviewer, 'web');

        $this->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses", ['image' => $this->photo()])->assertNotFound();
    }

    public function test_admin_switch_reports_install_state_and_transitions(): void
    {
        $this->actingAs(User::factory()->admin()->create(), 'web');

        $this->getJson('/api/v1/admin/aerial-analysis')
            ->assertOk()
            ->assertJsonPath('data.installed', false)
            ->assertJsonPath('data.enabled', false)
            ->assertJsonPath('data.model_version', 'aerial-v3')
            ->assertJsonPath('data.retention_days', 30)
            ->assertJsonPath('data.counts', ['active' => 0, 'removed' => 0])
            ->assertJsonStructure(['data' => ['readiness' => ['model_configured', 'storage_writable', 'timeout_seconds']]]);
        $this->putJson('/api/v1/admin/aerial-analysis', ['enabled' => true])->assertStatus(409);

        config(['caneguard.aerial.enabled' => true]);
        $this->readyServer();
        $this->putJson('/api/v1/admin/aerial-analysis', ['enabled' => true])
            ->assertOk()
            ->assertJsonPath('data.installed', true)
            ->assertJsonPath('data.enabled', true);
        $this->putJson('/api/v1/admin/aerial-analysis', ['enabled' => false])
            ->assertOk()
            ->assertJsonPath('data.enabled', false);
        $this->assertSame(2, SecurityAudit::query()->where('action', SecurityAudit::ACTION_AERIAL_SWITCH)->where('outcome', SecurityAudit::OUTCOME_SUCCESS)->count());
        $this->putJson('/api/v1/admin/aerial-analysis', ['enabled' => 'maybe'])->assertUnprocessable();
    }

    public function test_the_switch_refuses_to_turn_on_while_the_model_or_storage_is_not_ready_and_audits_it(): void
    {
        $admin = User::factory()->admin()->create();
        $this->actingAs($admin, 'web');
        config(['caneguard.aerial.enabled' => true, 'caneguard.aerial.model_path' => '/missing/model.onnx']);

        $this->putJson('/api/v1/admin/aerial-analysis', ['enabled' => true])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'AERIAL_NOT_READY');
        $this->assertFalse((bool) DB::table('feature_switches')->where('name', 'aerial_analysis')->value('enabled'));
        $audit = SecurityAudit::query()->where('action', SecurityAudit::ACTION_AERIAL_SWITCH)->sole();
        $this->assertSame(SecurityAudit::OUTCOME_FAILURE, $audit->outcome);
        $this->assertSame($admin->id, $audit->actor_id);
        $this->assertFalse($audit->metadata['model_configured']);

        // Turning it off never needs the model.
        $this->putJson('/api/v1/admin/aerial-analysis', ['enabled' => false])->assertOk();
    }

    /** A readable model file and a writable private folder, as a finished install has them. */
    private function readyServer(): void
    {
        $model = tempnam(sys_get_temp_dir(), 'aerial-model');
        $this->assertNotFalse($model);
        config(['caneguard.aerial.model_path' => $model]);
        Storage::disk('local')->makeDirectory('aerial');
    }

    public function test_only_admins_reach_the_aerial_switch(): void
    {
        config(['caneguard.aerial.enabled' => true]);
        $this->actingAs(User::factory()->reviewer()->create(), 'web');

        $this->getJson('/api/v1/admin/aerial-analysis')->assertForbidden();
        $this->putJson('/api/v1/admin/aerial-analysis', ['enabled' => true])->assertForbidden();
        $this->assertSame(0, DB::table('feature_switches')->count());
    }

    public function test_flag_on_case_response_lists_active_analyses_only(): void
    {
        $this->enable();
        $this->fakeSegmenter();
        $reviewer = User::factory()->reviewer()->create();
        $report = Report::factory()->create();
        $this->actingAs($reviewer, 'web');

        $this->getJson("/api/v1/reports/{$report->uuid}")->assertOk()->assertJsonPath('data.aerial_analyses', []);

        $uuid = $this->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses", ['image' => $this->photo()])
            ->assertCreated()
            ->assertJsonPath('data.normal_canopy_percent', 82)
            ->assertJsonPath('data.abnormal_canopy_percent', 18)
            ->assertJsonPath('data.canopy_coverage_percent', 71)
            ->assertJsonPath('data.model_version', 'aerial-v3')
            ->assertJsonPath('data.uploaded_by.uuid', $reviewer->uuid)
            ->json('data.uuid');

        $this->getJson("/api/v1/reports/{$report->uuid}")
            ->assertOk()
            ->assertJsonCount(1, 'data.aerial_analyses')
            ->assertJsonPath('data.aerial_analyses.0.uuid', $uuid);
    }

    public function test_success_stores_row_and_both_files_and_streams_them(): void
    {
        $this->enable();
        $this->fakeSegmenter();
        $reviewer = User::factory()->reviewer()->create();
        $report = Report::factory()->create(['affected_portion_percent' => 33, 'affected_area_hectares' => 2.5]);
        $this->actingAs($reviewer, 'web');

        $uuid = $this->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses", ['image' => $this->photo()])
            ->assertCreated()->json('data.uuid');

        $row = ReportAerialAnalysis::query()->where('uuid', $uuid)->firstOrFail();
        Storage::disk('local')->assertExists($row->image_path);
        Storage::disk('local')->assertExists($row->mask_path);
        $this->assertSame(self::SHA, $row->weights_sha256);
        $image = $this->get("/api/v1/reports/{$report->uuid}/aerial-analyses/{$uuid}/image")->assertOk();
        $this->assertSame(['no-cache', 'private'], $this->cacheDirectives($image));
        $mask = $this->get("/api/v1/reports/{$report->uuid}/aerial-analyses/{$uuid}/mask")
            ->assertOk()->assertHeader('Content-Type', 'image/png');
        $this->assertSame(['no-cache', 'private'], $this->cacheDirectives($mask));

        $report->refresh();
        $this->assertSame(33.0, (float) $report->affected_portion_percent);
        $this->assertSame(2.5, (float) $report->affected_area_hectares);
    }

    /** @return list<string> */
    private function cacheDirectives(TestResponse $response): array
    {
        $directives = array_map('trim', explode(',', (string) $response->headers->get('Cache-Control')));
        sort($directives);

        return $directives;
    }

    public function test_shares_are_hidden_below_the_coverage_floor(): void
    {
        $this->enable();
        $this->fakeSegmenter(['canopy_coverage_percent' => 4.0]);
        $reviewer = User::factory()->reviewer()->create();
        $report = Report::factory()->create();

        $this->actingAs($reviewer, 'web')
            ->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses", ['image' => $this->photo()])
            ->assertCreated()
            ->assertJsonPath('data.enough_canopy', false)
            ->assertJsonPath('data.normal_canopy_percent', null)
            ->assertJsonPath('data.abnormal_canopy_percent', null)
            ->assertJsonPath('data.canopy_coverage_percent', 4);
    }

    public function test_floor_boundary_and_case_history_preserve_denominators_and_payload_shape(): void
    {
        $this->enable();
        $reviewer = User::factory()->reviewer()->create();
        $report = Report::factory()->create();
        $this->actingAs($reviewer, 'web');

        // Below floor (even at 9.9%, which rounds to 10%): shares stay null and history explains insufficient canopy.
        $this->fakeSegmenter(['canopy_coverage_percent' => 9.9]);
        $below = $this->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses", ['image' => $this->photo()])
            ->assertCreated()
            ->assertJsonPath('data.enough_canopy', false)
            ->assertJsonPath('data.normal_canopy_percent', null)
            ->assertJsonPath('data.abnormal_canopy_percent', null)
            ->assertJsonPath('data.canopy_coverage_percent', 9.9)
            ->assertJsonMissingPath('data.capture_height')
            ->assertJsonMissingPath('data.viewing_angle')
            ->assertJsonMissingPath('data.altitude')
            ->assertJsonMissingPath('data.severity');
        $belowUuid = $below->json('data.uuid');

        // Exactly at the configured 10% floor: shares are returned without altering response shape.
        $this->fakeSegmenter(['canopy_coverage_percent' => 10.0, 'normal_canopy_percent' => 82.0, 'abnormal_canopy_percent' => 18.0]);
        $atFloorUuid = $this->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses", ['image' => $this->photo()])
            ->assertCreated()
            ->assertJsonPath('data.enough_canopy', true)
            ->assertJsonPath('data.normal_canopy_percent', 82)
            ->assertJsonPath('data.abnormal_canopy_percent', 18)
            ->assertJsonPath('data.canopy_coverage_percent', 10)
            ->json('data.uuid');

        $entries = $this->getJson("/api/v1/reports/{$report->uuid}")
            ->assertOk()
            ->json('data.case_history.entries');
        $byId = collect($entries)->keyBy('id');

        $belowFields = collect($byId->get("aerial-upload-{$belowUuid}")['fields'])->pluck('value', 'label');
        $this->assertSame(
            'Not enough detected canopy to split shares (10% estimated canopy of whole photo)',
            $belowFields->get('AI result'),
        );

        $atFloorFields = collect($byId->get("aerial-upload-{$atFloorUuid}")['fields'])->pluck('value', 'label');
        $this->assertSame(
            '18% abnormal-looking within detected canopy (10% estimated canopy of whole photo)',
            $atFloorFields->get('AI result'),
        );
    }

    public function test_field_reporter_and_mobile_token_are_refused(): void
    {
        $this->enable();
        $this->fakeSegmenter();
        $report = Report::factory()->create();
        $url = "/api/v1/reports/{$report->uuid}/aerial-analyses";

        $this->actingAs(User::factory()->fieldReporter()->create(), 'web')
            ->postJson($url, ['image' => $this->photo()])->assertForbidden();

        Sanctum::actingAs(User::factory()->fieldReporter()->create(), ['*']);
        $this->postJson($url, ['image' => $this->photo()])->assertForbidden();
        $this->assertDatabaseCount('report_aerial_analyses', 0);
    }

    public function test_bad_files_are_rejected_with_422(): void
    {
        $this->enable();
        $this->fakeSegmenter();
        $reviewer = User::factory()->reviewer()->create();
        $report = Report::factory()->create();
        $url = "/api/v1/reports/{$report->uuid}/aerial-analyses";
        $this->actingAs($reviewer, 'web');

        $this->postJson($url, [])->assertUnprocessable();
        $this->postJson($url, ['image' => UploadedFile::fake()->create('notes.pdf', 10, 'application/pdf')])->assertUnprocessable();
        $this->postJson($url, ['image' => UploadedFile::fake()->image('big.jpg', 400, 300)->size(20481)])->assertUnprocessable();
        $this->postJson($url, ['image' => UploadedFile::fake()->image('wide.jpg', 10001, 10)])->assertUnprocessable();
        Process::assertNothingRan();
    }

    public function test_switch_turned_off_during_inference_refuses_the_upload_and_stores_nothing(): void
    {
        $this->enable();
        $this->fakeSegmenter(whileRunning: fn () => DB::table('feature_switches')
            ->where('name', 'aerial_analysis')->update(['enabled' => false]));
        $reviewer = User::factory()->reviewer()->create();
        $report = Report::factory()->create();

        $this->actingAs($reviewer, 'web')
            ->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses", ['image' => $this->photo()])
            ->assertNotFound();

        $this->assertDatabaseCount('report_aerial_analyses', 0);
        $this->assertSame([], Storage::disk('local')->allFiles('aerial'));
    }

    public function test_runner_failure_returns_503_and_leaves_nothing(): void
    {
        $this->enable();
        Process::fake(fn () => Process::result('', 'boom', 1));
        $reviewer = User::factory()->reviewer()->create();
        $report = Report::factory()->create();

        $this->actingAs($reviewer, 'web')
            ->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses", ['image' => $this->photo()])
            ->assertStatus(503);

        $this->assertDatabaseCount('report_aerial_analyses', 0);
        $this->assertSame([], Storage::disk('local')->allFiles('aerial'));
    }

    public function test_malformed_or_unpinned_output_returns_503_and_deletes_files(): void
    {
        $this->enable();
        $reviewer = User::factory()->reviewer()->create();
        $report = Report::factory()->create();
        $url = "/api/v1/reports/{$report->uuid}/aerial-analyses";
        $this->actingAs($reviewer, 'web');

        foreach ([
            ['normal_canopy_percent' => 150.0],
            ['abnormal_canopy_percent' => 30.0],
            ['model_sha256' => str_repeat('a', 64)],
        ] as $bad) {
            $this->fakeSegmenter($bad);
            $this->postJson($url, ['image' => $this->photo()])->assertStatus(503);
        }
        Process::fake(fn () => Process::result('not json'));
        $this->postJson($url, ['image' => $this->photo()])->assertStatus(503);

        $this->assertDatabaseCount('report_aerial_analyses', 0);
        $this->assertSame([], Storage::disk('local')->allFiles('aerial'));
    }

    public function test_a_second_check_while_one_runs_gets_429(): void
    {
        $this->enable();
        $this->fakeSegmenter();
        $reviewer = User::factory()->reviewer()->create();
        $report = Report::factory()->create();
        $held = Cache::lock('aerial-analysis', 60);
        $this->assertTrue($held->get());

        $this->actingAs($reviewer, 'web')
            ->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses", ['image' => $this->photo()])
            ->assertStatus(429)
            ->assertJsonPath('code', 'AERIAL_BUSY')
            ->assertHeader('Retry-After', '10');
        Process::assertNothingRan();
        $held->release();
    }

    public function test_claimed_case_refuses_aerial_mutations_from_another_reviewer_but_allows_reads(): void
    {
        $this->enable();
        $this->fakeSegmenter();
        $holder = User::factory()->reviewer()->create();
        $other = User::factory()->reviewer()->create();
        $report = Report::factory()->create([
            'review_claimed_by_id' => $holder->id,
            'review_claimed_at' => now(),
            'review_claim_expires_at' => now()->addMinutes(15),
        ]);

        // Claim holder can upload normally.
        $uuid = $this->actingAs($holder, 'web')
            ->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses", ['image' => $this->photo()])
            ->assertCreated()
            ->json('data.uuid');

        // Another reviewer can inspect the photo/mask, but cannot upload, remove or restore.
        Auth::forgetGuards();
        $this->flushSession();
        $this->actingAs($other, 'web');
        $this->get("/api/v1/reports/{$report->uuid}/aerial-analyses/{$uuid}/image")->assertOk();
        $this->get("/api/v1/reports/{$report->uuid}/aerial-analyses/{$uuid}/mask")->assertOk();
        $this->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses", ['image' => $this->photo()])->assertStatus(423);
        $this->deleteJson("/api/v1/reports/{$report->uuid}/aerial-analyses/{$uuid}")->assertStatus(423);

        // Holder removes the check; other reviewer still cannot restore it while claimed.
        Auth::forgetGuards();
        $this->flushSession();
        $removalId = $this->actingAs($holder, 'web')
            ->deleteJson("/api/v1/reports/{$report->uuid}/aerial-analyses/{$uuid}")
            ->assertOk()
            ->json('data.removal_id');
        Auth::forgetGuards();
        $this->flushSession();
        $this->actingAs($other, 'web')
            ->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses/{$uuid}/restore", ['removal_id' => $removalId])
            ->assertStatus(423);
    }

    public function test_aerial_upload_and_removal_appear_in_case_history_only_when_enabled(): void
    {
        $this->enable();
        $this->fakeSegmenter();
        $reviewer = User::factory()->reviewer()->create();
        $report = Report::factory()->create();
        $this->actingAs($reviewer, 'web');

        $uuid = $this->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses", ['image' => $this->photo()])
            ->assertCreated()
            ->json('data.uuid');
        $this->deleteJson("/api/v1/reports/{$report->uuid}/aerial-analyses/{$uuid}")->assertOk();

        $entries = $this->getJson("/api/v1/reports/{$report->uuid}")
            ->assertOk()
            ->json('data.case_history.entries');
        $aerialEntries = array_values(array_filter($entries, fn (array $e): bool => $e['type'] === 'aerial'));
        $this->assertCount(2, $aerialEntries);
        $this->assertSame(["aerial-remove-{$uuid}", "aerial-upload-{$uuid}"], array_column($aerialEntries, 'id'));
        $uploadFields = collect($aerialEntries[1]['fields'])->pluck('value', 'label');
        $this->assertSame(
            '18% abnormal-looking within detected canopy (71% estimated canopy of whole photo)',
            $uploadFields->get('AI result'),
        );

        DB::table('feature_switches')->where('name', 'aerial_analysis')->update(['enabled' => false]);
        $entriesWhenOff = $this->getJson("/api/v1/reports/{$report->uuid}")
            ->assertOk()
            ->json('data.case_history.entries');
        $this->assertCount(0, array_filter($entriesWhenOff, fn (array $e): bool => $e['type'] === 'aerial'));
    }

    public function test_remove_hides_the_row_but_keeps_the_files(): void
    {
        $this->enable();
        $this->fakeSegmenter();
        $reviewer = User::factory()->reviewer()->create();
        $report = Report::factory()->create();
        $this->actingAs($reviewer, 'web');
        $uuid = $this->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses", ['image' => $this->photo()])
            ->json('data.uuid');
        $row = ReportAerialAnalysis::query()->where('uuid', $uuid)->firstOrFail();

        $removal = $this->deleteJson("/api/v1/reports/{$report->uuid}/aerial-analyses/{$uuid}")
            ->assertOk()
            ->assertJsonStructure(['data' => ['removal_id']])
            ->json('data.removal_id');

        $this->getJson("/api/v1/reports/{$report->uuid}")->assertJsonCount(0, 'data.aerial_analyses');
        $this->get("/api/v1/reports/{$report->uuid}/aerial-analyses/{$uuid}/image")->assertNotFound();
        Storage::disk('local')->assertExists($row->image_path);
        Storage::disk('local')->assertExists($row->mask_path);
        $this->assertSame($removal, ReportAerialAnalysis::query()->where('uuid', $uuid)->value('removal_id'));
        $this->assertNotNull($row->fresh()->removed_at);
        $this->assertSame($reviewer->id, $row->fresh()->removed_by);
    }

    public function test_a_second_removal_keeps_the_existing_removal_identity(): void
    {
        $this->enable();
        $this->fakeSegmenter();
        $reviewer = User::factory()->reviewer()->create();
        $report = Report::factory()->create();
        $this->actingAs($reviewer, 'web');
        $uuid = $this->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses", ['image' => $this->photo()])
            ->json('data.uuid');
        $delete = "/api/v1/reports/{$report->uuid}/aerial-analyses/{$uuid}";
        $firstRemoval = $this->deleteJson($delete)->json('data.removal_id');

        $this->deleteJson($delete)->assertNotFound();

        $row = ReportAerialAnalysis::query()->where('uuid', $uuid)->firstOrFail();
        $this->assertSame($firstRemoval, $row->removal_id);
        $this->assertNotNull($row->removed_at);
    }

    public function test_restore_undoes_a_removal_and_is_idempotent(): void
    {
        $this->enable();
        $this->fakeSegmenter();
        $reviewer = User::factory()->reviewer()->create();
        $report = Report::factory()->create();
        $this->actingAs($reviewer, 'web');
        $uuid = $this->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses", ['image' => $this->photo()])
            ->json('data.uuid');
        $removalId = $this->deleteJson("/api/v1/reports/{$report->uuid}/aerial-analyses/{$uuid}")
            ->json('data.removal_id');
        $restore = "/api/v1/reports/{$report->uuid}/aerial-analyses/{$uuid}/restore";

        $this->postJson($restore, ['removal_id' => $removalId])->assertOk()->assertJsonPath('data.uuid', $uuid);
        $this->postJson($restore, ['removal_id' => $removalId])->assertOk()->assertJsonPath('data.uuid', $uuid);

        $row = ReportAerialAnalysis::query()->where('uuid', $uuid)->firstOrFail();
        $this->assertNull($row->removed_at);
        $this->assertNull($row->removed_by);
        $this->assertSame($removalId, $row->removal_id);
        $this->getJson("/api/v1/reports/{$report->uuid}")
            ->assertJsonCount(1, 'data.aerial_analyses')
            ->assertJsonPath('data.aerial_analyses.0.uuid', $uuid);
        $this->get("/api/v1/reports/{$report->uuid}/aerial-analyses/{$uuid}/image")->assertOk();
    }

    public function test_restore_refuses_a_stale_or_missing_removal_identity(): void
    {
        $this->enable();
        $this->fakeSegmenter();
        $reviewer = User::factory()->reviewer()->create();
        $report = Report::factory()->create();
        $this->actingAs($reviewer, 'web');
        $uuid = $this->postJson("/api/v1/reports/{$report->uuid}/aerial-analyses", ['image' => $this->photo()])
            ->json('data.uuid');
        $delete = "/api/v1/reports/{$report->uuid}/aerial-analyses/{$uuid}";
        $restore = "{$delete}/restore";
        $firstRemoval = $this->deleteJson($delete)->json('data.removal_id');
        $staleRemoval = (string) Str::uuid();

        $this->postJson($restore)->assertStatus(422);
        $this->postJson($restore, ['removal_id' => 'not-a-uuid'])->assertStatus(422);
        $this->postJson($restore, ['removal_id' => $staleRemoval])->assertStatus(409);
        $this->assertNotNull(ReportAerialAnalysis::query()->where('uuid', $uuid)->value('removed_at'));

        $this->postJson($restore, ['removal_id' => $firstRemoval])->assertOk();
        $secondRemoval = $this->deleteJson($delete)->json('data.removal_id');
        $this->assertNotSame($firstRemoval, $secondRemoval);

        $this->postJson($restore, ['removal_id' => $firstRemoval])->assertStatus(409);

        $row = ReportAerialAnalysis::query()->where('uuid', $uuid)->firstOrFail();
        $this->assertNotNull($row->removed_at);
        $this->assertSame($secondRemoval, $row->removal_id);
    }

    public function test_restore_is_refused_across_reports_roles_and_flag_off(): void
    {
        $this->enable();
        $this->fakeSegmenter();
        $reviewer = User::factory()->reviewer()->create();
        [$one, $two] = [Report::factory()->create(), Report::factory()->create()];
        $this->actingAs($reviewer, 'web');
        $uuid = $this->postJson("/api/v1/reports/{$one->uuid}/aerial-analyses", ['image' => $this->photo()])
            ->json('data.uuid');
        $removalId = $this->deleteJson("/api/v1/reports/{$one->uuid}/aerial-analyses/{$uuid}")
            ->json('data.removal_id');
        $restore = "/api/v1/reports/{$one->uuid}/aerial-analyses/{$uuid}/restore";

        $this->postJson("/api/v1/reports/{$two->uuid}/aerial-analyses/{$uuid}/restore", ['removal_id' => $removalId])
            ->assertNotFound();
        $this->postJson("/api/v1/reports/{$one->uuid}/aerial-analyses/unknown/restore", ['removal_id' => $removalId])
            ->assertNotFound();

        config(['caneguard.aerial.enabled' => false]);
        $this->postJson($restore, ['removal_id' => $removalId])->assertNotFound();
        $this->enable();

        Auth::forgetGuards();
        $this->flushSession();
        $this->actingAs(User::factory()->fieldReporter()->create(), 'web')
            ->postJson($restore, ['removal_id' => $removalId])->assertForbidden();
        Auth::forgetGuards();
        $this->flushSession();
        Sanctum::actingAs(User::factory()->fieldReporter()->create(), ['*']);
        $this->postJson($restore, ['removal_id' => $removalId])->assertForbidden();

        $this->assertNotNull(ReportAerialAnalysis::query()->where('uuid', $uuid)->value('removed_at'));
    }

    public function test_an_analysis_cannot_be_read_through_another_report(): void
    {
        $this->enable();
        $this->fakeSegmenter();
        $reviewer = User::factory()->reviewer()->create();
        [$one, $two] = [Report::factory()->create(), Report::factory()->create()];
        $this->actingAs($reviewer, 'web');
        $uuid = $this->postJson("/api/v1/reports/{$one->uuid}/aerial-analyses", ['image' => $this->photo()])
            ->json('data.uuid');

        $this->get("/api/v1/reports/{$two->uuid}/aerial-analyses/{$uuid}/image")->assertNotFound();
    }
}
