<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Per-field result of the phone's answer, frozen when it is accepted so a
     * replayed receipt returns the same outcome and office values.
     */
    public function up(): void
    {
        if (Schema::hasColumn('report_detail_requests', 'answer_outcomes')) {
            return;
        }

        Schema::table('report_detail_requests', function (Blueprint $table): void {
            $table->json('answer_outcomes')->nullable()->after('ignored_fields');
        });
    }

    public function down(): void
    {
        if (Schema::hasColumn('report_detail_requests', 'answer_outcomes')) {
            Schema::table('report_detail_requests', function (Blueprint $table): void {
                $table->dropColumn('answer_outcomes');
            });
        }
    }
};
