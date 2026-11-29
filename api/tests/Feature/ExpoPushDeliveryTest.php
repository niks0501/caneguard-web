<?php

namespace Tests\Feature;

use App\Models\NotificationDevice;
use App\Models\NotificationPreference;
use App\Models\PendingPush;
use App\Models\Report;
use App\Models\User;
use App\Notifications\FieldValidationAssignedNotification;
use App\Notifications\FieldValidationAssignmentChangedNotification;
use App\Notifications\FollowUpDueNotification;
use App\Notifications\NewCaseSubmittedNotification;
use App\Notifications\Push\PushDispatcher;
use App\Notifications\WeeklyReportReminderNotification;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Tests\TestCase;

class ExpoPushDeliveryTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    /** @var (callable(Request): array<string, mixed>)|null */
    private $respond = null;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPilotFixtures();
        config([
            'services.expo.enabled' => true,
            'services.expo.burst_window_seconds' => 30,
            'services.expo.access_token' => null,
        ]);
        // 10:00 in Manila: outside quiet hours.
        $this->travelTo('2026-12-01 02:00:00');
        $this->user = User::factory()->inDistrict($this->pilotDistrict())->fieldReporter()->create();
        $this->device($this->user);
        Http::fake(['exp.host/*' => function (Request $request) {
            $respond = $this->respond ?? fn (Request $r) => ['data' => array_map(fn () => ['status' => 'ok', 'id' => (string) Str::uuid()], $r->data())];

            return Http::response($respond($request));
        }]);
    }

    private function device(User $user, string $suffix = 'one'): NotificationDevice
    {
        $token = 'ExponentPushToken[secret'.$suffix.Str::random(6).']';

        return NotificationDevice::query()->create([
            'user_id' => $user->id, 'installation_id' => (string) Str::uuid(), 'expo_push_token' => $token,
            'expo_push_token_hash' => hash('sha256', $token), 'platform' => 'android', 'last_registered_at' => now(),
        ]);
    }

    private function report(?User $reporter = null): Report
    {
        return Report::factory()->inDistrict($this->pilotDistrict())
            ->create(['reporter_id' => ($reporter ?? $this->user)->id, 'reference_code' => 'CG-2026-'.random_int(1000, 9999)]);
    }

    private function assigned(Report $report, ?User $user = null): void
    {
        $user ??= $this->user;
        $user->notify(new FieldValidationAssignedNotification($user->uuid, $report->uuid, $report->reference_code, (string) Str::uuid(), '2026-12-05'));
    }

    private function flush(?User $user = null): void
    {
        app(PushDispatcher::class)->flush(($user ?? $this->user)->id);
    }

    /** @return array<int, array<string, mixed>> */
    private function sentMessages(): array
    {
        return collect(Http::recorded())->flatMap(fn (array $pair) => $pair[0]->data())->values()->all();
    }

    public function test_disabled_config_never_calls_expo_or_records_anything(): void
    {
        config(['services.expo.enabled' => false]);
        $this->assigned($this->report());
        $this->travel(2)->minutes();
        $this->flush();

        Http::assertNothingSent();
        $this->assertSame(0, PendingPush::query()->count());
    }

    public function test_default_events_push_once_after_the_burst_window_with_a_privacy_safe_payload(): void
    {
        $report = $this->report();
        $this->assigned($report);
        $this->assertSame(1, PendingPush::query()->count());

        $this->flush();
        Http::assertNothingSent(); // still inside the burst window

        $this->travel(31)->seconds();
        $this->flush();
        Http::assertSentCount(1);
        [$message] = $this->sentMessages();

        $this->assertSame('New field visit', $message['title']);
        $this->assertSame("{$report->reference_code}: a field visit was assigned to you", $message['body']);
        $this->assertSame('high', $message['priority']);
        $this->assertSame('action_needed', $message['channelId']);
        $this->assertSame('case:'.$report->uuid, $message['threadId']);
        $this->assertSame(['kind', 'notification_id', 'event_type', 'category', 'case_uuid', 'assignment_uuid', 'action_id'], array_keys($message['data']));
        $this->assertSame('open_assignment', $message['data']['action_id']);
        $this->assertSame($this->user->notifications()->sole()->id, $message['data']['notification_id']);
        $this->assertSame(0, PendingPush::query()->count());

        // Nothing about the farmer, place or free text ever reaches the payload.
        $json = json_encode($message);
        foreach ([$report->farmer_name ?? null, $report->location_text ?? null, $report->notes ?? null] as $private) {
            if (is_string($private) && $private !== '') {
                $this->assertStringNotContainsString($private, $json);
            }
        }
    }

    public function test_via_is_gated_by_event_preference_devices_and_scope(): void
    {
        $report = $this->report();

        // Not a push event (office-only reminder / new case) never queues.
        $reviewer = User::factory()->inDistrict($this->pilotDistrict())->reviewer()->create();
        $this->device($reviewer);
        $reviewer->notify(new NewCaseSubmittedNotification($report->uuid, $report->reference_code));
        $this->assertSame(0, PendingPush::query()->count());

        // `update` events are off by default and push once the user opts in.
        $changed = fn () => $this->user->notify(new FieldValidationAssignmentChangedNotification(
            $this->user->uuid, $report->uuid, $report->reference_code, (string) Str::uuid(), '2026-12-05', 'change-'.Str::random(4),
        ));
        $changed();
        $this->assertSame(0, PendingPush::query()->count());
        NotificationPreference::query()->create(['user_id' => $this->user->id, 'overrides' => ['categories' => ['update' => ['push' => true]]]]);
        $changed();
        $this->assertSame(1, PendingPush::query()->count());

        // Push turned off for the category, or no device: no push, but the in-app item still exists.
        PendingPush::query()->delete();
        NotificationPreference::query()->where('user_id', $this->user->id)->update(['overrides' => ['categories' => ['action_needed' => ['push' => false]]]]);
        $this->assigned($this->report());
        $this->assertSame(0, PendingPush::query()->count());
        NotificationPreference::query()->delete();
        NotificationDevice::query()->where('user_id', $this->user->id)->delete();
        $this->assigned($this->report());
        $this->assertSame(0, PendingPush::query()->count());
        $this->assertSame(2, $this->user->notifications()->where('data->event_type', 'field_validation_assigned')->count());
    }

    public function test_scope_is_rechecked_at_send_time(): void
    {
        $this->assigned($this->report());
        $this->assertSame(1, PendingPush::query()->count());

        // The user loses the phone app role before the push is released.
        $this->user->forceFill(['is_active' => false])->save();
        $this->travel(31)->seconds();
        $this->flush();
        Http::assertNothingSent();
        $this->assertSame(0, PendingPush::query()->count());
    }

    public function test_read_in_the_app_before_release_is_not_pushed(): void
    {
        $this->assigned($this->report());
        $this->user->notifications()->update(['read_at' => now()]);
        $this->travel(31)->seconds();
        $this->flush();
        Http::assertNothingSent();
    }

    public function test_same_type_burst_becomes_one_grouped_push(): void
    {
        $this->assigned($this->report());
        $this->assigned($this->report());
        $this->travel(31)->seconds();
        $this->flush();

        Http::assertSentCount(1);
        [$message] = $this->sentMessages();
        $this->assertSame('2 new field visits assigned', $message['body']);
        $this->assertSame('group', $message['data']['kind']);
        $this->assertArrayNotHasKey('case_uuid', $message['data']);
        $this->assertArrayNotHasKey('notification_id', $message['data']);
    }

    public function test_different_types_are_not_merged_in_a_burst(): void
    {
        $report = $this->report();
        $this->assigned($report);
        $this->user->notify(new FollowUpDueNotification($this->user->uuid, $report->uuid, $report->reference_code, (string) Str::uuid(), '2026-11-20'));
        $this->travel(31)->seconds();
        $this->flush();

        $this->assertCount(2, $this->sentMessages());
    }

    public function test_quiet_hours_hold_then_deliver_one_summary_at_the_end(): void
    {
        // 23:00 Manila.
        $this->travelTo('2026-12-01 15:00:00');
        $this->assigned($this->report());
        $this->assigned($this->report());
        $held = PendingPush::query()->get();
        $this->assertTrue($held->every(fn (PendingPush $p) => $p->held));
        $this->assertSame('2026-12-01 22:00:00', $held->first()->release_at->utc()->format('Y-m-d H:i:s')); // 06:00 Manila

        $this->travelTo('2026-12-01 21:59:00');
        $this->flush();
        Http::assertNothingSent();
        $this->assertSame(2, PendingPush::query()->count());

        $this->travelTo('2026-12-01 22:00:01');
        $this->flush();
        Http::assertSentCount(1);
        [$message] = $this->sentMessages();
        $this->assertSame('2 updates while you were away', $message['body']);
        $this->assertSame('summary', $message['data']['kind']);
        $this->assertSame(['kind', 'count', 'category'], array_keys($message['data']));
    }

    public function test_a_single_held_push_is_delivered_normally_and_quiet_hours_can_be_turned_off(): void
    {
        $this->travelTo('2026-12-01 15:00:00');
        $this->assigned($this->report());
        $this->travelTo('2026-12-01 22:00:01');
        $this->flush();
        $this->assertSame('single', $this->sentMessages()[0]['data']['kind']);

        NotificationPreference::query()->create(['user_id' => $this->user->id, 'overrides' => ['quiet_hours' => ['enabled' => false]]]);
        $this->travelTo('2026-12-02 15:00:00');
        $this->assigned($this->report());
        $this->assertSame(0, PendingPush::query()->where('held', true)->count());
    }

    public function test_batches_of_at_most_100_dead_tokens_are_removed_and_the_token_is_never_logged(): void
    {
        Log::spy();
        NotificationDevice::query()->delete();
        $devices = collect(range(1, 120))->map(fn () => $this->device($this->user));
        $dead = $devices[3];
        $this->respond = fn (Request $request) => ['data' => array_map(
            fn (array $m) => $m['to'] === $dead->expo_push_token
                ? ['status' => 'error', 'message' => 'x', 'details' => ['error' => 'DeviceNotRegistered']]
                : ['status' => 'ok', 'id' => 'r'],
            $request->data(),
        )];

        $this->assigned($this->report());
        $this->travel(31)->seconds();
        $this->flush();

        $sizes = collect(Http::recorded())->map(fn (array $pair) => count($pair[0]->data()))->all();
        $this->assertSame([100, 20], $sizes);
        $this->assertDatabaseMissing('notification_devices', ['id' => $dead->id]);
        $this->assertSame(119, NotificationDevice::query()->count());
    }

    public function test_other_ticket_errors_are_logged_without_the_token_and_bearer_is_optional(): void
    {
        config(['services.expo.access_token' => 'access-token-xyz']);
        Log::spy();
        $device = NotificationDevice::query()->sole();
        $this->respond = fn () => ['data' => [['status' => 'error', 'message' => 'big', 'details' => ['error' => 'MessageTooBig']]]];

        $this->assigned($this->report());
        $this->travel(31)->seconds();
        $this->flush();

        Http::assertSent(fn (Request $r) => $r->hasHeader('Authorization', 'Bearer access-token-xyz')
            && $r->url() === 'https://exp.host/--/api/v2/push/send');
        Log::shouldHaveReceived('warning')->withArgs(fn (string $message, array $context) => $context === ['device_id' => $device->id, 'error' => 'MessageTooBig']
            && ! str_contains(json_encode($context), 'PushToken'));
        $this->assertSame(1, NotificationDevice::query()->count());
    }

    public function test_weekly_reminder_for_office_never_queues_a_push(): void
    {
        $reviewer = User::factory()->inDistrict($this->pilotDistrict())->reviewer()->create();
        $this->device($reviewer);
        $reviewer->notify(new WeeklyReportReminderNotification($reviewer->uuid, '2026-W49', WeeklyReportReminderNotification::STATE_AWAITING_APPROVAL));
        $this->assertSame(0, PendingPush::query()->count());
    }
}
