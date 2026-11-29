<?php

namespace App\Notifications;

use App\Models\User;
use App\Support\FarmerNotificationCopy;

/**
 * "The office finished checking", for a linked farmer. Neutral on purpose: a
 * completed review can mean the case was closed as no problem, so it never
 * states an outcome and never names the inspector or the assignment.
 */
class FarmerOfficeReviewCompletedNotification extends CaseAttentionNotification
{
    public function __construct(User $farmer, string $reportUuid, string $referenceCode, string $reviewVersion)
    {
        $copy = FarmerNotificationCopy::item(OfficeReviewCompletedNotification::EVENT_TYPE, $farmer, $referenceCode);
        parent::__construct(
            $farmer->uuid,
            $reportUuid,
            $referenceCode,
            OfficeReviewCompletedNotification::EVENT_TYPE,
            $copy['title'],
            $copy['message'],
            null,
            'office-review-completed|'.$reportUuid.'|'.$reviewVersion,
        );
    }
}
