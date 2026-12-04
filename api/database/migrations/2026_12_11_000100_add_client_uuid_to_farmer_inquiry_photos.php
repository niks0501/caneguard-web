<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Optional phone-minted key for a Check Again photo, so a resend after a
     * lost reply answers with the saved photo instead of storing it twice.
     * Photos sent with the request itself, or without a key, stay NULL.
     */
    public function up(): void
    {
        Schema::table('farmer_inquiry_photos', function (Blueprint $table): void {
            $table->uuid('client_uuid')->nullable()->after('farmer_inquiry_id');
            $table->unique(['farmer_inquiry_id', 'client_uuid']);
        });
    }

    public function down(): void
    {
        Schema::table('farmer_inquiry_photos', function (Blueprint $table): void {
            $table->dropUnique(['farmer_inquiry_id', 'client_uuid']);
            $table->dropColumn('client_uuid');
        });
    }
};
