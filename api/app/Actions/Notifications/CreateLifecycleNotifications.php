<?php

namespace App\Actions\Notifications;

use App\Models\Advisory;
use App\Models\FieldValidationAssignment;
use App\Models\FieldValidationCompletion;
use App\Models\Report;
use App\Models\ReportDetailRequest;
use App\Models\User;
use App\Notifications\AdvisoryAvailableNotification;
use App\Notifications\CaseAttentionNotification;
use App\Notifications\DetailsReceivedNotification;
use App\Notifications\DetailsRequestedNotification;
use App\Notifications\DetailsRequestWithdrawnNotification;
use App\Notifications\FarmerAdvisoryAvailableNotification;
use App\Notifications\FarmerOfficeReviewCompletedNotification;
use App\Notifications\FieldValidationAssignedNotification;
use App\Notifications\FieldValidationAssignmentChangedNotification;
use App\Notifications\FieldValidationAssignmentReassignedNotification;
use App\Notifications\FieldValidationCompletedNotification;
use App\Notifications\FollowUpDueNotification;
use App\Notifications\FollowUpReminderNotification;
use App\Notifications\OfficeReviewCompletedNotification;
use App\Security\DistrictAccess;
use App\Security\FarmerCaseAccess;
use App\Support\FarmerAccess;
use App\Support\FollowUpReminderSettings;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Notifications\DatabaseNotification;
use Illuminate\Support\Collection;

class CreateLifecycleNotifications
{
    public function __construct(
        private readonly BroadcastCaseAttentionChanged $broadcast,
    ) {}

    public function assignmentCreated(FieldValidationAssignment $assignment): void
    {
        $assignment->loadMissing(['report', 'assignee']);
        $report = $assignment->report;
        $targetVisitDate = $this->targetVisitDate($assignment);

        $this->send(
            $assignment->assignee,
            new FieldValidationAssignedNotification(
                $assignment->assignee->uuid,
                $report->uuid,
                $report->reference_code,
                $assignment->uuid,
                $targetVisitDate,
                $assignment->purpose === FieldValidationAssignment::PURPOSE_ADVISORY_FOLLOW_UP,
            ),
        );
        $this->broadcast->handleOfficeUsers(FieldValidationAssignedNotification::EVENT_TYPE);
    }

    public function assignmentChanged(FieldValidationAssignment $assignment, string $changeKey): void
    {
        $assignment->loadMissing(['report', 'assignee']);
        $report = $assignment->report;
        $targetVisitDate = $this->targetVisitDate($assignment);

        $this->send(
            $assignment->assignee,
            new FieldValidationAssignmentChangedNotification(
                $assignment->assignee->uuid,
                $report->uuid,
                $report->reference_code,
                $assignment->uuid,
                $targetVisitDate,
                $changeKey,
            ),
        );
        $this->broadcast->handleOfficeUsers(FieldValidationAssignmentChangedNotification::EVENT_TYPE);
    }

    public function assignmentReassignedAway(
        FieldValidationAssignment $assignment,
        User $previousAssignee,
        string $changeKey,
        bool $withdrawn = false,
    ): void {
        $assignment->loadMissing(['report']);
        $report = $assignment->report;

        $this->send(
            $previousAssignee,
            new FieldValidationAssignmentReassignedNotification(
                $previousAssignee->uuid,
                $report->uuid,
                $report->reference_code,
                $assignment->uuid,
                $changeKey,
                $withdrawn,
            ),
            // The previous inspector no longer has access to the case; the
            // notice carries only the reference code they already held.
            requireCaseAccess: false,
        );
    }

    public function fieldValidationCompleted(
        FieldValidationAssignment $assignment,
        FieldValidationCompletion $completion,
    ): void {
        $assignment->loadMissing(['report']);
        $report = $assignment->report;

        User::query()
            ->whereIn('role', User::officeRoles())
            ->get()
            ->each(function (User $recipient) use ($assignment, $completion, $report): void {
                $this->send(
                    $recipient,
                    new FieldValidationCompletedNotification(
                        $recipient->uuid,
                        $report->uuid,
                        $report->reference_code,
                        $assignment->uuid,
                        $completion->uuid,
                    ),
                );
                $this->broadcast->handle($recipient, FieldValidationCompletedNotification::EVENT_TYPE);
            });
    }

