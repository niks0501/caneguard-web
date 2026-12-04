<?php

namespace Tests\Support;

use Database\Seeders\AdvisorDemoSeeder;
use Database\Seeders\DashboardReportSeeder;
use Database\Seeders\DatabaseSeeder;
use Database\Seeders\DemoAnalyticsSeeder;
use Database\Seeders\OfficeAdvisorySeeder;
use Database\Seeders\ReportSeeder;
use Illuminate\Database\Seeder;

/**
 * Runs the real DatabaseSeeder (demo accounts, pilot district, memberships) but
 * swaps the report/advisory volume seeders for no-ops unless a test names them.
 * Tests that only need demo identities stop paying for hundreds of cases and
 * PNG writes, while the account logic under test stays the production code.
 * Volume claims keep using `$this->seed(DatabaseSeeder::class)` directly.
 */
trait SeedsDemoAccounts
{
    /** @param list<class-string<Seeder>> $keep Child seeders of DatabaseSeeder that must still run. */
    protected function seedDemoAccounts(array $keep = []): void
    {
        $children = [
            OfficeAdvisorySeeder::class,
            ReportSeeder::class,
            AdvisorDemoSeeder::class,
            DashboardReportSeeder::class,
            DemoAnalyticsSeeder::class,
        ];

        foreach (array_diff($children, $keep) as $child) {
            $this->app->bind($child, fn (): Seeder => new class extends Seeder
            {
                public function run(): void {}
            });
        }

        $this->seed(DatabaseSeeder::class);
    }
}
