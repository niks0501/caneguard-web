<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * What a field actually yielded at harvest. One row per field (survey lineage root) per
     * SRA crop year (September to August), so two cases on one field share one harvest and a
     * second recording corrects the row instead of adding one.
     *
     * `truckload_t` is the truckload value in force when the harvest was recorded. A later
     * reference change never alters a recorded harvest. `plot_units` and `affected_units`
     * (integer m2) snapshot the field as it was measured then, so a yield per hectare and the
     * "no affected area found" split stay stable.
     */
    public function up(): void
    {
        Schema::create('field_harvest_outcomes', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('lineage_root_id')->constrained('field_surveys')->restrictOnDelete();
            $table->unsignedSmallInteger('crop_year');
            $table->decimal('harvested_tonnes', 12, 4);
            $table->string('entered_unit', 12);
            $table->decimal('entered_amount', 12, 4);
            $table->decimal('truckload_t', 8, 4)->nullable();
            $table->date('harvest_date');
            $table->string('source', 20);
            $table->string('note', 500)->nullable();
            $table->unsignedBigInteger('plot_units')->nullable();
            $table->unsignedBigInteger('affected_units')->nullable();
            $table->foreignId('recorded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->dateTime('recorded_at', 3);

            $table->unique(['lineage_root_id', 'crop_year']);
            $table->index(['crop_year', 'source']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('field_harvest_outcomes');
    }
};
