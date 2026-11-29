<?php

namespace App\Models;

use App\Notifications\NotificationTaxonomy;
use Illuminate\Notifications\DatabaseNotification;

/**
 * Database notification that stamps its server taxonomy when it is created,
 * the one hook every producer passes through (`$user->notify(...)`).
 */
class UserNotification extends DatabaseNotification
{
    protected $table = 'notifications';

    protected static function booted(): void
    {
        static::creating(function (self $notification): void {
            $data = is_array($notification->data) ? $notification->data : [];
            $eventType = is_string($data['event_type'] ?? null) ? $data['event_type'] : null;
            $caseUuid = is_string($data['report_uuid'] ?? null) ? $data['report_uuid'] : null;
            $taxonomy = NotificationTaxonomy::classify($eventType);

            $notification->category ??= $taxonomy['category'];
            $notification->priority ??= $taxonomy['priority'];
            $notification->group_key ??= NotificationTaxonomy::groupKey($eventType, $caseUuid);
        });
    }

    /** @return array<string, string> */
    public function getCasts(): array
    {
        return [...parent::getCasts(), 'archived_at' => 'datetime'];
    }
}
