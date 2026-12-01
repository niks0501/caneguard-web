<?php

namespace App\Notifications;

class FieldValidationAssignedNotification extends CaseAttentionNotification
{
    public const EVENT_TYPE = 'field_validation_assigned';

    public function __construct(
        string $recipientUuid,
        string $reportUuid,
        string $referenceCode,
        string $assignmentUuid,
        ?string $targetVisitDate,
        bool $advisoryFollowUp = false,
    ) {
        parent::__construct(
            $recipientUuid,
            $reportUuid,
            $referenceCode,
            self::EVENT_TYPE,
            $advisoryFollowUp ? 'Follow-up visit assigned' : 'Field validation assigned',
            match (true) {
                // Beat 1 of a follow-up: relay the office guidance now, check back later.
                $advisoryFollowUp && $targetVisitDate !== null => "{$referenceCode}: relay the office advisory to the farm owner, then check back by {$targetVisitDate}.",
                $advisoryFollowUp => "{$referenceCode}: relay the office advisory to the farm owner, then check back with the office on a visit date.",
                $targetVisitDate !== null => "{$referenceCode} was assigned to you for a field visit by {$targetVisitDate}.",
                default => "{$referenceCode} was assigned to you for field validation.",
            },
            $assignmentUuid,
            'assignment-created|'.$assignmentUuid,
        );
        $this->targetVisitDate = $targetVisitDate;
    }

    public readonly ?string $targetVisitDate;

    protected function additionalData(): array
    {
        return ['target_visit_date' => $this->targetVisitDate];
    }
}
