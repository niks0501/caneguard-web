<?php

namespace App\Http\Resources;

use App\Notifications\NotificationTaxonomy;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Notifications\DatabaseNotification;

/** @mixin DatabaseNotification */
class NotificationResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        $data = is_array($this->data) ? $this->data : [];
        $title = $this->text($data['title'] ?? null) ?? 'CaneGuard notification';
        $eventType = is_string($data['event_type'] ?? null) ? $data['event_type'] : null;
        $taxonomy = NotificationTaxonomy::classify($eventType);
        $caseUuid = is_string($data['report_uuid'] ?? null) ? $data['report_uuid'] : null;

        return [
            'id' => $this->id,
            'event_type' => $data['event_type'] ?? $this->type,
            'title' => $title,
            'message' => $this->text($data['message'] ?? null) ?? $title,
            'case' => [
                'uuid' => $data['report_uuid'] ?? null,
                'reference_code' => $data['reference_code'] ?? null,
            ],
            'assignment_uuid' => $data['assignment_uuid'] ?? null,
            'content' => $data['content'] ?? null,
            'advisory' => $data['advisory'] ?? null,
            'is_read' => $this->read_at !== null,
            'read_at' => $this->read_at?->utc()->toISOString(),
            'created_at' => $this->created_at?->utc()->toISOString(),
            'category' => $this->category ?? $taxonomy['category'],
            'priority' => $this->priority ?? $taxonomy['priority'],
            'title_key' => $eventType ?? 'unknown',
            'params' => (object) NotificationTaxonomy::params($data),
            'actions' => NotificationTaxonomy::actions($data),
            'group_key' => $this->group_key ?? NotificationTaxonomy::groupKey($eventType, $caseUuid),
            'archived_at' => $this->archived_at === null ? null : Carbon::parse($this->archived_at)->utc()->toISOString(),
        ];
    }

    private function text(mixed $value): ?string
    {
        return is_string($value) && trim($value) !== '' ? $value : null;
    }
}
