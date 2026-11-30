<?php

namespace App\Http\Resources;

use App\Actions\Reports\PersistReport;
use App\Models\Report;
use Illuminate\Http\Request;

class MobileReportUploadV3Resource extends MobileReportUploadResource
{
    public function toArray(Request $request): array
    {
        $payload = parent::toArray($request);
        $payload['identity']['field_survey_client_uuid'] = $this->field_survey_client_uuid;

        $farmerLink = self::farmerLink($this->resource);
        if ($farmerLink !== null) {
            $payload['farmer_link'] = $farmerLink;
        }

        return $payload;
    }

    /**
     * The stored upload receipt: the same answer on the first response and on every replay.
     * Null for a report accepted before the receipt was recorded.
     *
     * @return array{status: string, reason_code: string|null}|null
     */
    public static function farmerLink(Report $report): ?array
    {
        if ($report->farmer_link_outcome === null) {
            return null;
        }

        return ['status' => $report->farmer_link_outcome, 'reason_code' => $report->farmer_link_reason_code];
    }

    /**
     * Top-level, additive: `meta.warnings` is present only when the upload raised a
     * non-fatal warning, such as a rejected farmer link, on the first response and on replays.
     *
     * @return array<string, mixed>
     */
    public function with(Request $request): array
    {
        $report = $this->resource;

        return $report->farmer_link_outcome === Report::FARMER_LINK_REJECTED
            ? ['meta' => ['warnings' => [[
                'code' => PersistReport::FARMER_LINK_REJECTED,
                'message' => (string) $report->farmer_link_message,
            ]]]]
            : [];
    }
}
