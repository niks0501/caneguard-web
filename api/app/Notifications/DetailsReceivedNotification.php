<?php

namespace App\Notifications;

use App\Models\ReportDetailRequest;

class DetailsReceivedNotification extends CaseAttentionNotification
{
    public const EVENT_TYPE = 'details_received';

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
            "Details received for {$referenceCode}",
            "The reporter supplied: {$request->fieldNames()}.",
            null,
            'details-received|'.$request->uuid,
        );
    }
}
