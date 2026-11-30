<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Sourced reference values behind the cane yield and exposure estimate.
     *
     * Append-only: an edit never updates a row. It writes a whole new `set_version`
     * (changed keys plus every unchanged key copied verbatim), so any past set can
     * be rebuilt exactly and sealed weekly reports can keep the set they used.
     * The derived pesos-per-tonne rate is calculated from these rows, never stored.
     */
    public function up(): void
    {
        Schema::create('cane_reference_values', function (Blueprint $table): void {
            $table->id();
            $table->unsignedInteger('set_version');
            $table->string('key', 48);
            $table->decimal('value', 16, 4);
            $table->decimal('value_high', 16, 4)->nullable();
            $table->string('unit', 24);
            $table->string('source_kind', 24);
            $table->string('citation', 500);
            $table->string('source_url', 500)->nullable();
            $table->unsignedSmallInteger('source_year');
            $table->string('location', 120)->nullable();
            $table->string('sample_note', 200)->nullable();
            $table->foreignId('recorded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->dateTime('recorded_at', 3);

            $table->unique(['set_version', 'key']);
            $table->index('key');
        });

        $seededAt = now()->utc();
        $interview = ['source_kind' => 'stakeholder_interview', 'source_year' => 2026, 'location' => null,
            'citation' => 'Local farmer interview (stakeholder), 2026', 'source_url' => null, 'sample_note' => '1 farmer'];
        $rows = [
            ['key' => 'reference_yield_t_per_ha', 'value' => 40, 'value_high' => null, 'unit' => 't/ha', ...$interview],
            ['key' => 'truckload_t', 'value' => 12, 'value_high' => null, 'unit' => 't', ...$interview],
            ['key' => 'truck_payment_php', 'value' => 32000, 'value_high' => 40000, 'unit' => 'PHP/truck', ...$interview,
                'sample_note' => '1 farmer; varies with sugar recovery'],
            ['key' => 'production_cost_php_per_ha', 'value' => '58953.84', 'value_high' => null, 'unit' => 'PHP/ha',
                'source_kind' => 'peer_reviewed', 'source_year' => 2022, 'location' => 'Balayan, Batangas',
                'citation' => 'Fernandez et al. (2022), Balayan, Batangas. doi:10.11648/j.ijae.20220705.16',
                'source_url' => 'https://doi.org/10.11648/j.ijae.20220705.16',
                'sample_note' => 'Page or table number not yet recorded; confirm against the paper'],
        ];
        DB::table('cane_reference_values')->insert(array_map(
            fn (array $row): array => [...$row, 'set_version' => 1, 'recorded_by' => null, 'recorded_at' => $seededAt],
            $rows,
        ));
    }

    public function down(): void
    {
        Schema::dropIfExists('cane_reference_values');
    }
};
