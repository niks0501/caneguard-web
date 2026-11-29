<?php

namespace Tests\Feature;

use App\Actions\Auth\IssueMobileToken;
use App\Actions\Notifications\CreateLifecycleNotifications;
use App\Actions\Reports\LinkReportFarmer;
use App\Actions\Reports\UnlinkReportFarmer;
use App\Models\Advisory;
use App\Models\FieldValidationAssignment;
use App\Models\NotificationDevice;
use App\Models\PendingPush;
use App\Models\Report;
use App\Models\ReportFarmer;
use App\Models\User;
use App\Notifications\AdvisoryAvailableNotification;
use App\Notifications\FarmerOfficeReviewCompletedNotification;
use App\Notifications\FieldValidationAssignedNotification;
use App\Notifications\FollowUpDueNotification;
use App\Notifications\Push\PushDispatcher;
use App\Security\DistrictAccess;
use App\Support\FarmerAccess;
use App\Support\FarmerNotificationCopy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class FarmerNotificationAccessTest extends TestCase
{
    use RefreshDatabase;

    /** Generated per run, never a literal. */
    private string $plainPassword;

    private User $inspector;

    private User $reviewer;

    private Advisory $advisory;

    private Report $report;

    protected function setUp(): void
    {
        parent::setUp();
        $this->plainPassword = Str::random(32);
        $this->setUpPilotFixtures();
        config([
            'caneguard.farmer.notifications_enabled' => true,
            'services.expo.enabled' => true,
            'services.expo.burst_window_seconds' => 30,
            'services.expo.access_token' => null,
        ]);
        // 10:00 in Manila: outside quiet hours.
        $this->travelTo('2026-12-02 02:00:00');
        Http::fake(['exp.host/*' => fn (Request $r) => Http::response(['data' => array_map(fn () => ['status' => 'ok', 'id' => (string) Str::uuid()], $r->data())])]);

        $this->inspector = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create(['name' => 'Inspector Marker']);
        $this->reviewer = User::factory()->inDistrict($this->pilotDistrict())->reviewer()->create();
        $this->advisory = Advisory::factory()->validated()->create(['title' => 'Cut and burn infected stalks', 'content' => 'Remove infected stalks and keep tools clean.']);
        $this->report = Report::factory()->inDistrict($this->pilotDistrict())->create([
            'reporter_id' => $this->inspector->id,
            'reference_code' => 'CG-2026-7777',
            'barangay' => 'Aga',
            'farmer_or_farm_owner_name' => 'Typed Farmer Marker',
            'field_notes' => 'NOTES-MARKER',
            'advisory_id' => $this->advisory->id,
            'advisory_selected_at' => now(),
            'advisory_delivery_state' => Report::ADVISORY_DELIVERY_PENDING,
        ]);
    }

    private function farmer(array $attributes = []): User
    {
        return User::factory()->farmer()->create(array_merge(['password' => $this->plainPassword, 'barangay' => 'Aga'], $attributes));
    }

    private function link(User $farmer, ?Report $report = null): void
    {
        app(LinkReportFarmer::class)->handle($this->reviewer, $report ?? $this->report, $farmer);
    }

    private function unlink(User $farmer): void
    {
        app(UnlinkReportFarmer::class)->handle($this->reviewer, $this->report, $farmer, 'Wrong person');
    }

    private function token(User $user): string
    {
        return app(IssueMobileToken::class)->handle($user, 'Phone', 'device-'.$user->id)->plainTextToken;
    }

    private function advise(?Report $report = null): void
    {
        app(CreateLifecycleNotifications::class)->advisorySelected($report ?? $this->report, $this->advisory);
    }

    private function review(): void
    {
        $this->report->increment('lock_version');
        app(CreateLifecycleNotifications::class)->officeReviewCompleted($this->report->refresh());
    }

    /** One request, one identity: the auth guard caches the last user across requests in a test. */
    private function bearer(string $token): static
    {
        $this->app['auth']->forgetGuards();

        return $this->withToken($token);
    }

    private function feed(User $user): TestResponse
    {
        return $this->bearer($this->token($user))->getJson('/api/v1/mobile/notifications');
    }

    private function device(User $user): void
    {
        $token = 'ExponentPushToken['.Str::random(22).']';
        NotificationDevice::query()->create([
            'user_id' => $user->id, 'installation_id' => (string) Str::uuid(), 'expo_push_token' => $token,
            'expo_push_token_hash' => hash('sha256', $token), 'platform' => 'android', 'last_registered_at' => now(),
        ]);
    }

    /** @return array<int, array<string, mixed>> */
    private function pushes(): array
    {
        return collect(Http::recorded())->flatMap(fn (array $pair) => $pair[0]->data())->values()->all();
    }

    public function test_it_ships_dark_nothing_is_created_granted_or_served_while_the_switch_is_off(): void
    {
        config(['caneguard.farmer.notifications_enabled' => false]);
        $farmer = $this->farmer();
        $this->link($farmer);

        $this->advise();
        $this->review();

        $this->assertSame(0, $farmer->notifications()->count());
        $this->assertNotContains(FarmerAccess::NOTIFICATION, FarmerAccess::abilities());
        $this->assertSame(2, $this->inspector->notifications()->count());
        $this->bearer($this->token($farmer))->getJson('/api/v1/mobile/notifications')->assertForbidden();
        $this->bearer($this->token($farmer))->postJson('/api/v1/mobile/notifications/read-all')->assertForbidden();
    }

    public function test_turning_the_switch_on_grants_the_ability_and_reports_the_capability(): void
    {
        $farmer = $this->farmer();

        $response = $this->postJson('/api/v1/mobile/auth/login', [
            'email' => $farmer->email, 'password' => $this->plainPassword, 'device_name' => 'Phone', 'device_id' => 'phone-1',
        ])->assertOk();

        $response->assertJsonPath('user.capabilities', ['farmer:inquiry', 'farmer:advisory', 'farmer:notification']);
        $this->assertContains('farmer:notification', $farmer->tokens()->firstOrFail()->abilities);
        $response->assertJsonPath('user.notices.case_link.language', 'tl');
        $this->assertStringContainsString('opisina', $response->json('user.notices.case_link.tl'));
        $this->assertStringContainsString('remove the connection', $response->json('user.notices.case_link.en'));
    }

    public function test_an_old_farmer_token_gains_the_ability_when_the_switch_is_turned_on(): void
    {
        config(['caneguard.farmer.notifications_enabled' => false]);
        $farmer = $this->farmer();
        $this->link($farmer);
        $token = $this->token($farmer);
        $this->assertNotContains('farmer:notification', $farmer->tokens()->firstOrFail()->abilities);

        config(['caneguard.farmer.notifications_enabled' => true]);
        $this->advise();

        $this->bearer($token)->getJson('/api/v1/mobile/notifications')->assertOk()->assertJsonCount(1, 'data');
    }

    public function test_only_linked_eligible_farmers_receive_the_two_events(): void
    {
        $linked = $this->farmer();
        $unlinked = $this->farmer();
        $this->link($unlinked);
        $this->unlink($unlinked);
        $other = $this->farmer();
        $disabled = $this->farmer(['is_active' => false]);
        $unverified = User::factory()->farmer()->unverified()->create();
        foreach ([$linked, $disabled, $unverified] as $farmer) {
            ReportFarmer::query()->create([
                'report_id' => $this->report->id, 'farmer_user_id' => $farmer->id,
                'method' => 'office_linked', 'state' => 'active', 'linked_by_id' => $this->reviewer->id, 'linked_at' => now(),
            ]);
        }

        $this->advise();
        $this->review();

        $this->assertSame(['advisory_available', 'office_review_completed'], $linked->notifications()->orderBy('created_at')->get()->map(fn ($n) => $n->data['event_type'])->sort()->values()->all());
        foreach ([$unlinked, $other, $disabled, $unverified] as $nobody) {
            $this->assertSame(0, $nobody->notifications()->count());
        }
        $this->assertSame(2, $this->inspector->notifications()->count());
    }

    public function test_two_farmers_on_one_case_each_get_one_item_and_replays_do_not_duplicate(): void
    {
        $owner = $this->farmer();
        $tenant = $this->farmer();
        $this->link($owner);
        $this->link($tenant);

        $this->advise();
        $this->advise();

        $this->assertSame(1, $owner->notifications()->count());
        $this->assertSame(1, $tenant->notifications()->count());
        $this->assertNotSame($owner->notifications()->first()->id, $tenant->notifications()->first()->id);
    }

    public function test_linking_later_sends_no_catch_up_and_relinking_reuses_the_row(): void
    {
        $farmer = $this->farmer();
        $this->advise();

        $this->link($farmer);
        $this->assertSame(0, $farmer->notifications()->count());

        $this->review();
        $this->assertSame(1, $farmer->notifications()->count());

        $this->unlink($farmer);
        $this->review();
        $this->link($farmer);
        $this->assertSame(1, ReportFarmer::query()->count());
        $this->review();

        // The item sent while unlinked was never created; the two sent while linked are served again.
        $this->assertSame(2, $farmer->notifications()->count());
        $this->feed($farmer)->assertOk()->assertJsonCount(2, 'data');
    }

    public function test_the_feed_lists_only_linked_cases_and_only_the_two_allowed_events(): void
    {
        $farmer = $this->farmer();
        $this->link($farmer);
        $this->advise();
        // A notification of another event type for the same case, addressed to the farmer.
        $farmer->notify(new FollowUpDueNotification($farmer->uuid, $this->report->uuid, $this->report->reference_code, (string) Str::uuid(), '2026-12-01'));
        // An allowed event for a case the farmer is not linked to.
        $unrelated = Report::factory()->inDistrict($this->pilotDistrict())->create(['advisory_id' => $this->advisory->id]);
        $notice = new FarmerOfficeReviewCompletedNotification($farmer, $unrelated->uuid, $unrelated->reference_code, '1');
        $farmer->notify($notice);

        $this->assertSame(3, $farmer->notifications()->count());
        $items = $this->feed($farmer)->assertOk()->json('data');

        $this->assertCount(1, $items);
        $this->assertSame('advisory_available', $items[0]['event_type']);
    }

    public function test_send_refuses_every_other_event_for_a_farmer_even_on_a_linked_case(): void
    {
        $farmer = $this->farmer();
        $this->link($farmer);
        $send = new \ReflectionMethod(CreateLifecycleNotifications::class, 'send');
        $assignment = new FieldValidationAssignedNotification($farmer->uuid, $this->report->uuid, $this->report->reference_code, (string) Str::uuid(), '2026-12-05');

        $send->invoke(app(CreateLifecycleNotifications::class), $farmer, $assignment);

        $this->assertSame(0, $farmer->notifications()->count());
    }

    public function test_authorization_matrix_across_the_four_notification_routes(): void
    {
        $linked = $this->farmer();
        $unlinked = $this->farmer();
        $other = $this->farmer();
        $disabled = $this->farmer();
        $unverified = User::factory()->farmer()->unverified()->create();
        $this->link($linked);
        $this->link($unlinked);
        $this->link($disabled);
        $this->link($other, Report::factory()->inDistrict($this->pilotDistrict())->create());
        $this->advise();
        $this->unlink($unlinked);
        $linkedItem = $linked->notifications()->firstOrFail();
        $disabledToken = $this->token($disabled);
        $disabled->forceFill(['is_active' => false])->save();
        $unverifiedToken = $unverified->createToken('caneguard-mobile:Phone', FarmerAccess::abilities(), now()->addDay())->plainTextToken;
        $reviewerToken = $this->reviewer->createToken('caneguard-mobile:Phone', ['account:security'], now()->addDay())->plainTextToken;

        $routes = fn (string $token, string $id) => [
            $this->bearer($token)->getJson('/api/v1/mobile/notifications'),
            $this->bearer($token)->patchJson("/api/v1/mobile/notifications/{$id}/read"),
            $this->bearer($token)->patchJson("/api/v1/mobile/notifications/{$id}", ['is_read' => true]),
            $this->bearer($token)->postJson('/api/v1/mobile/notifications/read-all'),
        ];

        // Linked farmer: all four work.
        [$list, $read, $update, $all] = $routes($this->token($linked), $linkedItem->id);
        $list->assertOk()->assertJsonCount(1, 'data');
        $read->assertOk();
        $update->assertOk();
        $all->assertOk();

        // Unlinked farmer: their old item is gone, and its id answers 404. Other farmer: a stranger's id is 404.
        foreach ([$unlinked, $other] as $farmer) {
            [$list, $read, $update, $all] = $routes($this->token($farmer), $linkedItem->id);
            $list->assertOk()->assertJsonCount(0, 'data');
            $read->assertNotFound();
            $update->assertNotFound();
            $all->assertOk()->assertJsonPath('meta.marked_count', 0);
        }
        // The stored row stays, but the link is read live, so the unlinked farmer is not served it.
        $this->assertSame(1, $unlinked->notifications()->count());

        // Disabled and unverified farmers, and the office, are refused on every route.
        foreach ([$disabledToken, $unverifiedToken, $reviewerToken] as $token) {
            foreach ($routes($token, $linkedItem->id) as $response) {
                $this->assertContains($response->getStatusCode(), [401, 403]);
            }
        }

        // Inspector behaviour is unchanged.
        $this->feed($this->inspector)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.advisory.code', $this->advisory->code);
    }

    public function test_a_farmer_item_carries_no_withheld_field(): void
    {
        $farmer = $this->farmer();
        $this->link($farmer);
        FieldValidationAssignment::factory()->create(['report_id' => $this->report->id]);
        $this->report->update(['final_latitude' => 14.123456, 'final_longitude' => 120.654321]);
        $this->advise();
        $this->review();
        // A stored row written with the inspector shape must still be served farmer-safe.
        $farmer->notify(new AdvisoryAvailableNotification($farmer->uuid, $this->report->uuid, $this->report->reference_code, $this->advisory, 'legacy'));

        $response = $this->feed($farmer)->assertOk();
        $json = json_encode($response->json());

        foreach ([
            'Inspector Marker', $this->inspector->uuid, $this->inspector->email, 'Typed Farmer Marker', 'NOTES-MARKER',
            '14.123456', '120.654321', $this->advisory->code, 'validated', 'selected_at',
        ] as $withheld) {
            $this->assertStringNotContainsString($withheld, $json, "Leaked: {$withheld}");
        }
        foreach ($response->json('data') as $item) {
            $this->assertNull($item['assignment_uuid']);
            $this->assertSame([], array_filter($item['actions'], fn ($a) => $a['target']['type'] === 'assignment'));
            $this->assertSame('CG-2026-7777', $item['case']['reference_code']);
            if ($item['advisory'] !== null) {
                $this->assertSame(['uuid', 'title', 'content'], array_keys($item['advisory']));
                $this->assertSame('Cut and burn infected stalks', $item['advisory']['title']);
            }
        }
        $this->assertCount(3, $response->json('data'));
    }

    public function test_a_farmer_reading_advice_never_moves_the_inspectors_delivery_state(): void
    {
        $farmer = $this->farmer();
        $this->link($farmer);
        $this->advise();

        $this->assertSame(Report::ADVISORY_DELIVERY_DELIVERED, $this->report->refresh()->advisory_delivery_state);
        $item = $farmer->notifications()->firstOrFail();
        $this->bearer($this->token($farmer))->patchJson("/api/v1/mobile/notifications/{$item->id}/read")->assertOk();
        $this->bearer($this->token($farmer))->postJson('/api/v1/mobile/notifications/read-all')->assertOk();

        $report = $this->report->refresh();
        $this->assertSame(Report::ADVISORY_DELIVERY_DELIVERED, $report->advisory_delivery_state);
        $this->assertNull($report->advisory_acknowledged_at);

        // The inspector's own Seen still works.
        $inspectorItem = $this->inspector->notifications()->firstOrFail();
        $this->bearer($this->token($this->inspector))->patchJson("/api/v1/mobile/notifications/{$inspectorItem->id}/read")->assertOk();
        $this->assertSame(Report::ADVISORY_DELIVERY_ACKNOWLEDGED, $report->refresh()->advisory_delivery_state);
    }

    public function test_a_farmer_only_case_does_not_touch_delivery_state_when_there_is_no_inspector_recipient(): void
    {
        $farmer = $this->farmer();
        $orphan = Report::factory()->inDistrict($this->pilotDistrict())->create([
            'reporter_id' => $this->reviewer->id,
            'advisory_id' => $this->advisory->id,
            'advisory_selected_at' => now(),
            'advisory_delivery_state' => Report::ADVISORY_DELIVERY_PENDING,
        ]);
        $this->link($farmer, $orphan);

        $this->advise($orphan);

        $this->assertSame(1, $farmer->notifications()->count());
        $this->assertSame(Report::ADVISORY_DELIVERY_PENDING, $orphan->refresh()->advisory_delivery_state);
    }

    public function test_farmer_copy_follows_the_preferred_language_and_falls_back_to_tagalog(): void
    {
        $default = $this->farmer(['preferred_language' => null]);
        $english = $this->farmer(['preferred_language' => 'en']);
        $this->link($default);
        $this->link($english);

        $this->advise();
        $this->review();

        $titles = fn (User $u) => $u->notifications()->get()->map(fn ($n) => $n->data['title'])->sort()->values()->all();
        $this->assertSame(['May payo mula sa opisina', 'Tapos na ang pagsusuri ng opisina'], $titles($default));
        $this->assertSame(['Advice from the office', 'The office finished checking'], $titles($english));
        $this->assertSame(
            'May payo ang opisina para sa inyong bukid (CG-2026-7777). I-tap para basahin.',
            $default->notifications()->get()->firstWhere('data.event_type', 'advisory_available')->data['message'],
        );
        $this->assertSame('The office finished its review of CG-2026-7777.', $english->notifications()->get()->firstWhere('data.event_type', 'office_review_completed')->data['message']);
    }

    public function test_every_tagalog_string_has_an_english_pair(): void
    {
        $list = FarmerNotificationCopy::approvalList();

        $this->assertNotEmpty($list);
        foreach ($list as $key => $pair) {
            $this->assertNotSame('', trim($pair['en']), $key);
            $this->assertNotSame('', trim($pair['tl']), $key);
            $this->assertNotSame($pair['en'], $pair['tl'], $key);
        }
    }

    public function test_push_uses_generic_copy_in_the_farmers_language(): void
    {
        $default = $this->farmer();
        $english = $this->farmer(['preferred_language' => 'en']);
        $this->link($default);
        $this->link($english);
        $this->device($default);
        $this->device($english);

        $this->advise();
        $this->travel(31)->seconds();
        app(PushDispatcher::class)->flush($default->id);
        app(PushDispatcher::class)->flush($english->id);

        $messages = collect($this->pushes())->keyBy(fn ($m) => $m['title']);
        $this->assertSame('CG-2026-7777: may payo ang opisina para sa inyong bukid', $messages['May payo mula sa opisina']['body']);
        $this->assertSame('CG-2026-7777: the office has advice for your farm', $messages['Advice from the office']['body']);
        foreach ($this->pushes() as $message) {
            $json = json_encode($message);
            foreach (['Typed Farmer Marker', 'Inspector Marker', 'Cut and burn', 'NOTES-MARKER'] as $private) {
                $this->assertStringNotContainsString($private, $json);
            }
            $this->assertArrayNotHasKey('assignment_uuid', $message['data']);
        }
    }

    public function test_review_completed_stays_quiet_by_default_for_farmers(): void
    {
        $farmer = $this->farmer();
        $this->link($farmer);
        $this->device($farmer);

        $this->review();

        $this->assertSame(1, $farmer->notifications()->count());
        $this->assertSame(0, PendingPush::query()->count());
    }

    public function test_unlinking_between_push_creation_and_send_drops_the_push(): void
    {
        $farmer = $this->farmer();
        $this->link($farmer);
        $this->device($farmer);

        $this->advise();
        $this->assertSame(1, PendingPush::query()->where('user_id', $farmer->id)->count());
        $this->unlink($farmer);
        $this->travel(31)->seconds();
        app(PushDispatcher::class)->flush($farmer->id);

        Http::assertNothingSent();
        $this->assertSame(0, PendingPush::query()->count());
    }

    public function test_turning_the_switch_off_between_creation_and_send_drops_the_push(): void
    {
        $farmer = $this->farmer();
        $this->link($farmer);
        $this->device($farmer);

        $this->advise();
        config(['caneguard.farmer.notifications_enabled' => false]);
        $this->travel(31)->seconds();
        app(PushDispatcher::class)->flush($farmer->id);

        Http::assertNothingSent();
    }

    public function test_a_farmer_still_cannot_reach_inspector_or_report_routes(): void
    {
        $farmer = $this->farmer();
        $this->link($farmer);
        $token = $this->token($farmer);

        $this->bearer($token);
        foreach (['/api/v1/mobile/reports/statuses', '/api/v1/mobile/assignments'] as $path) {
            $this->getJson($path)->assertForbidden();
        }
        $this->getJson('/api/v1/notifications')->assertForbidden();
        $this->getJson("/api/v1/reports/{$this->report->uuid}")->assertForbidden();
    }

    public function test_the_farmer_case_gate_is_separate_from_the_district_gates(): void
    {
        $farmer = $this->farmer();
        $this->link($farmer);

        $this->assertTrue(Gate::forUser($farmer)->allows('farmerCase', $this->report));
        $this->assertFalse(Gate::forUser($this->farmer())->allows('farmerCase', $this->report));
        $this->assertFalse(app(DistrictAccess::class)->report($farmer, $this->report, true));
        $this->assertFalse(app(DistrictAccess::class)->inspector($farmer));
        $this->assertSame([], app(DistrictAccess::class)->capabilities($farmer));
    }
}
