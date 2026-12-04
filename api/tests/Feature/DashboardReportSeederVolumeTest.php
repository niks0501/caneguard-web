<?php

namespace Tests\Feature;

use App\Models\Report;
use Database\Seeders\DashboardReportSeeder;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\Group;
use Tests\TestCase;

/**
 * phpunit.xml pins the dashboard seeder to a one-month, one-sample volume so
 * every other seeding test stays fast. This suite is the explicit coverage for
 * the default local-demo volume, set through config() overrides.
 */
class DashboardReportSeederVolumeTest extends TestCase
{
    use RefreshDatabase;

    public function test_phpunit_pins_the_slim_dashboard_seed_volume_by_default(): void
    {
        $this->assertSame(1, DashboardReportSeeder::volumeConfiguration()['months_back']);
        $this->assertSame(1, DashboardReportSeeder::volumeConfiguration()['reports_per_barangay_per_condition']);
    }

    #[Group('seeder-volume')]
    public function test_full_demo_volume_seeds_every_month_barangay_and_condition_sample(): void
    {
        Storage::fake('local');
        config([
            'caneguard.demo_users.field_reporter_password' => 'field-test-password',
            'caneguard.demo_users.reviewer_password' => 'reviewer-test-password',
            'caneguard.demo_users.admin_password' => 'admin-test-password',
            'caneguard.pilot_district_code' => 'test-pilot',
            'caneguard.seeders.dashboard.months_back' => 8,
            'caneguard.seeders.dashboard.reports_per_barangay_per_condition' => 2,
        ]);

        $this->seed(DatabaseSeeder::class);

        $volumeReferences = array_values(array_diff(
            DashboardReportSeeder::reportReferences(),
            DashboardReportSeeder::REPORT_REFERENCES,
        ));
        $expected = 8 * count(DashboardReportSeeder::BARANGAY_COORDINATES) * count(Report::v2Labels()) * 2;

        $this->assertCount($expected, $volumeReferences);
        $volumeReports = Report::query()->whereIn('reference_code', $volumeReferences)->get();
        $this->assertCount($expected, $volumeReports);
        $this->assertCount(
            8,
            $volumeReports->groupBy(fn (Report $report): string => $report->submitted_at->utc()->format('Y-m')),
        );
        $this->assertSame(
            array_keys(DashboardReportSeeder::BARANGAY_COORDINATES),
            $volumeReports->pluck('barangay')->unique()->sort()->values()->all(),
        );
        $this->assertEqualsCanonicalizing(
            Report::v2Labels(),
            $volumeReports->pluck('predicted_label')->unique()->values()->all(),
        );
    }
}
