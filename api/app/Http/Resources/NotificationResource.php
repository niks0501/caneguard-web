<?php

namespace App\Http\Resources;

use App\Models\User;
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
        $forFarmer = $request->user()?->role === User::ROLE_FARMER;
        if ($forFarmer) {
            $data = $this->farmerSafe($data);
        }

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

    /**
     * A farmer sees the case reference and the advice, never who handled the case.
     * Withheld whatever the stored row holds: inspector, assignment, notes,
     * coordinates, the typed farmer name, and the advisory code and status.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function farmerSafe(array $data): array
    {
        $advisory = is_array($data['advisory'] ?? null)
            ? array_intersect_key($data['advisory'], array_flip(['uuid', 'title', 'content']))
            : null;

        return [
            'event_type' => $data['event_type'] ?? null,
            'title' => $data['title'] ?? null,
            'message' => $data['message'] ?? null,
            'report_uuid' => $data['report_uuid'] ?? null,
            'reference_code' => $data['reference_code'] ?? null,
            'assignment_uuid' => null,
            'inquiry_uuid' => $data['inquiry_uuid'] ?? null,
            'content' => $data['content'] ?? null,
            'advisory' => $advisory === [] ? null : $advisory,
        ];
    }

    private function text(mixed $value): ?string
    {
        return is_string($value) && trim($value) !== '' ? $value : null;
    }
}
