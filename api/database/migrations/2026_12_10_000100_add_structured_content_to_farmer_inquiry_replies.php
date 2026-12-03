<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('farmer_inquiry_replies', function (Blueprint $table): void {
            // Frozen advisory wording and the officer's own note, kept apart so
            // neither can erase the other. `body` stays the combined text that
            // older mobile builds render.
            $table->text('advisory_content_snapshot')->nullable()->after('advisory_title');
            $table->text('officer_note')->nullable()->after('advisory_content_snapshot');
        });
    }

    public function down(): void
    {
        Schema::table('farmer_inquiry_replies', function (Blueprint $table): void {
            $table->dropColumn(['advisory_content_snapshot', 'officer_note']);
        });
    }
};
