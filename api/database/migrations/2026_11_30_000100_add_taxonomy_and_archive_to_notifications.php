<?php

use App\Notifications\NotificationTaxonomy;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('notifications', function (Blueprint $table) {
            $table->string('category', 24)->nullable()->index();
            $table->string('priority', 16)->nullable()->index();
            $table->string('group_key', 120)->nullable()->index();
            $table->timestamp('archived_at')->nullable()->index();
            $table->index(
                ['notifiable_type', 'notifiable_id', 'archived_at', 'created_at'],
                'notifications_notifiable_archived_created_index',
            );
        });

        $this->backfill();
    }

    /** Safe to re-run: only rows still missing a value are touched. */
    public function backfill(): void
    {
        // Chunked by primary key so a large table is never loaded at once and
        // a re-run only touches rows that still lack a value.
        DB::table('notifications')
            ->where(function ($missing): void {
                $missing->whereNull('category')
                    ->orWhereNull('priority')
                    ->orWhereNull('group_key');
            })
            ->chunkById(500, function ($rows): void {
                foreach ($rows as $row) {
                    $data = json_decode((string) $row->data, true);
                    $data = is_array($data) ? $data : [];
                    $eventType = is_string($data['event_type'] ?? null) ? $data['event_type'] : null;
                    $caseUuid = is_string($data['report_uuid'] ?? null) ? $data['report_uuid'] : null;
                    $taxonomy = NotificationTaxonomy::classify($eventType);

                    DB::table('notifications')->where('id', $row->id)->update([
                        'category' => $row->category ?? $taxonomy['category'],
                        'priority' => $row->priority ?? $taxonomy['priority'],
                        'group_key' => $row->group_key ?? NotificationTaxonomy::groupKey($eventType, $caseUuid),
                    ]);
                }
            }, 'id');
    }

    public function down(): void
    {
        Schema::table('notifications', function (Blueprint $table) {
            $table->dropIndex('notifications_notifiable_archived_created_index');
            $table->dropColumn(['category', 'priority', 'group_key', 'archived_at']);
        });
    }
};
