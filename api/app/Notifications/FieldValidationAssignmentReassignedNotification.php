<?php

namespace App\Notifications;

class FieldValidationAssignmentReassignedNotification extends CaseAttentionNotification
{
    public const EVENT_TYPE = 'field_validation_assignment_reassigned';

    public function __construct(
        string $recipientUuid,
        string $reportUuid,
        string $referenceCode,
        string $assignmentUuid,
        string $changeKey,
        bool $withdrawn = false,
    ) {
        parent::__construct(
            $recipientUuid,
            $reportUuid,
            $referenceCode,
            self::EVENT_TYPE,
            $withdrawn ? 'Field validation visit withdrawn' : 'Field validation visit reassigned',
            $withdrawn
                ? "The field-validation visit for {$referenceCode} was withdrawn by the office."
                : "The field-validation visit for {$referenceCode} was reassigned to another inspector.",
            $assignmentUuid,
            ($withdrawn ? 'assignment-withdrawn|' : 'assignment-reassigned|').$assignmentUuid.'|'.$changeKey,
        );
    }
}
