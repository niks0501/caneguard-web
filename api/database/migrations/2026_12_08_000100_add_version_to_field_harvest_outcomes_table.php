<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * `version` counts the writes to a harvest row (existing rows backfill to 1; each correction
     * adds 1) so a correction can be refused when the writer saw an older row.
     * `create_request_id` is the client's idempotency key of the POST that created the row, so a
     * replayed create is recognised even after the row was corrected.
     */
    public function up(): void
    {
        Schema::table('field_harvest_outcomes', function (Blueprint $table): void {
            $table->unsignedInteger('version')->default(1)->after('crop_year');
            $table->string('create_request_id', 64)->nullable()->after('recorded_at');
        });
    }

    public function down(): void
    {
        Schema::table('field_harvest_outcomes', function (Blueprint $table): void {
            $table->dropColumn(['version', 'create_request_id']);
        });
    }
};
