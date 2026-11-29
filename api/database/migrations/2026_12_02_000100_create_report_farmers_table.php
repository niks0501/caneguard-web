<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Which registered farmers an office reviewer has connected to a case.
     * A join table, not a column on `reports`: a farm can have an owner and a
     * tenant, and the link has its own lifecycle and audit. The row is never
     * deleted: unlinking flips `state`, and re-linking reactivates the same row.
     * `reports.farmer_or_farm_owner_name` stays the inspector's typed evidence.
     */
    public function up(): void
    {
        Schema::create('report_farmers', function (Blueprint $table): void {
            $table->id();
            $table->uuid()->unique();
            $table->foreignId('report_id')->constrained('reports')->cascadeOnDelete();
            $table->foreignId('farmer_user_id')->constrained('users')->restrictOnDelete();
            $table->string('method', 24);
            $table->string('state', 16)->default('active');
            $table->foreignId('linked_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->dateTime('linked_at', 3);
            $table->foreignId('unlinked_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->dateTime('unlinked_at', 3)->nullable();
            $table->string('unlink_reason', 200)->nullable();
            $table->timestamps(3);

            $table->unique(['report_id', 'farmer_user_id']);
            $table->index(['farmer_user_id', 'state', 'report_id']);
            $table->index(['report_id', 'state']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('report_farmers');
    }
};
