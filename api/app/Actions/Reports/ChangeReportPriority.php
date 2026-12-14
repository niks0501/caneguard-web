<?php

namespace App\Actions\Reports;

use App\Models\Report;
use App\Models\User;
use App\Security\DistrictAccess;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class ChangeReportPriority
{
    public function handle(Report $report, User $actor, bool $priority, string $reason, int $expectedVersion): Report
    {
        return DB::transaction(function () use ($report, $actor, $priority, $reason, $expectedVersion): Report {
            $locked = Report::query()->lockForUpdate()->findOrFail($report->getKey());
            $current = User::query()->lockForUpdate()->findOrFail($actor->getKey());
            abort_unless($current->can('review', $locked) && app(DistrictAccess::class)->report($current, $locked), 403);
            abort_if($locked->reviewClaimedByAnother($current), 423);
            abort_unless((int) $locked->lock_version === $expectedVersion, 409);
            if ($locked->case_state !== Report::CASE_STATE_OPEN || $locked->canonical_report_id !== null) {
                throw ValidationException::withMessages(['priority' => 'Only an open original case can be prioritized.']);
            }
            if (self::record($locked, $current, $priority, $reason)) {
                $locked->lock_version++;
                $locked->save();
            }

            return $locked;
        }, attempts: 3);
    }

    /** Caller owns the row lock, transaction and single version bump, including on closure or linkage. */
    public static function record(Report $report, User $actor, bool $priority, string $reason): bool
    {
        $before = $report->priority_at !== null;
        if ($priority === $before) {
            return false;
        }
        $time = now()->utc();
        $report->priority_at = $priority ? $time : null;
        $report->audits()->create([
            'field' => Report::AUDIT_FIELD_PRIORITY,
            'actor_id' => $actor->getKey(),
            'original_value' => $before,
            'corrected_value' => $priority,
            'reason' => $reason,
            'created_at' => $time,
        ]);

        return true;
    }
}
