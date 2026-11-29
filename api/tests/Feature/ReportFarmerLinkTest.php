<?php

namespace Tests\Feature;

use App\Actions\Reports\FarmerLinkRefused;
use App\Actions\Reports\LinkReportFarmer;
use App\Actions\Reports\UnlinkReportFarmer;
use App\Models\Report;
use App\Models\ReportFarmer;
use App\Models\ReportReviewEvent;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ReportFarmerLinkTest extends TestCase
{
    use RefreshDatabase;

    private function farmer(array $attributes = []): User
    {
        return User::factory()->farmer()->create(array_merge(['barangay' => 'Aga'], $attributes));
    }

    private function report(): Report
    {
        return Report::factory()->create(['barangay' => 'Aga']);
    }

    public function test_one_row_per_report_and_farmer(): void
    {
        $link = ReportFarmer::factory()->create();

        $this->assertNotEmpty($link->uuid);
        $this->assertTrue($link->isActive());
        $this->assertSame($link->uuid, ReportFarmer::query()->active()->firstOrFail()->uuid);

        $this->expectException(QueryException::class);
        ReportFarmer::factory()->create([
            'report_id' => $link->report_id,
            'farmer_user_id' => $link->farmer_user_id,
        ]);
    }

    public function test_relations_expose_active_and_unlinked_farmers(): void
    {
        $report = $this->report();
        ReportFarmer::factory()->create(['report_id' => $report->id, 'farmer_user_id' => $this->farmer()->id]);
        ReportFarmer::factory()->unlinked()->create(['report_id' => $report->id, 'farmer_user_id' => $this->farmer()->id]);

        $this->assertCount(2, $report->farmerLinks);
        $this->assertCount(1, $report->activeFarmerLinks);
        $this->assertSame(1, $report->activeFarmerLinks->first()->farmer->farmerCaseLinks()->count());
    }

    public function test_link_creates_the_row_and_records_an_audit_event(): void
    {
        $actor = User::factory()->reviewer()->create();
        $report = $this->report();
        $farmer = $this->farmer();

        $result = app(LinkReportFarmer::class)->handle($actor, $report, $farmer);

        $this->assertTrue($result['changed']);
        $this->assertSame([], $result['warnings']);
        $this->assertSame(ReportFarmer::METHOD_OFFICE_LINKED, $result['link']->method);
        $this->assertSame($actor->id, $result['link']->linked_by_id);
        $event = ReportReviewEvent::query()->where('report_id', $report->id)->sole();
        $this->assertSame('farmer_linked', $event->action_taken);
        $this->assertSame($actor->id, $event->actor_id);
        $this->assertStringContainsString($farmer->name, (string) $event->notes);
    }

    public function test_link_is_idempotent_and_records_one_event(): void
    {
        $actor = User::factory()->reviewer()->create();
        $report = $this->report();
        $farmer = $this->farmer();

        $first = app(LinkReportFarmer::class)->handle($actor, $report, $farmer);
        $second = app(LinkReportFarmer::class)->handle($actor, $report, $farmer);

        $this->assertTrue($first['changed']);
        $this->assertFalse($second['changed']);
        $this->assertSame($first['link']->uuid, $second['link']->uuid);
        $this->assertSame(1, ReportFarmer::query()->count());
        $this->assertSame(1, ReportReviewEvent::query()->count());
    }

    public function test_unlink_keeps_the_row_and_records_the_reason(): void
    {
        $actor = User::factory()->reviewer()->create();
        $report = $this->report();
        $farmer = $this->farmer();
        app(LinkReportFarmer::class)->handle($actor, $report, $farmer);

        $result = app(UnlinkReportFarmer::class)->handle($actor, $report, $farmer, 'Wrong person');

        $this->assertTrue($result['changed']);
        $link = ReportFarmer::query()->sole();
        $this->assertSame(ReportFarmer::STATE_UNLINKED, $link->state);
        $this->assertSame('Wrong person', $link->unlink_reason);
        $this->assertSame($actor->id, $link->unlinked_by_id);
        $this->assertNotNull($link->unlinked_at);
        $this->assertSame(
            ['farmer_unlinked', 'farmer_linked'],
            ReportReviewEvent::query()->orderByDesc('id')->pluck('action_taken')->all(),
        );
    }

    public function test_unlink_is_idempotent_and_ignores_a_farmer_who_was_never_linked(): void
    {
        $actor = User::factory()->reviewer()->create();
        $report = $this->report();
        $farmer = $this->farmer();

        $this->assertFalse(app(UnlinkReportFarmer::class)->handle($actor, $report, $farmer, 'Never linked')['changed']);

        app(LinkReportFarmer::class)->handle($actor, $report, $farmer);
        app(UnlinkReportFarmer::class)->handle($actor, $report, $farmer, 'First reason');
        $again = app(UnlinkReportFarmer::class)->handle($actor, $report, $farmer, 'Second reason');

        $this->assertFalse($again['changed']);
        $this->assertSame('First reason', ReportFarmer::query()->sole()->unlink_reason);
        $this->assertSame(2, ReportReviewEvent::query()->count());
    }

    public function test_unlink_requires_a_reason_of_at_most_200_characters(): void
    {
        $actor = User::factory()->reviewer()->create();
        $report = $this->report();
        $farmer = $this->farmer();
        app(LinkReportFarmer::class)->handle($actor, $report, $farmer);

        foreach (['', '   ', str_repeat('a', 201)] as $reason) {
            try {
                app(UnlinkReportFarmer::class)->handle($actor, $report, $farmer, $reason);
                $this->fail('A bad reason must be refused.');
            } catch (\InvalidArgumentException) {
                $this->assertTrue(ReportFarmer::query()->sole()->isActive());
            }
        }

        app(UnlinkReportFarmer::class)->handle($actor, $report, $farmer, str_repeat('a', 200));
        $this->assertFalse(ReportFarmer::query()->sole()->isActive());
    }

    public function test_relink_reactivates_the_same_row_and_clears_the_unlink_fields(): void
    {
        $first = User::factory()->reviewer()->create();
        $second = User::factory()->admin()->create();
        $report = $this->report();
        $farmer = $this->farmer();

        $original = app(LinkReportFarmer::class)->handle($first, $report, $farmer)['link'];
        app(UnlinkReportFarmer::class)->handle($first, $report, $farmer, 'Wrong person');
        $result = app(LinkReportFarmer::class)->handle($second, $report, $farmer);

        $this->assertTrue($result['changed']);
        $this->assertSame($original->uuid, $result['link']->uuid);
        $this->assertSame(1, ReportFarmer::query()->count());
        $link = ReportFarmer::query()->sole();
        $this->assertTrue($link->isActive());
        $this->assertSame($second->id, $link->linked_by_id);
        $this->assertNull($link->unlinked_at);
        $this->assertNull($link->unlinked_by_id);
        $this->assertNull($link->unlink_reason);
    }

    public function test_two_farmers_can_share_one_case(): void
    {
        $actor = User::factory()->reviewer()->create();
        $report = $this->report();

        app(LinkReportFarmer::class)->handle($actor, $report, $this->farmer());
        app(LinkReportFarmer::class)->handle($actor, $report, $this->farmer());

        $this->assertCount(2, $report->activeFarmerLinks()->get());
    }

    public function test_ineligible_accounts_are_refused_with_a_code(): void
    {
        $actor = User::factory()->reviewer()->create();
        $report = $this->report();
        $cases = [
            FarmerLinkRefused::NOT_A_FARMER => User::factory()->fieldReporter()->create(),
            FarmerLinkRefused::FARMER_DISABLED => $this->farmer(['is_active' => false]),
            FarmerLinkRefused::FARMER_UNVERIFIED => User::factory()->farmer()->unverified()->create(),
        ];

        foreach ($cases as $code => $account) {
            try {
                app(LinkReportFarmer::class)->handle($actor, $report, $account);
                $this->fail("{$code} must be refused.");
            } catch (FarmerLinkRefused $refused) {
                $this->assertSame($code, $refused->reasonCode);
                $this->assertSame(422, $refused->status);
            }
        }
        $this->assertSame(0, ReportFarmer::query()->count());
        $this->assertSame(0, ReportReviewEvent::query()->count());
    }

    public function test_barangay_mismatch_is_a_warning_not_an_error(): void
    {
        $actor = User::factory()->reviewer()->create();
        $report = $this->report();

        $mismatch = app(LinkReportFarmer::class)->handle($actor, $report, $this->farmer(['barangay' => 'Bilaran']));
        $unset = app(LinkReportFarmer::class)->handle($actor, $report, $this->farmer(['barangay' => null]));
        $match = app(LinkReportFarmer::class)->handle($actor, $report, $this->farmer(['barangay' => ' aga ']));

        $this->assertSame('BARANGAY_MISMATCH', $mismatch['warnings'][0]['code']);
        $this->assertSame('BARANGAY_MISMATCH', $unset['warnings'][0]['code']);
        $this->assertSame([], $match['warnings']);
        $this->assertSame(3, ReportFarmer::query()->count());
    }
}
