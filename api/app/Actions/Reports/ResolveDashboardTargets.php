<?php

namespace App\Actions\Reports;

use App\Security\DistrictAccess;
use Illuminate\Support\Facades\DB;

/**
 * The office's dashboard targets. The review target falls back to the system
 * default; the unassigned-wait target has no default, so it stays null (and the
 * dashboard shows a marked placeholder) until the office sets it.
 */
final class ResolveDashboardTargets
{
    public const DEFAULT_REVIEW_TARGET_DAYS = 3;

    public function __construct(private readonly DistrictAccess $access) {}

    /**
     * @return array{review_days: int, review_days_configured: bool, unassigned_days: int|null}
     */
    public function handle(): array
    {
        $settings = DB::table('district_reporting_settings')
            ->where('district_id', $this->access->pilotId())
            ->first();
        $review = $settings?->review_target_days;
        $unassigned = $settings?->unassigned_target_days;

        return [
            'review_days' => $review === null ? self::DEFAULT_REVIEW_TARGET_DAYS : (int) $review,
            'review_days_configured' => $review !== null,
            'unassigned_days' => $unassigned === null ? null : (int) $unassigned,
        ];
    }
}
