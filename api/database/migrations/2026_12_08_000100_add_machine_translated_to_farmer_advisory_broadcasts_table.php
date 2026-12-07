<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('farmer_advisory_broadcasts', function (Blueprint $table): void {
            $table->string('machine_translated', 10)->nullable()->after('body_en');
        });
    }

    public function down(): void
    {
        Schema::table('farmer_advisory_broadcasts', function (Blueprint $table): void {
            $table->dropColumn('machine_translated');
        });
    }
};
