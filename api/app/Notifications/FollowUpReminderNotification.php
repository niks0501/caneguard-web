<?php

namespace App\Notifications;

/** Beat 2 of a follow-up round: the effectiveness check is coming up. */
class FollowUpReminderNotification extends CaseAttentionNotification
{
    public const EVENT_TYPE = 'follow_up_reminder';

    public function __construct(
        string $recipientUuid,
        string $reportUuid,
        string $referenceCode,
        string $assignmentUuid,
        string $targetVisitDate,
    ) {
        parent::__construct(
            $recipientUuid,
            $reportUuid,
            $referenceCode,
            self::EVENT_TYPE,
            'Follow-up visit coming up',
            "Revisit {$referenceCode} by {$targetVisitDate} to check whether the advisory or assistance worked.",
            $assignmentUuid,
            // A new target date is a new key, so a rescheduled visit is reminded again
            // while a retry of the same reminder stays a single row.
            'follow-up-reminder|'.$assignmentUuid.'|'.$targetVisitDate,
        );
        $this->targetVisitDate = $targetVisitDate;
    }

    public readonly string $targetVisitDate;

    protected function additionalData(): array
    {
        return ['target_visit_date' => $this->targetVisitDate];
    }
}
