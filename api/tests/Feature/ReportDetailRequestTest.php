<?php

namespace Tests\Feature;

use App\Actions\Auth\IssueMobileToken;
use App\Contracts\MobileReportDetailRequestContract;
use App\Models\DistrictMembership;
use App\Models\Report;
use App\Models\ReportAudit;
use App\Models\ReportDetailRequest;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Notifications\DatabaseNotification;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ReportDetailRequestTest extends TestCase
{
    use RefreshDatabase;

    private User $reviewer;

    private User $reporter;

    private Report $report;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPilotFixtures();
        $this->reviewer = User::factory()->inDistrict($this->pilotDistrict())->reviewer()->create();
        $this->reporter = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create();
        $this->report = Report::factory()->inDistrict($this->pilotDistrict())->create([
            'reporter_id' => $this->reporter->getKey(),
            'sugarcane_variety' => null,
            'crop_age' => null,
            'cane_class' => null,
        ]);
    }

    private function ask(array $body = [], ?User $as = null, ?Report $report = null)
    {
        Sanctum::actingAs($as ?? $this->reviewer);
        $report ??= $this->report;

        return $this->postJson("/api/v1/reports/{$report->uuid}/detail-requests", [
            'fields' => ['crop_age', 'sugarcane_variety'],
            'message' => 'Age decides if this is early smut.',
            'expected_version' => (int) $report->fresh()->lock_version,
            ...$body,
        ]);
    }

    private function openRequest(): ReportDetailRequest
    {
        $uuid = $this->ask()->assertCreated()->json('data.uuid');

        return ReportDetailRequest::query()->where('uuid', $uuid)->firstOrFail();
    }

    private function answer(ReportDetailRequest $request, array $answers, ?string $clientUuid = null, ?User $as = null, ?Report $report = null)
    {
        Auth::forgetGuards();
        Sanctum::actingAs($as ?? $this->reporter, ['report:submit']);

        return $this->postJson(
            '/api/v1/mobile/reports/'.($report ?? $this->report)->uuid."/detail-requests/{$request->uuid}/response",
            ['client_uuid' => $clientUuid ?? (string) Str::uuid(), 'answers' => $answers],
        );
    }

    public function test_office_creates_a_request_without_bumping_the_review_version(): void
    {
        $this->report->forceFill(['updated_at' => now()->subDay()])->saveQuietly();
        $before = $this->report->fresh();

        $this->ask()
            ->assertCreated()
            ->assertJsonPath('data.status', 'open')
            ->assertJsonPath('data.fields', ['crop_age', 'sugarcane_variety'])
            ->assertJsonPath('data.message', 'Age decides if this is early smut.')
            ->assertJsonPath('data.requested_by.uuid', $this->reviewer->uuid);

        $after = $this->report->fresh();
        $this->assertSame($before->lock_version, $after->lock_version);
        $this->assertTrue($after->updated_at->gt($before->updated_at));

        $notification = DatabaseNotification::query()->where('data->event_type', 'details_requested')->sole();
        $this->assertSame($this->reporter->getKey(), (int) $notification->notifiable_id);
        $this->assertSame("Office needs details for {$this->report->reference_code}", $notification->data['title']);
        $this->assertStringContainsString('crop age, sugarcane variety', $notification->data['message']);
    }

    public function test_only_one_open_request_per_report(): void
    {
        $first = $this->openRequest();

        $this->ask(['fields' => ['cane_class']])
            ->assertStatus(409)
            ->assertJsonPath('code', 'OPEN_REQUEST_EXISTS')
            ->assertJsonPath('detail_request_uuid', $first->uuid);
        $this->assertSame(1, ReportDetailRequest::query()->where('status', 'open')->count());
    }

    public function test_create_rejects_unrequestable_fields_and_provided_values(): void
    {
        $this->ask(['fields' => ['barangay']])->assertStatus(422)->assertJsonPath('code', 'VALIDATION_ERROR');
        $this->ask(['fields' => []])->assertStatus(422);

        $this->report->forceFill(['cane_class' => 'Class A'])->saveQuietly();
        $this->ask(['fields' => ['cane_class', 'crop_age']])
            ->assertStatus(422)
            ->assertJsonPath('code', 'FIELD_ALREADY_PROVIDED')
            ->assertJsonPath('fields', ['cane_class']);
    }

    public function test_create_refuses_closed_cases_and_missing_reporters(): void
    {
        $closed = Report::factory()->inDistrict($this->pilotDistrict())->create([
            'reporter_id' => $this->reporter->getKey(),
            'case_state' => Report::CASE_STATE_CLOSED,
            'sugarcane_variety' => null,
        ]);
        $this->ask(report: $closed)->assertStatus(422)->assertJsonPath('code', 'CASE_CLOSED');

        $officeBorn = Report::factory()->inDistrict($this->pilotDistrict())->create([
            'reporter_id' => $this->reviewer->getKey(),
            'sugarcane_variety' => null,
            'crop_age' => null,
        ]);
        $this->ask(report: $officeBorn)->assertStatus(422)->assertJsonPath('code', 'NO_REPORTER');
    }

    public function test_create_honours_the_review_claim_and_version(): void
    {
        $other = User::factory()->inDistrict($this->pilotDistrict())->reviewer()->create();
        $this->report->forceFill([
            'review_claimed_by_id' => $other->getKey(),
            'review_claimed_at' => now(),
            'review_claim_expires_at' => now()->addMinutes(10),
        ])->saveQuietly();
        $this->ask()->assertStatus(423);

        $this->report->forceFill(['review_claimed_by_id' => null, 'review_claim_expires_at' => null])->saveQuietly();
        $this->ask(['expected_version' => 99])->assertStatus(409);
        $this->assertSame(0, ReportDetailRequest::query()->count());
    }

    public function test_only_office_users_can_ask(): void
    {
        $this->ask(as: $this->reporter)->assertForbidden();
        $farmer = User::factory()->farmer()->create();
        $this->ask(as: $farmer)->assertForbidden();
    }

    public function test_withdraw_is_idempotent_and_refuses_answered_requests(): void
    {
        $request = $this->openRequest();
        $this->report->forceFill(['updated_at' => now()->subDay()])->saveQuietly();

        Sanctum::actingAs($this->reviewer);
        $url = "/api/v1/reports/{$this->report->uuid}/detail-requests/{$request->uuid}/withdraw";
        $this->postJson($url)->assertOk()->assertJsonPath('data.status', 'withdrawn');
        $this->assertTrue($this->report->fresh()->updated_at->isToday());
        $this->postJson($url)->assertOk()->assertJsonPath('data.status', 'withdrawn');
        $this->assertSame(1, DatabaseNotification::query()->where('data->event_type', 'details_request_withdrawn')->count());

        $answered = $this->openRequest();
        $this->answer($answered, [
            'crop_age' => ['value' => '7 months'],
            'sugarcane_variety' => ['unknown' => true],
        ])->assertOk();
        Sanctum::actingAs($this->reviewer);
        $this->postJson("/api/v1/reports/{$this->report->uuid}/detail-requests/{$answered->uuid}/withdraw")
            ->assertStatus(409)
            ->assertJsonPath('code', 'ALREADY_ANSWERED');
        $this->postJson("/api/v1/reports/{$this->report->uuid}/detail-requests/".Str::uuid().'/withdraw')->assertNotFound();
    }

    public function test_phone_answer_writes_values_audits_and_bumps_the_version(): void
    {
        $request = $this->openRequest();
        $clientUuid = (string) Str::uuid();

        $this->answer($request, [
            'crop_age' => ['value' => ' 7 months '],
            'sugarcane_variety' => ['unknown' => true],
        ], $clientUuid)
            ->assertOk()
            ->assertJsonPath('data.detail_request.status', 'answered')
            ->assertJsonPath('data.detail_request.answers.crop_age.value', '7 months')
            ->assertJsonPath('data.ignored_fields', [])
            ->assertJsonPath('data.case.version', 1);

        $report = $this->report->fresh();
        $this->assertSame('7 months', $report->crop_age);
        $this->assertNull($report->sugarcane_variety);
        $this->assertSame(1, $report->lock_version);

        $audit = ReportAudit::query()->where('report_id', $report->getKey())->sole();
        $this->assertSame('crop_age', $audit->field);
        $this->assertSame('7 months', $audit->corrected_value);
        $this->assertSame('Supplied by reporter on office request', $audit->reason);
        $this->assertSame($this->reporter->getKey(), (int) $audit->actor_id);

        $request->refresh();
        $this->assertSame('answered', $request->status);
        $this->assertSame($clientUuid, $request->response_client_uuid);
        $this->assertSame($this->reporter->getKey(), (int) $request->answered_by_id);

        $received = DatabaseNotification::query()->where('data->event_type', 'details_received')->sole();
        $this->assertSame($this->reviewer->getKey(), (int) $received->notifiable_id);
    }

    public function test_retrying_the_same_client_uuid_returns_the_stored_result(): void
    {
        $request = $this->openRequest();
        $clientUuid = (string) Str::uuid();
        $answers = ['crop_age' => ['value' => '7 months'], 'sugarcane_variety' => ['value' => 'Phil 2000']];

        $first = $this->answer($request, $answers, $clientUuid)->assertOk()->json();
        $this->answer($request, $answers, $clientUuid)
            ->assertOk()
            ->assertJsonPath('replayed', true)
            ->assertJsonPath('data', $first['data']);

        $this->assertSame(1, $this->report->fresh()->lock_version);
        $this->assertSame(2, ReportAudit::query()->count());
        $this->assertSame(1, DatabaseNotification::query()->where('data->event_type', 'details_received')->count());

        // Even after the capability is gone, the stored result still answers.
        $this->reporter->forceFill(['is_active' => true, 'role' => User::ROLE_FARMER])->save();
        $this->answer($request, $answers, $clientUuid)->assertOk()->assertJsonPath('replayed', true);
    }

    public function test_a_second_answer_with_a_new_client_uuid_is_refused(): void
    {
        $request = $this->openRequest();
        $answers = ['crop_age' => ['value' => '7 months'], 'sugarcane_variety' => ['unknown' => true]];
        $this->answer($request, $answers)->assertOk();

        $this->answer($request, $answers)
            ->assertStatus(409)
            ->assertJsonPath('code', 'REQUEST_CLOSED')
            ->assertJsonPath('status', 'answered');
    }

    public function test_office_corrections_after_the_request_are_not_overwritten(): void
    {
        $request = $this->openRequest();
        ReportAudit::query()->create([
            'report_id' => $this->report->getKey(),
            'actor_id' => $this->reviewer->getKey(),
            'field' => 'crop_age',
            'original_value' => null,
            'corrected_value' => '9 months',
            'reason' => 'Phoned the farmer.',
            'created_at' => now()->utc()->addSecond(),
        ]);
        $this->report->forceFill(['crop_age' => '9 months'])->saveQuietly();

        $this->answer($request, [
            'crop_age' => ['value' => '7 months'],
            'sugarcane_variety' => ['value' => 'Phil 2000'],
        ])
            ->assertOk()
            ->assertJsonPath('data.ignored_fields', ['crop_age']);

        $report = $this->report->fresh();
        $this->assertSame('9 months', $report->crop_age);
        $this->assertSame('Phil 2000', $report->sugarcane_variety);
        $this->assertSame(1, ReportAudit::query()->where('reason', 'Supplied by reporter on office request')->count());
    }

    public function test_answers_must_cover_exactly_the_requested_fields(): void
    {
        $request = $this->openRequest();

        $this->answer($request, ['crop_age' => ['value' => '7 months']])
            ->assertStatus(422)->assertJsonValidationErrors('answers.sugarcane_variety');
        $this->answer($request, [
            'crop_age' => ['value' => '7 months'],
            'sugarcane_variety' => ['unknown' => true],
            'cane_class' => ['unknown' => true],
        ])->assertStatus(422)->assertJsonValidationErrors('answers.cane_class');
        $this->answer($request, [
            'crop_age' => ['value' => str_repeat('x', 101)],
            'sugarcane_variety' => ['unknown' => true],
        ])->assertStatus(422)->assertJsonValidationErrors('answers.crop_age.value');
        $this->answer($request, [
            'crop_age' => ['unknown' => false],
            'sugarcane_variety' => ['unknown' => true],
        ])->assertStatus(422);
        $this->assertSame('open', $request->fresh()->status);
    }

    public function test_answers_to_withdrawn_or_closed_requests_get_request_closed(): void
    {
        $request = $this->openRequest();
        Sanctum::actingAs($this->reviewer);
        $this->postJson("/api/v1/reports/{$this->report->uuid}/detail-requests/{$request->uuid}/withdraw")->assertOk();

        $answers = ['crop_age' => ['unknown' => true], 'sugarcane_variety' => ['unknown' => true]];
        $this->answer($request, $answers)
            ->assertStatus(409)
            ->assertJsonPath('code', 'REQUEST_CLOSED')
            ->assertJsonPath('status', 'withdrawn');
        $this->assertNull($this->report->fresh()->crop_age);
    }

    public function test_closing_the_case_closes_the_open_request_in_the_same_review(): void
    {
        $request = $this->openRequest();
        Sanctum::actingAs($this->reviewer);
        $this->patchJson("/api/v1/reports/{$this->report->uuid}/review", [
            'case_state' => Report::CASE_STATE_CLOSED,
            'expected_version' => 0,
        ])->assertOk();

        $request->refresh();
        $this->assertSame('closed_with_case', $request->status);
        $this->assertNotNull($request->closed_at);

        $answers = ['crop_age' => ['unknown' => true], 'sugarcane_variety' => ['unknown' => true]];
        $this->answer($request, $answers)
            ->assertStatus(409)
            ->assertJsonPath('code', 'REQUEST_CLOSED')
            ->assertJsonPath('status', 'closed_with_case');
    }

    public function test_a_review_that_keeps_the_case_open_leaves_the_request_open(): void
    {
        $request = $this->openRequest();
        Sanctum::actingAs($this->reviewer);
        $this->patchJson("/api/v1/reports/{$this->report->uuid}/review", [
            'notes' => 'Looking into it.',
            'expected_version' => 0,
        ])->assertOk();

        $this->assertSame('open', $request->fresh()->status);
    }

    private function linkDuplicate(Report $duplicate, Report $canonical, int $version): TestResponse
    {
        Auth::forgetGuards();
        Sanctum::actingAs($this->reviewer);

        return $this->postJson("/api/v1/reports/{$duplicate->uuid}/duplicate-link", [
            'canonical_report_uuid' => $canonical->uuid,
            'close_duplicate' => true,
            'expected_version' => $version,
        ]);
    }

    private function assertLateAnswerRefused(ReportDetailRequest $request): void
    {
        $answers = ['crop_age' => ['unknown' => true], 'sugarcane_variety' => ['unknown' => true]];
        $this->answer($request, $answers)
            ->assertStatus(409)
            ->assertJsonPath('code', 'REQUEST_CLOSED')
            ->assertJsonPath('status', 'closed_with_case');
    }

    public function test_closing_an_already_linked_duplicate_closes_its_open_request(): void
    {
        $request = $this->openRequest();
        $canonical = Report::factory()->inDistrict($this->pilotDistrict())->create();
        Sanctum::actingAs($this->reviewer);
        $this->postJson("/api/v1/reports/{$this->report->uuid}/duplicate-link", [
            'canonical_report_uuid' => $canonical->uuid,
            'expected_version' => 0,
        ])->assertOk();
        $this->assertSame('open', $request->fresh()->status);

        $this->linkDuplicate($this->report, $canonical, 1)->assertOk();

        $request->refresh();
        $this->assertSame('closed_with_case', $request->status);
        $this->assertNotNull($request->closed_at);
        $this->assertLateAnswerRefused($request);
    }

    public function test_linking_and_closing_a_duplicate_in_one_save_closes_its_open_request(): void
    {
        $request = $this->openRequest();
        $canonical = Report::factory()->inDistrict($this->pilotDistrict())->create();

        $this->linkDuplicate($this->report, $canonical, 0)->assertOk();

        $this->assertSame('closed_with_case', $request->fresh()->status);
        $this->assertLateAnswerRefused($request);
    }

    public function test_repair_migration_closes_stale_requests_and_is_safe_to_run_twice(): void
    {
        $stale = $this->openRequest();
        $reviewedAt = now()->utc()->subDays(2)->startOfSecond();
        // Query-builder writes bypass the model event, which is how a case got stuck.
        DB::table('reports')->where('id', $this->report->id)
            ->update(['case_state' => Report::CASE_STATE_CLOSED, 'reviewed_at' => $reviewedAt]);

        $openCase = Report::factory()->inDistrict($this->pilotDistrict())->create([
            'reporter_id' => $this->reporter->getKey(),
            'sugarcane_variety' => null, 'crop_age' => null, 'cane_class' => null,
        ]);
        $healthy = $this->ask(['fields' => ['cane_class']], report: $openCase)->assertCreated()->json('data.uuid');
        $notifications = DatabaseNotification::query()->count();

        $migration = require database_path('migrations/2026_11_29_000500_close_detail_requests_left_open_on_closed_cases.php');
        $migration->up();

        $stale->refresh();
        $this->assertSame('closed_with_case', $stale->status);
        $this->assertSame($reviewedAt->toISOString(), $stale->closed_at->toISOString());
        $this->assertSame('open', ReportDetailRequest::query()->where('uuid', $healthy)->value('status'));
        $this->assertSame($notifications, DatabaseNotification::query()->count());

        $closedAt = $stale->closed_at;
        $migration->up();
        $this->assertEquals($closedAt, $stale->fresh()->closed_at);
        $this->assertSame('open', ReportDetailRequest::query()->where('uuid', $healthy)->value('status'));
    }

    /** @return array<string, mixed>|null */
    private function listedChip(?Report $report = null): ?array
    {
        Auth::forgetGuards();
        Sanctum::actingAs($this->reviewer);
        $row = collect($this->getJson('/api/v1/reports?per_page=50')->assertOk()->json('data'))
            ->firstWhere('uuid', ($report ?? $this->report)->uuid);
        $this->assertArrayHasKey('detail_request', $row);

        return $row['detail_request'];
    }

    public function test_list_flag_is_requested_while_open_and_null_without_a_request(): void
    {
        $this->assertNull($this->listedChip());

        $request = $this->openRequest();
        $chip = $this->listedChip();
        $this->assertSame('requested', $chip['flag']);
        $this->assertEqualsCanonicalizing(['crop_age', 'sugarcane_variety'], $chip['fields']);
        $this->assertSame($request->requested_at->utc()->toISOString(), $chip['requested_at']);
        $this->assertNull($chip['answered_at']);
    }

    public function test_list_flag_is_received_until_the_next_review_save(): void
    {
        $request = $this->openRequest();
        $this->travel(5)->seconds();
        $this->answer($request, ['crop_age' => ['value' => '7 months'], 'sugarcane_variety' => ['unknown' => true]])->assertOk();

        $chip = $this->listedChip();
        $this->assertSame('received', $chip['flag']);
        $this->assertNotNull($chip['answered_at']);

        $this->travel(5)->seconds();
        Sanctum::actingAs($this->reviewer);
        $this->patchJson("/api/v1/reports/{$this->report->uuid}/review", [
            'notes' => 'Used the answer.',
            'expected_version' => 1,
        ])->assertOk();

        $this->assertNull($this->listedChip());
    }

    public function test_a_review_save_from_before_the_answer_conflicts_and_keeps_the_chip(): void
    {
        $request = $this->openRequest();
        $this->travel(5)->seconds();
        $this->answer($request, ['crop_age' => ['value' => '7 months'], 'sugarcane_variety' => ['unknown' => true]])->assertOk();
        $this->assertSame(1, (int) $this->report->fresh()->lock_version);

        $this->travel(5)->seconds();
        Sanctum::actingAs($this->reviewer);
        // The reviewer's page was loaded before the answer, so it still holds version 0.
        $this->patchJson("/api/v1/reports/{$this->report->uuid}/review", [
            'notes' => 'Saved without seeing the answer.',
            'expected_version' => 0,
        ])->assertStatus(409);
        $this->assertSame('received', $this->listedChip()['flag']);

        Sanctum::actingAs($this->reviewer);
        $this->patchJson("/api/v1/reports/{$this->report->uuid}/review", [
            'notes' => 'Saved with the answer.',
            'expected_version' => 1,
        ])->assertOk();
        $this->assertNull($this->listedChip());
    }

    public function test_list_flag_is_null_after_withdraw_and_after_close(): void
    {
        $withdrawn = $this->openRequest();
        Sanctum::actingAs($this->reviewer);
        $this->postJson("/api/v1/reports/{$this->report->uuid}/detail-requests/{$withdrawn->uuid}/withdraw")->assertOk();
        $this->assertNull($this->listedChip());

        $other = Report::factory()->inDistrict($this->pilotDistrict())->create(['reporter_id' => $this->reporter->getKey(), 'sugarcane_variety' => null, 'crop_age' => null, 'cane_class' => null]);
        $request = ReportDetailRequest::query()->where(
            'uuid',
            $this->ask(['fields' => ['cane_class']], report: $other)->assertCreated()->json('data.uuid'),
        )->firstOrFail();
        $this->travel(5)->seconds();
        $this->answer($request, ['cane_class' => ['unknown' => true]], report: $other)->assertOk();
        $this->assertSame('received', $this->listedChip($other)['flag']);

        // An answered request on a case that is then closed carries no chip.
        $this->travel(5)->seconds();
        Sanctum::actingAs($this->reviewer);
        $this->patchJson("/api/v1/reports/{$other->uuid}/review", [
            'case_state' => Report::CASE_STATE_CLOSED,
            'expected_version' => 1,
        ])->assertOk();
        $this->assertNull($this->listedChip($other));
    }

    public function test_list_does_not_run_a_query_per_row_for_the_flag(): void
    {
        $count = function (): int {
            Auth::forgetGuards();
            Sanctum::actingAs($this->reviewer);
            DB::flushQueryLog();
            DB::enableQueryLog();
            $rows = $this->getJson('/api/v1/reports?per_page=50')->assertOk()->json('data');
            // The relation must be loaded for every row, or the flag is silently absent.
            foreach ($rows as $row) {
                $this->assertArrayHasKey('detail_request', $row);
            }
            $queries = count(DB::getQueryLog());
            DB::disableQueryLog();

            return $queries;
        };

        $this->openRequest();
        $before = $count();

        foreach (range(1, 4) as $_) {
            $report = Report::factory()->inDistrict($this->pilotDistrict())->create(['reporter_id' => $this->reporter->getKey(), 'sugarcane_variety' => null, 'crop_age' => null, 'cane_class' => null]);
            $this->ask(report: $report)->assertCreated();
        }

        $this->assertSame($before, $count());
    }

    public function test_dashboard_recent_reports_carry_the_flag(): void
    {
        $this->openRequest();
        Sanctum::actingAs($this->reviewer);
        $this->getJson('/api/v1/dashboard/summary')->assertOk()
            ->assertJsonPath('data.recent_reports.0.detail_request.flag', 'requested');
    }

    public function test_reporter_role_is_on_both_list_and_detail(): void
    {
        Sanctum::actingAs($this->reviewer);
        $this->getJson("/api/v1/reports/{$this->report->uuid}")->assertOk()
            ->assertJsonPath('data.reporter.role', User::ROLE_FIELD_REPORTER);

        $office = Report::factory()->inDistrict($this->pilotDistrict())->create(['reporter_id' => $this->reviewer->getKey()]);
        $rows = collect($this->getJson('/api/v1/reports?per_page=50')->assertOk()->json('data'));
        $this->assertSame(User::ROLE_FIELD_REPORTER, $rows->firstWhere('uuid', $this->report->uuid)['reporter']['role']);
        $this->assertSame(User::ROLE_REVIEWER, $rows->firstWhere('uuid', $office->uuid)['reporter']['role']);
    }

    public function test_only_the_reports_own_reporter_can_answer(): void
    {
        $request = $this->openRequest();
        $other = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create();
        $answers = ['crop_age' => ['unknown' => true], 'sugarcane_variety' => ['unknown' => true]];

        $this->answer($request, $answers, as: $other)->assertNotFound();
        $this->answer($request, $answers, as: $this->reviewer)->assertForbidden();
        $this->assertSame('open', $request->fresh()->status);
    }

    public function test_a_revoked_capability_cannot_answer_a_new_request_body(): void
    {
        $request = $this->openRequest();
        $token = app(IssueMobileToken::class)->handle($this->reporter, 'Test Android', 'revoked-device')->plainTextToken;
        DistrictMembership::query()->where('user_id', $this->reporter->getKey())->update(['revoked_at' => now()]);

        Auth::forgetGuards();
        $this->withToken($token)
            ->postJson("/api/v1/mobile/reports/{$this->report->uuid}/detail-requests/{$request->uuid}/response", [
                'client_uuid' => (string) Str::uuid(),
                'answers' => ['crop_age' => ['unknown' => true], 'sugarcane_variety' => ['unknown' => true]],
            ])
            ->assertForbidden()
            ->assertJsonPath('code', 'CAPABILITY_REVOKED');
        $this->assertSame('open', $request->fresh()->status);
    }

    public function test_status_feed_carries_the_request_and_its_version_moves(): void
    {
        Auth::forgetGuards();
        Sanctum::actingAs($this->reporter, ['report:status']);
        $v0 = $this->getJson('/api/v3/mobile/reports/statuses')->assertOk()
            ->assertJsonPath('data.0.detail_request', null)->json('sync.version');

        $request = $this->openRequest();
        Auth::forgetGuards();
        Sanctum::actingAs($this->reporter, ['report:status']);
        $feed = $this->getJson('/api/v3/mobile/reports/statuses')->assertOk()
            ->assertJsonPath('data.0.detail_request.uuid', $request->uuid)
            ->assertJsonPath('data.0.detail_request.status', 'open')
            ->assertJsonPath('data.0.detail_request.fields', ['crop_age', 'sugarcane_variety'])
            ->assertJsonPath('data.0.detail_request.answered_at', null);
        $v1 = $feed->json('sync.version');
        $this->assertNotSame($v0, $v1);

        $this->answer($request, ['crop_age' => ['unknown' => true], 'sugarcane_variety' => ['unknown' => true]])->assertOk();
        Auth::forgetGuards();
        Sanctum::actingAs($this->reporter, ['report:status']);
        $answered = $this->getJson('/api/v3/mobile/reports/statuses')->assertOk()
            ->assertJsonPath('data.0.detail_request.status', 'answered');
        $this->assertNotSame($v1, $answered->json('sync.version'));
        $this->assertNotNull($answered->json('data.0.detail_request.answered_at'));
    }

    private function statusRow(): array
    {
        Auth::forgetGuards();
        Sanctum::actingAs($this->reporter, ['report:status']);

        return $this->getJson('/api/v3/mobile/reports/statuses')->assertOk()->json('data.0');
    }

    private function withdraw(ReportDetailRequest $request): void
    {
        Sanctum::actingAs($this->reviewer);
        $this->postJson("/api/v1/reports/{$this->report->uuid}/detail-requests/{$request->uuid}/withdraw")->assertOk();
    }

    public function test_feed_names_the_one_active_request_so_the_phone_can_retire_the_rest(): void
    {
        $this->assertNull($this->statusRow()['active_request']);
        $this->assertSame([], $this->statusRow()['detail_requests']);

        $a = $this->openRequest();
        $row = $this->statusRow();
        $this->assertSame(['uuid' => $a->uuid, 'status' => 'open', 'revision' => 1], $row['active_request']);

        // A is replaced by B while the phone is offline, then B is closed with the case.
        $this->withdraw($a);
        $b = $this->openRequest();
        $row = $this->statusRow();
        $this->assertSame(['uuid' => $b->uuid, 'status' => 'open', 'revision' => 2], $row['active_request']);

        $b->update(['status' => ReportDetailRequest::STATUS_CLOSED_WITH_CASE, 'closed_at' => now()]);
        $this->report->touch();
        $row = $this->statusRow();

        $this->assertNull($row['active_request']);
        $this->assertSame([
            ['uuid' => $b->uuid, 'status' => 'closed_with_case', 'revision' => 2],
            ['uuid' => $a->uuid, 'status' => 'withdrawn', 'revision' => 1],
        ], $row['detail_requests']);
        // The legacy slot still shows the most recent request.
        $this->assertSame($b->uuid, $row['detail_request']['uuid']);
    }

    public function test_an_ignored_field_reports_the_office_value_and_the_rest_are_accepted(): void
    {
        $request = $this->openRequest();
        $this->officeCorrectsCropAge();

        $this->answer($request, [
            'crop_age' => ['value' => '7 months'],
            'sugarcane_variety' => ['value' => 'Phil 2000'],
        ])
            ->assertOk()
            ->assertJsonPath('data.ignored_fields', ['crop_age'])
            ->assertJsonPath('data.outcomes.crop_age', [
                'status' => 'ignored',
                'value' => '9 months',
                'reason' => 'office_corrected',
            ])
            ->assertJsonPath('data.outcomes.sugarcane_variety', ['status' => 'accepted', 'value' => 'Phil 2000']);
    }

    public function test_an_unknown_answer_is_accepted_with_a_null_value(): void
    {
        $request = $this->openRequest();

        $this->answer($request, ['crop_age' => ['unknown' => true], 'sugarcane_variety' => ['value' => 'Phil 2000']])
            ->assertOk()
            ->assertJsonPath('data.outcomes.crop_age', ['status' => 'accepted', 'value' => null]);
    }

    public function test_a_replayed_receipt_returns_the_same_outcomes_even_after_the_office_edits_again(): void
    {
        $request = $this->openRequest();
        $this->officeCorrectsCropAge();
        $clientUuid = (string) Str::uuid();
        $answers = ['crop_age' => ['value' => '7 months'], 'sugarcane_variety' => ['value' => 'Phil 2000']];

        $first = $this->answer($request, $answers, $clientUuid)->assertOk()->json();
        $this->report->forceFill(['crop_age' => '10 months'])->saveQuietly();

        $replay = $this->answer($request, $answers, $clientUuid)->assertOk()->assertJsonPath('replayed', true)->json();

        $this->assertSame($first['data'], $replay['data']);
        $this->assertSame('9 months', $replay['data']['outcomes']['crop_age']['value']);
    }

    public function test_a_late_answer_to_a_superseded_request_names_the_current_request(): void
    {
        $a = $this->openRequest();
        $this->withdraw($a);
        $b = $this->openRequest();

        $this->answer($a, ['crop_age' => ['unknown' => true], 'sugarcane_variety' => ['unknown' => true]])
            ->assertStatus(409)
            ->assertJsonPath('code', 'REQUEST_CLOSED')
            ->assertJsonPath('status', 'withdrawn')
            ->assertJsonPath('active_request', ['uuid' => $b->uuid, 'status' => 'open', 'revision' => 2]);
    }

    public function test_a_late_answer_to_a_closed_case_request_has_no_active_request(): void
    {
        $request = $this->openRequest();
        $request->update(['status' => ReportDetailRequest::STATUS_CLOSED_WITH_CASE, 'closed_at' => now()]);

        $this->answer($request, ['crop_age' => ['unknown' => true], 'sugarcane_variety' => ['unknown' => true]])
            ->assertStatus(409)
            ->assertJsonPath('status', 'closed_with_case')
            ->assertJsonPath('active_request', null);
    }

    public function test_the_legacy_response_and_feed_keys_are_unchanged(): void
    {
        $request = $this->openRequest();
        $body = $this->answer($request, ['crop_age' => ['value' => '7 months'], 'sugarcane_variety' => ['unknown' => true]])
            ->assertOk()->json();

        $this->assertEqualsCanonicalizing(['detail_request', 'ignored_fields', 'case', 'outcomes'], array_keys($body['data']));
        $this->assertSame(
            ['uuid', 'fields', 'message', 'status', 'answers', 'requested_at', 'answered_at'],
            array_keys($body['data']['detail_request']),
        );
        $this->assertSame([], $body['data']['ignored_fields']);
        $this->assertSame(['uuid', 'version'], array_keys($body['data']['case']));

        $row = $this->statusRow();
        $this->assertSame(
            ['uuid', 'fields', 'message', 'status', 'requested_at', 'answered_at'],
            array_keys($row['detail_request']),
        );
    }

    private function officeCorrectsCropAge(): void
    {
        ReportAudit::query()->create([
            'report_id' => $this->report->getKey(),
            'actor_id' => $this->reviewer->getKey(),
            'field' => 'crop_age',
            'original_value' => null,
            'corrected_value' => '9 months',
            'reason' => 'Phoned the farmer.',
            'created_at' => now()->utc()->addSecond(),
        ]);
        $this->report->forceFill(['crop_age' => '9 months'])->saveQuietly();
    }

    public function test_feed_prefers_the_open_request_over_older_ones(): void
    {
        $old = $this->openRequest();
        Sanctum::actingAs($this->reviewer);
        $this->postJson("/api/v1/reports/{$this->report->uuid}/detail-requests/{$old->uuid}/withdraw")->assertOk();
        $new = $this->openRequest();

        Auth::forgetGuards();
        Sanctum::actingAs($this->reporter, ['report:status']);
        $this->getJson('/api/v3/mobile/reports/statuses')
            ->assertJsonPath('data.0.detail_request.uuid', $new->uuid);
    }

    public function test_report_detail_lists_requests_and_case_history(): void
    {
        $request = $this->openRequest();
        $this->answer($request, [
            'crop_age' => ['value' => '7 months'],
            'sugarcane_variety' => ['unknown' => true],
        ])->assertOk();

        Auth::forgetGuards();
        Sanctum::actingAs($this->reviewer);
        $response = $this->getJson("/api/v1/reports/{$this->report->uuid}")->assertOk()
            ->assertJsonPath('data.detail_requests.0.uuid', $request->uuid)
            ->assertJsonPath('data.detail_requests.0.status', 'answered')
            ->assertJsonPath('data.detail_requests.0.requested_by.name', $this->reviewer->name)
            ->assertJsonPath('data.detail_requests.0.answers.crop_age.value', '7 months');

        $labels = collect($response->json('data.case_history.entries') ?? $response->json('data.history.entries') ?? [])
            ->pluck('type_label')->all();
        $this->assertContains('Details requested', $labels);
        $this->assertContains('Details received', $labels);
        // The panel's planter wording: an unknown answer is the planter's, not a Farmer account's.
        $response->assertJsonFragment(['label' => 'Sugarcane variety', 'value' => "Planter doesn't know"]);
    }

    public function test_contract_loader_exposes_the_requestable_fields_and_rules(): void
    {
        $this->assertSame(
            ['sugarcane_variety', 'crop_age', 'cane_class'],
            MobileReportDetailRequestContract::requestableFields(),
        );
        $this->assertSame(100, MobileReportDetailRequestContract::valueMaxLength());
        $this->assertSame(
            ReportDetailRequest::REQUESTABLE_FIELDS,
            MobileReportDetailRequestContract::requestableFields(),
        );
        $this->assertArrayHasKey('answers.crop_age.value', MobileReportDetailRequestContract::rules());
        $this->assertSame('mobile-report-detail-request-v1', MobileReportDetailRequestContract::definition()['contract']);
    }
}
