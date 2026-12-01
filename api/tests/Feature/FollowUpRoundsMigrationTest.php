<?php

namespace Tests\Feature;

use Illuminate\Database\QueryException;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use RuntimeException;
use Tests\TestCase;

class FollowUpRoundsMigrationTest extends TestCase
{
    private const CONNECTION = 'follow_up_rounds_migration_sqlite';

    public function test_existing_one_to_one_assignments_become_round_one_and_more_rounds_become_possible(): void
    {
        $originalDefault = config('database.default');
        config([
            'database.default' => self::CONNECTION,
            'database.connections.'.self::CONNECTION => [
                'driver' => 'sqlite',
                'database' => ':memory:',
                'prefix' => '',
                'foreign_key_constraints' => false,
            ],
        ]);
        DB::purge(self::CONNECTION);

        try {
            $schema = Schema::connection(self::CONNECTION);
            foreach (['reports', 'users', 'advisories', 'report_review_events'] as $table) {
                $schema->create($table, function (Blueprint $table): void {
                    $table->id();
                });
            }
            $schema->create('district_reporting_settings', function (Blueprint $table): void {
                $table->id();
                $table->unsignedBigInteger('district_id')->unique();
            });
            // The shape the table had before rounds: one visit per report.
            $schema->create('field_validation_assignments', function (Blueprint $table): void {
                $table->id();
                $table->uuid()->unique();
                $table->unsignedBigInteger('report_id')->unique();
                $table->unsignedBigInteger('assignee_id');
                $table->unsignedBigInteger('assigned_by_id');
                $table->date('target_visit_date')->nullable();
                $table->dateTime('activated_at', precision: 3);
                $table->timestamps(3);
            });
            foreach ([101, 102] as $reportId) {
                DB::table('reports')->insert(['id' => $reportId]);
                DB::table('field_validation_assignments')->insert([
                    'uuid' => "00000000-0000-4000-8000-00000000{$reportId}0",
                    'report_id' => $reportId,
                    'assignee_id' => 7,
                    'assigned_by_id' => 8,
                    'target_visit_date' => '2026-09-02',
                    'activated_at' => '2026-09-01 08:00:00.000',
                    'created_at' => '2026-09-01 08:00:00.000',
                    'updated_at' => '2026-09-01 08:00:00.000',
                ]);
            }
            $before = DB::table('field_validation_assignments')->orderBy('id')->get()->map(fn ($row) => (array) $row)->all();

            $assignments = require database_path('migrations/2026_12_09_000100_add_follow_up_rounds_to_field_validation_assignments.php');
            $snapshots = require database_path('migrations/2026_12_09_000200_add_advisory_snapshot_to_report_review_events.php');
            $settings = require database_path('migrations/2026_12_09_000300_add_follow_up_reminder_lead_to_district_reporting_settings.php');
            $assignments->up();
            $snapshots->up();
            $settings->up();

            // Every legacy row is round 1 of an initial validation, otherwise untouched.
            $after = DB::table('field_validation_assignments')->orderBy('id')->get();
            $this->assertCount(2, $after);
            foreach ($after as $index => $row) {
                $this->assertSame(1, (int) $row->round_number);
                $this->assertSame('initial_validation', $row->purpose);
                $this->assertNull($row->closed_at);
                $this->assertNull($row->closed_reason);
                $this->assertNull($row->triggered_by_review_event_id);
                foreach ($before[$index] as $column => $value) {
                    $this->assertSame($value, $row->{$column}, "{$column} must survive the migration");
                }
            }
            $this->assertTrue($schema->hasColumns('report_review_events', ['advisory_id', 'advisory_title_snapshot', 'advisory_content_snapshot']));
            $this->assertTrue($schema->hasColumns('district_reporting_settings', [
                'follow_up_reminder_lead_value',
                'follow_up_reminder_lead_unit',
                'follow_up_reminder_lead_hours',
            ]));

            // A second round on the same report is now possible; reusing a number is not.
            DB::table('field_validation_assignments')->insert([
                'uuid' => '00000000-0000-4000-8000-000000001012',
                'report_id' => 101,
                'round_number' => 2,
                'purpose' => 'advisory_follow_up',
                'assignee_id' => 9,
                'assigned_by_id' => 8,
                'activated_at' => '2026-09-10 08:00:00.000',
                'created_at' => '2026-09-10 08:00:00.000',
                'updated_at' => '2026-09-10 08:00:00.000',
            ]);
            $this->assertSame(2, DB::table('field_validation_assignments')->where('report_id', 101)->count());
            try {
                DB::table('field_validation_assignments')->insert([
                    'uuid' => '00000000-0000-4000-8000-000000001013',
                    'report_id' => 101,
                    'round_number' => 2,
                    'assignee_id' => 9,
                    'assigned_by_id' => 8,
                    'activated_at' => '2026-09-10 08:00:00.000',
                ]);
                $this->fail('A round number must not repeat on one report.');
            } catch (QueryException) {
                $this->addToAssertionCount(1);
            }

            // Rolling back refuses to lose rounds, and restores one visit per case once none remain.
            try {
                $assignments->down();
                $this->fail('The rollback must refuse while a case holds several rounds.');
            } catch (RuntimeException $exception) {
                $this->assertStringContainsString('several follow-up rounds', $exception->getMessage());
            }
            DB::table('field_validation_assignments')->where('round_number', 2)->delete();
            $assignments->down();
            $this->assertFalse($schema->hasColumn('field_validation_assignments', 'round_number'));
            $this->assertSame(2, DB::table('field_validation_assignments')->count());
        } finally {
            config(['database.default' => $originalDefault]);
            DB::purge(self::CONNECTION);
        }
    }
}
