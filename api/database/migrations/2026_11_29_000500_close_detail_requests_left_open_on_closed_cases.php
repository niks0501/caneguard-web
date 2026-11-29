<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Repair: before every close path closed its request, a case closed as a
     * duplicate could keep an open detail request. Idempotent (a second run
     * finds nothing open) and silent (no notifications). Subquery form so the
     * same statement runs on SQLite and MySQL.
     */
    public function up(): void
    {
        $now = now()->utc();

        DB::table('report_detail_requests')
            ->where('status', 'open')
            ->whereIn('report_id', DB::table('reports')->where('case_state', 'closed')->select('id'))
            ->eachById(function (object $request) use ($now): void {
                $reviewedAt = DB::table('reports')->where('id', $request->report_id)->value('reviewed_at');

                DB::table('report_detail_requests')
                    ->where('id', $request->id)
                    ->where('status', 'open')
                    ->update([
                        'status' => 'closed_with_case',
                        'closed_at' => $reviewedAt ?? $now,
                        'updated_at' => $now,
                    ]);
            });
    }

    public function down(): void
    {
        // Data repair; nothing to undo.
    }
};
