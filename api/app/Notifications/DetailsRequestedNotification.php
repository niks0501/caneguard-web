<?php

namespace App\Notifications;

use App\Models\ReportDetailRequest;

class DetailsRequestedNotification extends CaseAttentionNotification
{
    public const EVENT_TYPE = 'details_requested';

    public function __construct(
        string $recipientUuid,
        string $reportUuid,
        string $referenceCode,
        ReportDetailRequest $request,
    ) {
        parent::__construct(
            $recipientUuid,
            $reportUuid,
            $referenceCode,
            self::EVENT_TYPE,
            "Office needs details for {$referenceCode}",
            "The office asked for: {$request->fieldNames()}.",
            null,
            'details-requested|'.$request->uuid,
        );
    }
}
