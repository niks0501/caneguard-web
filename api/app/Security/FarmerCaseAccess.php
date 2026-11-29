<?php

namespace App\Security;

use App\Models\Report;
use App\Models\ReportFarmer;
use App\Models\User;
use App\Support\FarmerAccess;
use Illuminate\Database\Eloquent\Builder;

/**
 * The only way a farmer is allowed near a case, and only to be told about it:
 * the office linked them to it (an active `report_farmers` row), they are an
 * enabled farmer with a verified email, and the notification switch is on.
 *
 * Deliberately separate from {@see DistrictAccess::allows()} and
 * {@see DistrictAccess::report()}. Those are the inspector and office ceiling used
 * by many write paths; a farmer must never pass through them.
 */
final class FarmerCaseAccess
{
    /** The only events a farmer may ever receive, so a future event type never reaches a farmer by accident. */
    public const EVENT_TYPES = ['advisory_available', 'office_review_completed'];

    public static function isEligibleFarmer(?User $user): bool
    {
        return $user instanceof User
            && $user->role === User::ROLE_FARMER
            && (bool) $user->is_active
            && $user->hasVerifiedEmail();
    }

    /** Switch on, eligible farmer and an active link to this case. Read live, so an unlink takes effect at once. */
    public static function allows(?User $user, Report $report): bool
    {
        return FarmerAccess::notificationsEnabled()
            && self::isEligibleFarmer($user)
            && ReportFarmer::query()
                ->where('report_id', $report->getKey())
                ->where('farmer_user_id', $user->getKey())
                ->where('state', ReportFarmer::STATE_ACTIVE)
                ->exists();
    }

    public static function allowsEvent(?User $user, Report $report, ?string $eventType): bool
    {
        return in_array($eventType, self::EVENT_TYPES, true) && self::allows($user, $report);
    }

    /** Report uuids this farmer is linked to right now, as a subquery for notification scoping. */
    public static function linkedReportUuids(User $user): Builder
    {
        return Report::query()
            ->select('reports.uuid')
            ->whereIn('reports.id', ReportFarmer::query()
                ->select('report_id')
                ->where('farmer_user_id', $user->getKey())
                ->where('state', ReportFarmer::STATE_ACTIVE));
    }

    /** May this user call the mobile notification routes: an inspector, or a farmer holding the ability? */
    public static function mayUseNotificationFeed(?User $user): bool
    {
        if ($user?->role === User::ROLE_FIELD_REPORTER) {
            return true;
        }

        return FarmerAccess::notificationsEnabled()
            && self::isEligibleFarmer($user)
            && $user->tokenCan(FarmerAccess::NOTIFICATION);
    }
}
