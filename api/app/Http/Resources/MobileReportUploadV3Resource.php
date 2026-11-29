<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;

class MobileReportUploadV3Resource extends MobileReportUploadResource
{
    public function toArray(Request $request): array
    {
        $payload = parent::toArray($request);
        $payload['identity']['field_survey_client_uuid'] = $this->field_survey_client_uuid;

        return $payload;
    }

    /**
     * Top-level, additive: `meta.warnings` is present only when the upload raised a
     * non-fatal warning, such as a rejected farmer link.
     *
     * @return array<string, mixed>
     */
    public function with(Request $request): array
    {
        return $this->resource->uploadWarnings === []
            ? []
            : ['meta' => ['warnings' => $this->resource->uploadWarnings]];
    }
}
