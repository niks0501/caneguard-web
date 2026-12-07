<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('report_duplicate_dismissals', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('report_a_id')->constrained('reports')->cascadeOnDelete();
            $table->foreignId('report_b_id')->constrained('reports')->cascadeOnDelete();
            $table->foreignId('dismissed_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('dismissed_at');
            $table->foreignId('restored_by_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('restored_at')->nullable();
            $table->text('reason')->nullable();
            $table->unique(['report_a_id', 'report_b_id']);
            $table->index('report_b_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('report_duplicate_dismissals');
    }
};
