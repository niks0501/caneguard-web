<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class FieldValidationAssignmentResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'uuid' => $this->uuid,
            'assignee' => [
                'uuid' => $this->assignee->uuid,
                'name' => $this->assignee->name,
            ],
            'assigned_by' => [
                'uuid' => $this->assignedBy->uuid,
                'name' => $this->assignedBy->name,
            ],
            'round_number' => (int) $this->round_number,
            'purpose' => $this->purpose,
            'status' => $this->status(),
            'target_visit_date' => $this->target_visit_date?->format('Y-m-d'),
            'activated_at' => $this->activated_at->utc()->toISOString(),
            'closed_at' => $this->closed_at?->utc()->toISOString(),
            'closed_reason' => $this->closed_reason,
            'updated_at' => $this->updated_at->utc()->toISOString(),
            // The advisory or assistance this round was sent to check, frozen when it was sent.
            'advisory' => $this->when(
                $this->relationLoaded('triggeredByReviewEvent'),
                fn () => $this->triggeredByReviewEvent === null ? null : [
                    'action_taken' => $this->triggeredByReviewEvent->action_taken,
                    'title' => $this->triggeredByReviewEvent->advisory_title_snapshot,
                    'content' => $this->triggeredByReviewEvent->advisory_content_snapshot,
                    'reviewer_notes' => $this->triggeredByReviewEvent->notes,
                    'sent_at' => $this->triggeredByReviewEvent->created_at?->utc()->toISOString(),
                ],
            ),
            'completion' => $this->when(
                $this->relationLoaded('completion') && $this->completion,
                fn () => (new FieldValidationCompletionResource($this->completion))->resolve($request),
            ),
        ];
    }
}
