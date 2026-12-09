<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('farmer_inquiry_followups', function (Blueprint $table): void {
            $table->id();
            $table->uuid()->unique();
            $table->foreignId('farmer_inquiry_id')->constrained('farmer_inquiries')->cascadeOnDelete();
            $table->uuid('ask_key');
            $table->string('requested', 16);
            $table->string('prompt', 1000);
            $table->timestamp('withdrawn_at')->nullable();
            $table->timestamp('answered_at')->nullable();
            $table->uuid('answer_key')->nullable();
            $table->string('answer', 500)->nullable();
            $table->string('photo_path')->nullable();
            $table->string('photo_mime_type', 40)->nullable();
            $table->unsignedInteger('photo_size_bytes')->nullable();
            $table->timestamps();
            $table->unique(['farmer_inquiry_id', 'ask_key']);
            $table->unique(['farmer_inquiry_id', 'answer_key']);
            $table->index(['farmer_inquiry_id', 'id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('farmer_inquiry_followups');
    }
};