    public function advisorySelected(Report $report, Advisory $advisory): void
    {
        $report->loadMissing(['reporter']);
        $recipient = $report->reporter;
        if ($recipient !== null && $recipient->role === User::ROLE_FIELD_REPORTER) {
            $notification = new AdvisoryAvailableNotification(
                $recipient->uuid,
                $report->uuid,
                $report->reference_code,
                $advisory,
                (string) $report->lock_version,
                Report::selectionGeneration($report->advisory_selected_at),
            );
            $this->send($recipient, $notification);

            // A database notification and the v3 status snapshot are the two
            // agreed delivery channels. Mark the case delivered only after the
            // durable notification exists; retries remain idempotent by key.
            $report->newQuery()
                ->whereKey($report->getKey())
                ->where('advisory_id', $advisory->getKey())
                ->where('advisory_delivery_state', Report::ADVISORY_DELIVERY_PENDING)
                ->update([
                    'advisory_delivery_state' => Report::ADVISORY_DELIVERY_DELIVERED,
                    'advisory_delivered_at' => now()->utc(),
                ]);
        }

        // Linked farmers hear about it too. Their path never touches
        // advisory_delivery_state: that state means "delivered to the inspector".
        foreach ($this->linkedFarmers($report) as $farmer) {
            $this->send($farmer, new FarmerAdvisoryAvailableNotification(
                $farmer,
                $report->uuid,
                $report->reference_code,
                $advisory,
                (string) $report->lock_version,
            ));
        }
    }

    public function detailsRequested(ReportDetailRequest $request): void
    {
        $this->notifyReporter($request, DetailsRequestedNotification::class);
    }

    public function detailsRequestWithdrawn(ReportDetailRequest $request): void
    {
        $this->notifyReporter($request, DetailsRequestWithdrawnNotification::class);
    }

    /**
     * Tell the requesting reviewer the answer arrived and refresh every
     * office user's attention badge.
     */
    public function detailsReceived(ReportDetailRequest $request): void
    {
        $request->loadMissing(['report', 'requestedBy']);
        $report = $request->report;
        $reviewer = $request->requestedBy;

        if ($reviewer !== null && in_array($reviewer->role, User::officeRoles(), true)) {
            $this->send(
                $reviewer,
                new DetailsReceivedNotification(
                    $reviewer->uuid,
                    $report->uuid,
                    $report->reference_code,
                    $request,
                ),
            );
        }
        $this->broadcast->handleOfficeUsers(DetailsReceivedNotification::EVENT_TYPE);
    }

    /**
     * @param  class-string<CaseAttentionNotification>  $notification
     */
    private function notifyReporter(ReportDetailRequest $request, string $notification): void
    {
        $request->loadMissing(['report.reporter']);
        $report = $request->report;
        $recipient = $report->reporter;
        if ($recipient === null || $recipient->role !== User::ROLE_FIELD_REPORTER) {
            return;
        }

        $this->send(
            $recipient,
            new $notification($recipient->uuid, $report->uuid, $report->reference_code, $request),
        );
    }

    public function officeReviewCompleted(Report $report): void
    {
        // The closure notice reaches the reporter and every inspector who held a
        // round, so a completed Round 1 inspector hears the case was resolved.
        $report->loadMissing(['reporter', 'fieldValidationAssignment', 'fieldValidationAssignments.assignee']);
        // An inspector whose round was withdrawn no longer has case access, so
        // the closure notice must not reach them.
        $heldRounds = $report->fieldValidationAssignments->reject(
            fn ($round): bool => $round->isWithdrawn(),
        );
        $recipients = collect([$report->reporter, ...$heldRounds->pluck('assignee')->all()])
            ->filter(fn (?User $user): bool => $user?->role === User::ROLE_FIELD_REPORTER)
            ->unique(fn (User $user): string => (string) $user->getKey());

        foreach ($recipients as $recipient) {
            $this->send(
                $recipient,
                new OfficeReviewCompletedNotification(
                    $recipient->uuid,
                    $report->uuid,
                    $report->reference_code,
                    $report->fieldValidationAssignment?->uuid,
                    (string) $report->lock_version,
                ),
            );
        }

        foreach ($this->linkedFarmers($report) as $farmer) {
            $this->send($farmer, new FarmerOfficeReviewCompletedNotification(
                $farmer,
                $report->uuid,
                $report->reference_code,
                (string) $report->lock_version,
            ));
        }
        $this->broadcast->handleOfficeUsers(OfficeReviewCompletedNotification::EVENT_TYPE);
    }

    /**
     * Farmers the office has linked to this case right now. A link made after an
     * event never replays it: recipients are read when the event happens.
     *
     * @return Collection<int, User>
     */
    private function linkedFarmers(Report $report): Collection
    {
        if (! FarmerAccess::notificationsEnabled()) {
            return collect();
        }

        return User::query()
            ->whereIn('id', $report->activeFarmerLinks()->select('farmer_user_id'))
            ->get()
            ->filter(fn (User $farmer): bool => FarmerCaseAccess::isEligibleFarmer($farmer))
            ->values();
    }

