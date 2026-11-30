<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * What the farmer told the inspector the plot usually fills (optional, additive), and the
     * reference set version the phone showed when it asked. Both are null for older phones.
     */
    public function up(): void
    {
        Schema::table('field_surveys', function (Blueprint $table): void {
            $table->unsignedSmallInteger('farmer_reported_truckloads')->nullable()->after('affected_area_waypoints');
            $table->unsignedInteger('cane_reference_version')->nullable()->after('farmer_reported_truckloads');
        });
    }

    public function down(): void
    {
        Schema::table('field_surveys', function (Blueprint $table): void {
            $table->dropColumn(['farmer_reported_truckloads', 'cane_reference_version']);
        });
    }
};
