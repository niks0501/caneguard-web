<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('district_reporting_settings', function (Blueprint $table): void {
            // Null means the office has not set the target: review falls back to
            // the system default, and the unassigned wait has no target at all.
            $table->unsignedSmallInteger('review_target_days')->nullable();
            $table->unsignedSmallInteger('unassigned_target_days')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('district_reporting_settings', function (Blueprint $table): void {
            $table->dropColumn(['review_target_days', 'unassigned_target_days']);
        });
    }
};
