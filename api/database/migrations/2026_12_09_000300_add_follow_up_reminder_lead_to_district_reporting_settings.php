<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('district_reporting_settings', function (Blueprint $table): void {
            // The value and unit are what the admin typed; the hours are the
            // canonical lead the scheduler uses. Null means the 24 hour default.
            $table->unsignedSmallInteger('follow_up_reminder_lead_value')->nullable();
            $table->string('follow_up_reminder_lead_unit', 8)->nullable();
            $table->unsignedSmallInteger('follow_up_reminder_lead_hours')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('district_reporting_settings', function (Blueprint $table): void {
            $table->dropColumn([
                'follow_up_reminder_lead_value',
                'follow_up_reminder_lead_unit',
                'follow_up_reminder_lead_hours',
            ]);
        });
    }
};
