<?php

namespace App\Http\Resources;

use App\Actions\Reports\BuildMobileAerialBrief;
use App\Contracts\MobileFieldValidationAssignmentContract;
use App\Models\FieldValidationAssignment;
use App\Models\Report;
use App\Models\ReportAerialAnalysis;
use App\Support\AerialSwitch;
use App\Support\MobilePreviousVisit;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class MobileFieldValidationAssignmentResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        // Loading the artifact here keeps the public serializer tied to the
        // same contract that the Web and Mobile gates validate.
        MobileFieldValidationAssignmentContract::definition();
        $report = $this->report;
        $assignment = $this->resource;
        $lifecycle = $report->lifecycleSnapshot();

        $aerial = self::aerialCheckPayload($assignment);

        return [
            'uuid' => $assignment->uuid,
            'report_uuid' => $report->uuid,
            'report_client_uuid' => $report->client_uuid,
            'reference_code' => $report->reference_code,
            'submitter' => [
                'uuid' => $report->reporter->uuid,
                'name' => $report->reporter->name,
            ],
            'assignee' => [
                'uuid' => $assignment->assignee->uuid,
                'name' => $assignment->assignee->name,
            ],
            'submitter_is_assignee' => (string) $report->reporter_id === (string) $assignment->assignee_id,
            'target_visit_date' => $assignment->target_visit_date?->format('Y-m-d'),
            // Per round: a finished visit stays completed while a later round is in flight.
            'field_validation_state' => $assignment->completion !== null
                ? Report::FIELD_VALIDATION_STATE_COMPLETED
                : $lifecycle['field_validation_state'],
            'assigned_at' => $assignment->activated_at->utc()->toISOString(),
            'updated_at' => $assignment->updated_at->utc()->toISOString(),
            'case' => [
                'barangay' => $report->barangay,
                'province' => $report->province,
                'municipality' => $report->municipality,
                'farmer_or_farm_owner_name' => $report->farmer_or_farm_owner_name,
                'affected_area_hectares' => $report->affected_area_hectares === null
                    ? null
                    : (float) $report->affected_area_hectares,
                'affected_portion_percent' => $report->affected_portion_percent === null
                    ? null
                    : (float) $report->affected_portion_percent,
                'captured_at' => $report->captured_at->utc()->toISOString(),
                'observed_at' => $report->observed_at?->utc()->toISOString(),
                'submitted_at' => $report->submitted_at->utc()->toISOString(),
                'predicted_label' => $report->predicted_label,
                'confidence' => $report->confidence === null ? null : (float) $report->confidence,
            ] + (self::caseProjection($assignment) ?? []),
            'previous_visit' => self::previousVisitPayload($assignment),
            ...self::roundProjection($assignment),
            'aerial_check' => $this->when($aerial !== null, $aerial),
        ];
    }

    /**
     * @return array<string, mixed>|null
     */
    public static function previousVisitPayload(FieldValidationAssignment $assignment): ?array
    {
        // The feed version digests the shared payload, so the serializer and
        // the digest must never drift apart.
        $payload = MobilePreviousVisit::payload($assignment);
        if ($payload === null) {
            return null;
        }

        // Field rows keep the exact legacy payload; office-born cases and any
        // follow-up round carry a fetchable reference to the last visit's photo.
        $completion = MobilePreviousVisit::resolve($assignment)?->completion;
        if ($completion !== null
            && ($assignment->report->origin === Report::ORIGIN_OFFICE || (int) $assignment->round_number > 1)
        ) {
            $payload['photo'] = $completion->fresh_photo_path === null ? null : [
                'url' => route('api.v1.mobile.assignments.previous-evidence-photo', [
                    'assignment' => $assignment->uuid,
                ], false),
                'content_type' => $completion->fresh_photo_mime_type,
                'bytes' => $completion->fresh_photo_size_bytes === null
                    ? null
                    : (int) $completion->fresh_photo_size_bytes,
            ];
        }

        return $payload;
    }

    /**
     * Additive round fields. A first round carries round_number 1, its purpose
     * and empty context, so a phone that ignores them sees the legacy shape.
     * The feed version digests the whole array.
     *
     * @return array<string, mixed>
     */
    public static function roundProjection(FieldValidationAssignment $assignment): array
    {
        return [
            'round_number' => (int) $assignment->round_number,
            'purpose' => $assignment->purpose,
            'advisory_context' => self::advisoryContext($assignment),
            'prior_rounds' => self::priorRounds($assignment),
        ];
    }

    /**
     * What the office sent when it scheduled this round, frozen on the review
     * event, so the inspector relays and checks exactly that guidance.
     *
     * @return array<string, mixed>|null
     */
    private static function advisoryContext(FieldValidationAssignment $assignment): ?array
    {
        $event = $assignment->triggeredByReviewEvent;
        if ($event === null) {
            return null;
        }

        return [
            'action_taken' => $event->action_taken,
            'title' => $event->advisory_title_snapshot,
            'content' => $event->advisory_content_snapshot,
            'reviewer_notes' => $event->notes,
            'sent_at' => $event->created_at?->utc()->toISOString(),
        ];
    }

    /**
     * Completed earlier rounds on the same case, oldest first, whoever made them.
     *
     * @return array<int, array<string, mixed>>
     */
    private static function priorRounds(FieldValidationAssignment $assignment): array
    {
        if ((int) $assignment->round_number <= 1) {
            return [];
        }

        $report = $assignment->report;
        $rounds = $report->relationLoaded('fieldValidationAssignments')
            ? $report->fieldValidationAssignments
            : $report->fieldValidationAssignments()->with(['assignee', 'completion'])->get();

        return $rounds
            ->filter(fn (FieldValidationAssignment $round): bool => $round->round_number < $assignment->round_number
                && $round->completion !== null)
            ->sortBy('round_number')
            ->map(fn (FieldValidationAssignment $round): array => [
                'uuid' => $round->uuid,
                'round_number' => (int) $round->round_number,
                'purpose' => $round->purpose,
                'inspector_name' => $round->assignee?->name,
                'visited_at' => $round->completion->visited_at->utc()->toISOString(),
                'follow_up_outcome' => $round->completion->follow_up_outcome,
                'field_observation' => $round->completion->field_observation,
                'field_finding' => $round->completion->field_finding,
                'fresh_photo_available' => $round->completion->fresh_photo_path !== null,
            ])
            ->values()
            ->all();
    }

    /**
     * Optional projection that lets the phone treat an office-born case as
     * its own kind. Field-born rows never carry these keys, so their wire
     * shape stays byte-identical to the legacy feed. The feed version digests
     * the whole returned array, so the serializer and the digest share one
     * definition.
     *
     * @return array<string, mixed>|null
     */
    public static function caseProjection(FieldValidationAssignment $assignment): ?array
    {
        $report = $assignment->report;
        if ($report->origin !== Report::ORIGIN_OFFICE) {
            return null;
        }

        $lifecycle = $report->lifecycleSnapshot();

        return [
            'origin' => Report::ORIGIN_OFFICE,
            'version' => (int) $report->lock_version,
            'status' => [
                'workflow_status' => $report->workflowStatus(),
                'case_state' => $lifecycle['case_state'],
                'review_status' => $report->review_status,
                'updated_at' => $report->updated_at->utc()->toISOString(),
            ],
            'reporter_concern' => [
                'suspected_condition' => $report->reporter_suspected_condition,
                'observation_text' => $report->reporter_observation_text === null
                    ? null
                    : mb_substr($report->reporter_observation_text, 0, 1000),
            ],
            'photo' => $report->image_path === null || $report->image_path === '' ? null : [
                'url' => route('api.v1.mobile.assignments.report-photo', [
                    'assignment' => $assignment->uuid,
                ], false),
                'content_type' => $report->image_mime_type,
                'bytes' => (int) $report->image_size_bytes,
            ],
        ];
    }

    /**
     * Optional read-only aerial brief for the assigned field inspector when
     * the aerial switch is enabled and the case carries an active aerial check.
     * Kept separate from ground area/loss fields; omitted when off or absent so
     * existing wire shapes stay byte-identical.
     *
     * @return array<string, mixed>|null
     */
    public static function aerialCheckPayload(FieldValidationAssignment $assignment): ?array
    {
        if (! AerialSwitch::enabled()) {
            return null;
        }

        $report = $assignment->report;
        /** @var ReportAerialAnalysis|null $latest */
        $latest = $report->relationLoaded('aerialAnalyses')
            ? $report->aerialAnalyses->first()
            : $report->aerialAnalyses()->first();

        if (! $latest instanceof ReportAerialAnalysis) {
            return null;
        }

        $brief = app(BuildMobileAerialBrief::class)->ensure($latest);
        if ($brief === null) {
            return null;
        }

        $enough = $latest->canopy_coverage_percent
            >= (float) config('caneguard.aerial.min_canopy_coverage_percent', 10);

        return [
            'uuid' => $latest->uuid,
            'enough_canopy' => $enough,
            'abnormal_canopy_percent' => $enough ? (float) $latest->abnormal_canopy_percent : null,
            'canopy_coverage_percent' => (float) $latest->canopy_coverage_percent,
            'model_version' => $latest->model_version,
            'created_at' => $latest->created_at->utc()->toISOString(),
            'preview' => [
                'url' => route('api.v1.mobile.assignments.aerial-preview', [
                    'assignment' => $assignment->uuid,
                ], false),
                'content_type' => 'image/jpeg',
                'bytes' => $brief['preview_bytes'],
            ],
            'overlay' => [
                'url' => route('api.v1.mobile.assignments.aerial-overlay', [
                    'assignment' => $assignment->uuid,
                ], false),
                'content_type' => 'image/jpeg',
                'bytes' => $brief['overlay_bytes'],
            ],
        ];
    }
}
