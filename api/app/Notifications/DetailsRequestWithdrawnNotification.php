<?php

namespace App\Notifications;

use App\Models\ReportDetailRequest;

class DetailsRequestWithdrawnNotification extends CaseAttentionNotification
{
    public const EVENT_TYPE = 'details_request_withdrawn';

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
            "Details request withdrawn for {$referenceCode}",
            "The office no longer needs: {$request->fieldNames()}.",
            null,
            'details-request-withdrawn|'.$request->uuid,
        );
    }
}
