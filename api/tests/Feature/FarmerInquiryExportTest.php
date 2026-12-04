<?php

namespace Tests\Feature;

use App\Models\FarmerInquiry;
use App\Models\FarmerInquiryReply;
use App\Models\SecurityAudit;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class FarmerInquiryExportTest extends TestCase
{
    use RefreshDatabase;

    private function asOffice(User $user): static
    {
        $this->flushHeaders();
        $this->app['auth']->forgetGuards();

        return $this->actingAs($user, 'web');
    }

    private function inquiry(string $name, array $attributes = []): FarmerInquiry
    {
        $farmer = User::factory()->farmer()->create(['name' => $name]);

        return FarmerInquiry::query()->create(array_merge([
            'user_id' => $farmer->id,
            'client_uuid' => (string) Str::uuid(),
            'barangay' => 'Aga',
            'landmark' => 'Tabing sapa',
            'concern' => 'spreading',
            'note' => 'Leaves look spotted',
            'status' => FarmerInquiry::STATUS_NEW,
        ], $attributes));
    }

    /** @return array<int, array<int, string>> */
    private function rows(string $query = ''): array
    {
        $response = $this->asOffice(User::factory()->reviewer()->create())->get('/api/v1/farmer-inquiries/export'.$query);
        $response->assertOk();
        $this->assertStringStartsWith('text/csv', (string) $response->headers->get('Content-Type'));
        $lines = array_filter(explode("\n", $response->streamedContent()), fn ($line) => $line !== '');

        return array_map('str_getcsv', array_values($lines));
    }

    public function test_only_web_staff_can_export(): void
    {
        $this->inquiry('Maria');

        $this->asOffice(User::factory()->fieldReporter()->create())->getJson('/api/v1/farmer-inquiries/export')->assertForbidden();
        $this->asOffice(User::factory()->farmer()->create())->getJson('/api/v1/farmer-inquiries/export')->assertForbidden();
        $this->flushHeaders();
        $this->app['auth']->forgetGuards();
        $this->getJson('/api/v1/farmer-inquiries/export')->assertUnauthorized();
        $this->assertSame(0, SecurityAudit::query()->where('action', SecurityAudit::ACTION_FARMER_REQUESTS_EXPORT)->count());
    }

    public function test_columns_are_limited_to_what_the_page_shows(): void
    {
        $this->inquiry('Maria Santos');
        $rows = $this->rows();

        $this->assertSame(['submitted_at', 'farmer_name', 'barangay', 'landmark', 'concern', 'status', 'notes', 'replied_at', 'reply_summary'], $rows[0]);
        $this->assertSame('Spreading to other leaves', $rows[1][4]);
        $this->assertSame('', $rows[1][8]);
        $this->assertSame('Maria Santos', $rows[1][1]);
        $this->assertSame('Leaves look spotted', $rows[1][6]);
        $this->assertStringNotContainsString('@', implode(',', $rows[1]));
    }

    public function test_every_page_is_exported_not_just_the_first(): void
    {
        foreach (range(1, 30) as $n) {
            $this->inquiry("Farmer {$n}");
        }

        $this->assertCount(31, $this->rows());
    }

    public function test_filters_search_and_sort_are_honoured(): void
    {
        $this->inquiry('Old Waiting', ['created_at' => '2026-01-01 00:00:00']);
        $this->inquiry('Newest Waiting', ['created_at' => '2026-03-01 00:00:00']);
        $this->inquiry('Replied One', ['status' => FarmerInquiry::STATUS_REPLIED, 'created_at' => '2026-02-01 00:00:00']);
        $this->inquiry('Other Place', ['barangay' => 'Balaytigui', 'landmark' => 'Near the mill']);

        $names = fn (string $q) => array_column(array_slice($this->rows($q), 1), 1);

        $this->assertSame(['Old Waiting', 'Newest Waiting', 'Other Place', 'Replied One'], $names(''));
        $this->assertSame(['Other Place', 'Newest Waiting', 'Replied One', 'Old Waiting'], $names('?sort=-created_at'));
        $this->assertSame(['Replied One'], $names('?status=replied'));
        $this->assertSame(['Other Place'], $names('?barangay=Balaytigui'));
        $this->assertSame(['Newest Waiting'], $names('?search=newest'));
        $this->assertSame(['Other Place'], $names('?search=mill'));
        $this->assertSame([], $names('?search=nobody'));
        $this->asOffice(User::factory()->reviewer()->create())->getJson('/api/v1/farmer-inquiries/export?sort=name')->assertUnprocessable();
        $this->asOffice(User::factory()->reviewer()->create())->getJson('/api/v1/farmer-inquiries/export?status=bogus')->assertUnprocessable();
    }

    public function test_cells_that_look_like_formulas_are_escaped(): void
    {
        foreach (['=SUM(A1)', '+1', '-1', '@cmd', "\tTab"] as $i => $payload) {
            $this->inquiry($payload, ['note' => $payload, 'landmark' => $payload, 'created_at' => CarbonImmutable::parse('2026-01-01')->addDays($i)]);
        }

        foreach (array_slice($this->rows(), 1) as $row) {
            $this->assertStringStartsWith("'", $row[1]);
            $this->assertStringStartsWith("'", $row[3]);
            $this->assertStringStartsWith("'", $row[6]);
        }
    }

    public function test_times_are_twelve_hour_asia_manila(): void
    {
        // 2026-03-04 06:05 UTC is 02:05 PM in Manila; 2026-03-04 16:30 UTC is 12:30 AM on the 5th.
        $this->inquiry('Afternoon', ['created_at' => '2026-03-04 06:05:00', 'replied_at' => '2026-03-04 16:30:00', 'status' => FarmerInquiry::STATUS_REPLIED]);
        $row = $this->rows()[1];

        $this->assertSame('2026-03-04 02:05 PM', $row[0]);
        $this->assertSame('2026-03-05 12:30 AM', $row[7]);
    }

    public function test_reply_summary_carries_the_advisory_title_and_note_but_not_the_long_text(): void
    {
        $inquiry = $this->inquiry('Replied', ['status' => FarmerInquiry::STATUS_REPLIED]);
        FarmerInquiryReply::query()->create([
            'farmer_inquiry_id' => $inquiry->id,
            'author_id' => User::factory()->reviewer()->create()->id,
            'kind' => FarmerInquiryReply::KIND_ADVICE,
            'advisory_title' => 'Check the lower leaves',
            'advisory_content_snapshot' => 'A long advisory paragraph that must not be exported.',
            'officer_note' => 'We will visit Friday.',
            'body' => 'A long advisory paragraph that must not be exported.',
        ]);
        $this->inquiry('Unreplied', ['concern' => 'something_new']);

        $rows = collect($this->rows())->skip(1)->keyBy(fn ($row) => $row[1]);

        $this->assertSame('Check the lower leaves - We will visit Friday.', $rows['Replied'][8]);
        $this->assertStringNotContainsString('long advisory', $rows['Replied'][8]);
        $this->assertSame('', $rows['Unreplied'][8]);
        // An unknown concern keeps its stored value instead of disappearing.
        $this->assertSame('something_new', $rows['Unreplied'][4]);
    }

    public function test_each_export_writes_an_audit_event_without_the_search_text(): void
    {
        $this->inquiry('Maria Santos');
        $reviewer = User::factory()->reviewer()->create();
        $this->asOffice($reviewer)->get('/api/v1/farmer-inquiries/export?search=Maria&status=new')->assertOk()->streamedContent();

        $audit = SecurityAudit::query()->where('action', SecurityAudit::ACTION_FARMER_REQUESTS_EXPORT)->sole();
        $this->assertSame($reviewer->id, $audit->actor_id);
        $this->assertSame(SecurityAudit::OUTCOME_SUCCESS, $audit->outcome);
        $this->assertSame(['status' => 'new', 'barangay' => null, 'searched' => true, 'sort' => 'waiting', 'rows' => 1], $audit->metadata);
        $this->assertStringNotContainsString('Maria', json_encode($audit->metadata));
    }

    public function test_exports_are_throttled(): void
    {
        $reviewer = User::factory()->reviewer()->create();
        for ($i = 0; $i < 10; $i++) {
            $this->asOffice($reviewer)->get('/api/v1/farmer-inquiries/export')->assertOk();
        }

        $this->asOffice($reviewer)->getJson('/api/v1/farmer-inquiries/export')->assertTooManyRequests();
        $this->assertSame(10, SecurityAudit::query()->where('action', SecurityAudit::ACTION_FARMER_REQUESTS_EXPORT)->count());
    }
}
