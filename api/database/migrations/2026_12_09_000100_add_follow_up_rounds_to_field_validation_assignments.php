<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Field validation evolves from one visit per case to sequential rounds.
 *
 * Every existing row becomes round 1 (initial_validation) through the column
 * defaults. "At most one active round per report" is enforced by the review,
 * round and completion actions under the report row lock; the composite unique
 * index below only guarantees a round number is never reused.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('field_validation_assignments', function (Blueprint $table): void {
            $table->unsignedSmallInteger('round_number')->default(1)->after('report_id');
            $table->string('purpose', 24)->default('initial_validation')->after('round_number');
            $table->foreignId('triggered_by_review_event_id')
                ->nullable()
                ->after('assigned_by_id')
                // Explicit name: the generated one exceeds MySQL's 64 character limit.
                ->constrained('report_review_events', indexName: 'fva_triggered_by_review_event_foreign')
                ->nullOnDelete();
            $table->dateTime('closed_at', precision: 3)->nullable()->after('activated_at');
            $table->string('closed_reason', 24)->nullable()->after('closed_at');
        });

        // The composite index also serves the report_id foreign key, so the
        // single-column unique index can go without leaving the key unindexed.
        Schema::table('field_validation_assignments', function (Blueprint $table): void {
            $table->unique(['report_id', 'round_number'], 'field_validation_assignments_report_round_unique');
        });
        Schema::table('field_validation_assignments', function (Blueprint $table): void {
            $table->dropUnique(['report_id']);
        });
    }

    public function down(): void
    {
        $multiRound = DB::table('field_validation_assignments')
            ->select('report_id')
            ->groupBy('report_id')
            ->havingRaw('COUNT(*) > 1')
            ->exists();
        if ($multiRound) {
            throw new RuntimeException(
                'Cannot restore one visit per case while a case holds several follow-up rounds.',
            );
        }

        Schema::table('field_validation_assignments', function (Blueprint $table): void {
            $table->unique('report_id');
        });
        Schema::table('field_validation_assignments', function (Blueprint $table): void {
            $table->dropUnique('field_validation_assignments_report_round_unique');
        });
        Schema::table('field_validation_assignments', function (Blueprint $table): void {
            // MySQL needs the explicitly named constraint dropped; SQLite rebuilds the table.
            if (DB::getDriverName() === 'sqlite') {
                $table->dropConstrainedForeignId('triggered_by_review_event_id');
            } else {
                $table->dropForeign('fva_triggered_by_review_event_foreign');
                $table->dropColumn('triggered_by_review_event_id');
            }
            $table->dropColumn(['round_number', 'purpose', 'closed_at', 'closed_reason']);
        });
    }
};
