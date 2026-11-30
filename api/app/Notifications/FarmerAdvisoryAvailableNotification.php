<?php

namespace App\Notifications;

use App\Models\Advisory;
use App\Models\User;
use App\Support\FarmerNotificationCopy;

/**
 * The advice the office chose for a case, as a linked farmer receives it. Built
 * for the farmer from the start: no inspector, assignment, notes, coordinates,
 * typed farmer name, advisory code or status. The case reference and the advice
 * itself are all it carries.
 */
class FarmerAdvisoryAvailableNotification extends CaseAttentionNotification
{
    public function __construct(
        User $farmer,
        string $reportUuid,
        string $referenceCode,
        Advisory $advisory,
        string $selectionVersion,
    ) {
        $copy = FarmerNotificationCopy::item(AdvisoryAvailableNotification::EVENT_TYPE, $farmer, $referenceCode);
        parent::__construct(
            $farmer->uuid,
            $reportUuid,
            $referenceCode,
            AdvisoryAvailableNotification::EVENT_TYPE,
            $copy['title'],
            $copy['message'],
            null,
            'advisory-available|'.$reportUuid.'|'.$advisory->uuid.'|'.$selectionVersion,
        );

        $this->advisoryUuid = (string) $advisory->uuid;
        $this->advisoryTitle = (string) $advisory->title;
        $this->advisoryContent = (string) $advisory->content;
    }

    public readonly string $advisoryUuid;

    public readonly string $advisoryTitle;

    public readonly string $advisoryContent;

    /** @return array<string, mixed> */
    protected function additionalData(): array
    {
        return [
            'content' => $this->advisoryContent,
            'advisory_uuid' => $this->advisoryUuid,
            'advisory' => [
                'uuid' => $this->advisoryUuid,
                'title' => $this->advisoryTitle,
                'content' => $this->advisoryContent,
            ],
        ];
    }
}
