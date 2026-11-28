<?php

namespace App\Http\Resources;

use App\Models\ReportDetailRequest;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin ReportDetailRequest */
class ReportDetailRequestResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'uuid' => $this->uuid,
            'fields' => $this->fields,
            'message' => $this->message,
            'status' => $this->status,
            'answers' => $this->answers,
            'ignored_fields' => $this->ignored_fields ?? [],
            'requested_by' => $this->requestedBy ? [
                'uuid' => $this->requestedBy->uuid,
                'name' => $this->requestedBy->name,
            ] : null,
            'answered_by' => $this->answeredBy ? [
                'uuid' => $this->answeredBy->uuid,
                'name' => $this->answeredBy->name,
            ] : null,
            'requested_at' => $this->requested_at?->utc()->toISOString(),
            'answered_at' => $this->answered_at?->utc()->toISOString(),
            'closed_at' => $this->closed_at?->utc()->toISOString(),
        ];
    }
}
