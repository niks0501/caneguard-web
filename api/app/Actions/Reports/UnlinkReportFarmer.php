<?php

namespace App\Actions\Reports;

use App\Models\Report;
use App\Models\ReportFarmer;
use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * Disconnect a farmer from a case. The row is kept (state = unlinked) so the
 * audit survives and a later re-link reuses it. Idempotent: unlinking a farmer
 * who is not linked changes nothing.
 */
class UnlinkReportFarmer
{
    public const AUDIT_ACTION = 'farmer_unlinked';

    public function __construct(private readonly RecordReportReviewEvent $recordReviewEvent) {}

    /**
     * @return array{link: ?ReportFarmer, changed: bool}
     */
    public function handle(User $actor, Report $report, User $farmer, string $reason): array
    {
        $reason = trim($reason);
        if ($reason === '' || mb_strlen($reason) > ReportFarmer::MAX_UNLINK_REASON) {
            throw new \InvalidArgumentException('An unlink reason of 1 to '.ReportFarmer::MAX_UNLINK_REASON.' characters is required.');
        }

        return DB::transaction(function () use ($actor, $report, $farmer, $reason): array {
            $link = ReportFarmer::query()
                ->where('report_id', $report->getKey())
                ->where('farmer_user_id', $farmer->getKey())
                ->lockForUpdate()
                ->first();

            if ($link === null || ! $link->isActive()) {
                return ['link' => $link, 'changed' => false];
            }

            $now = now()->utc();
            $link->fill([
                'state' => ReportFarmer::STATE_UNLINKED,
                'unlinked_by_id' => $actor->getKey(),
                'unlinked_at' => $now,
                'unlink_reason' => $reason,
            ])->save();

            $this->recordReviewEvent->handle($report, [
                'actor_id' => $actor->getKey(),
                'action_taken' => self::AUDIT_ACTION,
                'notes' => "Unlinked farmer {$farmer->name}. Reason: {$reason}",
                'created_at' => $now,
            ]);

            return ['link' => $link, 'changed' => true];
        });
    }
}
