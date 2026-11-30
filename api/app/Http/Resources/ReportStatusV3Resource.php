<?php

namespace App\Http\Resources;

use App\Models\ReportDetailRequest;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** Mobile status snapshot with the Phase 3 office advisory payload. */
class ReportStatusV3Resource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $advisory = $this->advisory;
        // The open request, else the most recent one (the relation is newest first).
        $requests = $this->detailRequests;
        $detailRequest = $requests->firstWhere('status', ReportDetailRequest::STATUS_OPEN) ?? $requests->first();

        return [
            'uuid' => $this->uuid,
            'client_uuid' => $this->client_uuid,
            'reference_code' => $this->reference_code,
            'review_status' => $this->review_status,
            'review_notes' => $this->review_notes,
            'reviewed_at' => $this->reviewed_at?->utc()->toISOString(),
            'updated_at' => $this->updated_at->utc()->toISOString(),
            'lifecycle' => $this->resource->lifecycleSnapshot(),
            'workflow_status' => $this->resource->workflowStatus(),
            'advisory' => $advisory ? [
                'uuid' => $advisory->uuid,
                'code' => $advisory->code,
                // The wording sent to the reporter; later library edits never rewrite it.
                'title' => $this->advisory_title_snapshot ?? $advisory->title,
                'content' => $this->advisory_content_snapshot ?? $advisory->content,
                'status' => $advisory->status,
                'selected_at' => $this->advisory_selected_at?->utc()->toISOString(),
                'delivery_state' => $this->advisory_delivery_state,
                'delivered_at' => $this->advisory_delivered_at?->utc()->toISOString(),
                'validated_at' => $advisory->validated_at?->utc()->toISOString(),
            ] : null,
            'detail_request' => $detailRequest ? [
                'uuid' => $detailRequest->uuid,
                'fields' => $detailRequest->fields,
                'message' => $detailRequest->message,
                'status' => $detailRequest->status,
                'requested_at' => $detailRequest->requested_at?->utc()->toISOString(),
                'answered_at' => $detailRequest->answered_at?->utc()->toISOString(),
            ] : null,
            // Additive. The only request still answerable (null when none), and
            // every request the case has had, so the phone can retire the rest.
            'active_request' => ReportDetailRequest::activeSummary($requests),
            'detail_requests' => ReportDetailRequest::summaries($requests),
        ];
    }
}
