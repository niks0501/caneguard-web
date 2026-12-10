<?php

namespace App\Actions\Notifications;

use App\Models\FarmerInquiry;
use App\Models\Report;
use App\Models\User;
use App\Notifications\FarmerInquiryFollowupNotification;
use App\Notifications\FarmerInquiryReplyNotification;
use App\Notifications\FieldValidationAssignmentReassignedNotification;
use App\Notifications\WeeklyReportReminderNotification;
use App\Security\FarmerCaseAccess;
use App\Support\FarmerAccess;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Relations\Relation;

final class ScopeNotifications
{
    public function handle(Builder|Relation $query, User $user): Builder|Relation
    {
        if ($user->role === User::ROLE_FARMER) {
            return $this->farmer($query, $user);
        }

        $reports = Report::query()->visibleTo($user, false);
        if ($user->role === User::ROLE_FIELD_REPORTER) {
            $reports->where(function (Builder $reports) use ($user): void {
                $reports->where('reporter_id', $user->getKey())
                    ->orWhereHas('fieldValidationAssignments', fn (Builder $assignments) => $assignments->notWithdrawn()->where('assignee_id', $user->getKey()));
            });
        }

        return $query->where(function (Builder $scoped) use ($reports, $user): void {
            $scoped->whereIn('data->report_uuid', $reports->select('reports.uuid'))
                ->orWhere(function (Builder $reassigned) use ($user): void {
                    $reassigned->where('data->event_type', FieldValidationAssignmentReassignedNotification::EVENT_TYPE)
                        ->where('notifiable_type', $user->getMorphClass())
                        ->where('notifiable_id', $user->getKey());
                });
            if (in_array($user->role, User::officeRoles(), true)) {
                $scoped->orWhere('data->event_type', WeeklyReportReminderNotification::EVENT_TYPE);
            }
        });
    }

    /**
     * A farmer sees only their own linked-case events and replies or follow-up
     * asks for requests they currently own. Loss of access removes earlier items
     * from the feed. Nothing is visible while the switch is off.
     */
    private function farmer(Builder|Relation $query, User $user): Builder|Relation
    {
        if (! FarmerAccess::notificationsEnabled() || ! FarmerCaseAccess::isEligibleFarmer($user)) {
            return $query->whereRaw('1 = 0');
        }

        return $query
            ->where('notifiable_type', $user->getMorphClass())
            ->where('notifiable_id', $user->getKey())
            ->where(function (Builder $visible) use ($user): void {
                $visible->where(function (Builder $cases) use ($user): void {
                    $cases->whereIn('data->event_type', FarmerCaseAccess::EVENT_TYPES)
                        ->whereIn('data->report_uuid', FarmerCaseAccess::linkedReportUuids($user));
                })->orWhere(function (Builder $inquiries) use ($user): void {
                    $inquiries->whereIn('data->event_type', [FarmerInquiryReplyNotification::EVENT_TYPE, FarmerInquiryFollowupNotification::EVENT_TYPE])
                        ->whereIn('data->inquiry_uuid', FarmerInquiry::query()->where('user_id', $user->getKey())->select('uuid'));
                });
            });
    }
}
