<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * affected_portion_percent widens from decimal(5,2) to decimal(7,4), the same
     * four-decimal precision as affected_area_hectares. A 1 m2 patch in a 10 ha
     * plot is 0.001%, which decimal(5,2) stored as 0.00 and so read as a
     * measured zero. Widening a decimal never changes a stored value.
     */
    public function up(): void
    {
        Schema::table('reports', function (Blueprint $table): void {
            $table->decimal('affected_portion_percent', 7, 4)->nullable()->change();
        });
    }

    public function down(): void
    {
        // Intentionally a no-op: narrowing back to decimal(5,2) would round small
        // positive patches to 0.00 and lose exactly the evidence this keeps.
    }
};
