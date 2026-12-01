<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Each review event freezes the advisory wording it sent, so a second advisory
 * never rewrites what an earlier round delivered.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('report_review_events', function (Blueprint $table): void {
            $table->foreignId('advisory_id')
                ->nullable()
                ->after('notes')
                ->constrained('advisories')
                ->nullOnDelete();
            $table->string('advisory_title_snapshot', 160)->nullable()->after('advisory_id');
            $table->text('advisory_content_snapshot')->nullable()->after('advisory_title_snapshot');
        });
    }

    public function down(): void
    {
        Schema::table('report_review_events', function (Blueprint $table): void {
            $table->dropConstrainedForeignId('advisory_id');
            $table->dropColumn(['advisory_title_snapshot', 'advisory_content_snapshot']);
        });
    }
};
