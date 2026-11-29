<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('notification_devices', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->uuid('installation_id')->unique();
            // Encrypted at rest; the hash lets a token be found without decrypting every row.
            $table->text('expo_push_token');
            $table->char('expo_push_token_hash', 64)->unique();
            $table->string('platform', 8);
            $table->string('app_version', 32)->nullable();
            // The mobile session this phone registered under, so signing that session out removes it.
            $table->string('auth_device_id')->nullable()->index();
            $table->timestamp('last_registered_at');
            $table->timestamps();
        });

        Schema::create('notification_preferences', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->unique()->constrained()->cascadeOnDelete();
            // Only what differs from the role defaults.
            $table->json('overrides');
            $table->timestamps();
        });

        Schema::create('pending_pushes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->uuid('notification_id')->unique();
            $table->boolean('held')->default(false);
            $table->timestamp('release_at')->index();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pending_pushes');
        Schema::dropIfExists('notification_preferences');
        Schema::dropIfExists('notification_devices');
    }
};