    /**
     * Derive overdue attention from the assignment target date and current
     * state. Run by the scheduled notifications:derive-follow-up-due command so
     * notification feed reads never write.
     */
    public function ensureFollowUpDueNotifications(): int
    {
        $today = CarbonImmutable::now('Asia/Manila')->startOfDay();
        $created = 0;

        FieldValidationAssignment::query()
            ->whereNotNull('target_visit_date')
            ->whereDate('target_visit_date', '<', $today->toDateString())
            // Only the round still in flight can be overdue; completed and
            // withdrawn rounds are history.
            ->active()
            ->whereHas('report', function ($query): void {
                $query
                    ->where('case_state', Report::CASE_STATE_OPEN)
                    ->where(
                        'field_validation_state',
                        '!=',
                        Report::FIELD_VALIDATION_STATE_COMPLETED,
                    );
            })
            ->with(['report', 'assignee'])
            ->each(function (FieldValidationAssignment $assignment) use (&$created): void {
                $report = $assignment->report;
                $targetVisitDate = $this->targetVisitDate($assignment);
                if ($targetVisitDate === null) {
                    return;
                }

                $recipients = User::query()
                    ->where(function ($query) use ($assignment): void {
                        $query
                            ->whereKey($assignment->assignee_id)
                            ->orWhereIn('role', User::officeRoles());
                    })
                    ->get();

                foreach ($recipients as $recipient) {
                    $notification = new FollowUpDueNotification(
                        $recipient->uuid,
                        $report->uuid,
                        $report->reference_code,
                        $assignment->uuid,
                        $targetVisitDate,
                    );
                    $before = DatabaseNotification::query()
                        ->whereKey($notification->id)
                        ->exists();
                    $this->send($recipient, $notification);
                    if (! $before) {
                        $created++;
                        $this->broadcast->handle($recipient, FollowUpDueNotification::EVENT_TYPE);
                    }
                }
            });

        return $created;
    }

    /**
     * Beat 2 of a follow-up round: remind the assigned inspector, one lead time
     * before 8:00 AM Asia/Manila on the target date, to check whether the
     * advisory worked. Derived from the current target date, so a rescheduled
     * visit is reminded for its new date, and a completed, withdrawn or closed
     * round never is. The deterministic key keeps retries from duplicating.
     */
    public function ensureFollowUpReminderNotifications(): int
    {
        $now = CarbonImmutable::now('Asia/Manila');
        $today = $now->startOfDay();
        $created = 0;
        $leadHoursByDistrict = [];

        FieldValidationAssignment::query()
            ->where('purpose', FieldValidationAssignment::PURPOSE_ADVISORY_FOLLOW_UP)
            ->whereNotNull('target_visit_date')
            // Overdue visits belong to follow_up_due; the longest lead is 7 days
            // before an 8:00 AM trigger, so nothing later than 8 days out is due yet.
            ->whereDate('target_visit_date', '>=', $today->toDateString())
            ->whereDate('target_visit_date', '<=', $today->addDays(8)->toDateString())
            ->active()
            ->whereHas('report', fn ($query) => $query->where('case_state', Report::CASE_STATE_OPEN))
            ->with(['report', 'assignee'])
            ->each(function (FieldValidationAssignment $assignment) use (&$created, &$leadHoursByDistrict, $now): void {
                $report = $assignment->report;
                $recipient = $assignment->assignee;
                $targetVisitDate = $this->targetVisitDate($assignment);
                if ($recipient === null || $targetVisitDate === null) {
                    return;
                }

                $leadHours = $leadHoursByDistrict[$report->district_id] ??= FollowUpReminderSettings::leadHours($report->district_id);
                $triggerAt = CarbonImmutable::parse($targetVisitDate.' 08:00:00', 'Asia/Manila')->subHours($leadHours);
                if ($now->lt($triggerAt)) {
                    return;
                }

                $notification = new FollowUpReminderNotification(
                    $recipient->uuid,
                    $report->uuid,
                    $report->reference_code,
                    $assignment->uuid,
                    $targetVisitDate,
                );
                $before = DatabaseNotification::query()->whereKey($notification->id)->exists();
                $this->send($recipient, $notification);
                if (! $before) {
                    $created++;
                    $this->broadcast->handle($recipient, FollowUpReminderNotification::EVENT_TYPE);
                }
            });

        return $created;
    }

    private function send(
        User $recipient,
        CaseAttentionNotification $notification,
        bool $requireCaseAccess = true,
    ): void {
        $data = $notification->toDatabase($recipient);
        $report = Report::query()->where('uuid', $data['report_uuid'] ?? '')->first();
        if ($report === null) {
            return;
        }
        if ($requireCaseAccess
            && ! app(DistrictAccess::class)->report($recipient, $report, true)
            // Farmers pass only through their own gate, and only for the two events they may receive.
            && ! FarmerCaseAccess::allowsEvent($recipient, $report, $data['event_type'] ?? null)) {
            return;
        }

        if (DatabaseNotification::query()->whereKey($notification->id)->exists()) {
            return;
        }

        try {
            $recipient->notify($notification);
        } catch (UniqueConstraintViolationException $exception) {
            if (! DatabaseNotification::query()->whereKey($notification->id)->exists()) {
                throw $exception;
            }
        }
    }

    private function targetVisitDate(FieldValidationAssignment $assignment): ?string
    {
        return $assignment->target_visit_date?->format('Y-m-d');
    }
}
