<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Office requests for optional details the reporter skipped (variety, crop
     * age, cane class). "At most one open request per report" is enforced in
     * the application under a report row lock, not by an index: MySQL has no
     * partial unique indexes and the same code must run on SQLite and MySQL.
     */
    public function up(): void
    {
        if (Schema::hasTable('report_detail_requests')) {
            return;
        }

        Schema::create('report_detail_requests', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('report_id')
                ->constrained('reports')
                ->cascadeOnDelete();
            $table->foreignId('requested_by_id')
                ->constrained('users')
                ->restrictOnDelete();
            $table->json('fields');
            $table->string('message', 500)->nullable();
            $table->string('status', 24)->default('open');
            $table->json('answers')->nullable();
            $table->json('ignored_fields')->nullable();
            $table->uuid('response_client_uuid')->nullable()->unique();
            $table->foreignId('answered_by_id')
                ->nullable()
                ->constrained('users')
                ->restrictOnDelete();
            $table->timestamp('requested_at', precision: 3);
            $table->timestamp('answered_at', precision: 3)->nullable();
            $table->timestamp('closed_at', precision: 3)->nullable();
            $table->timestamps();

            $table->index(['report_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('report_detail_requests');
    }
};
