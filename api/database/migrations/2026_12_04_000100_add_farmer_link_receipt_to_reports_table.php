<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * The upload receipt's farmer-link outcome. The v3 upload answers a rejected
     * link with a warning, and a replay of a lost response must carry the same
     * answer, so the outcome is stored with the report it belongs to. Reports
     * accepted before this column existed keep NULL, meaning "not recorded".
     */
    public function up(): void
    {
        if (Schema::hasColumn('reports', 'farmer_link_outcome')) {
            return;
        }

        Schema::table('reports', function (Blueprint $table): void {
            $table->string('farmer_link_outcome', 16)->nullable()->after('field_survey_client_uuid');
            $table->string('farmer_link_reason_code', 32)->nullable()->after('farmer_link_outcome');
            $table->string('farmer_link_message', 500)->nullable()->after('farmer_link_reason_code');
        });
    }

    public function down(): void
    {
        if (! Schema::hasColumn('reports', 'farmer_link_outcome')) {
            return;
        }

        Schema::table('reports', function (Blueprint $table): void {
            $table->dropColumn(['farmer_link_outcome', 'farmer_link_reason_code', 'farmer_link_message']);
        });
    }
};
