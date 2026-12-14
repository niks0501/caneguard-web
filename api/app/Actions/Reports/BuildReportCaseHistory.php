<?php

namespace App\Actions\Reports;

use App\Models\Report;
use App\Models\ReportDetailRequest;
use App\Support\AerialSwitch;
use Illuminate\Support\Facades\Schema;

/**
 * Build the read-only case history projection consumed by the office UI.
 *
 * History is intentionally assembled from the records that already own each
 * fact: review events, correction audits, field validation assignments, and
 * consults. Missing expansion tables are reported as unavailable rather than
 * being represented by guessed legacy events.
 */
final class BuildReportCaseHistory
{
    /** Audit rows keep the column name; these read as the office form labels them. */
    private const CORRECTION_FIELD_LABELS = [
        'farmer_or_farm_owner_name' => 'Planter or farm reference',
    ];

    /**
     * @return array<int, string>
     */
    public function relations(): array
    {
        $relations = [
            'audits.actor',
            'detailRequests.requestedBy',
            'detailRequests.answeredBy',
            'fieldValidationAssignment.assignee',
            'fieldValidationAssignment.assignedBy',
            'fieldValidationAssignment.completion',
            'fieldValidationAssignment.triggeredByReviewEvent',
            'fieldValidationAssignments.assignee',
            'fieldValidationAssignments.assignedBy',
            'fieldValidationAssignments.completion',
            'fieldValidationAssignments.triggeredByReviewEvent',
            'referrals.expert',
            'referrals.referredBy',
            'referrals.responseRecordedBy',
            'referrals.findingRecordedBy',
        ];

        if (Schema::hasTable('report_review_events')) {
            $relations[] = 'reviewEvents.actor';
        }

        return $relations;
    }

    /**
     * @return array{entries: array<int, array<string, mixed>>, available: bool, sources: array<string, bool>}
     */
    public function handle(Report $report): array
    {
        $entries = [];

        if ($report->relationLoaded('reviewEvents')) {
            foreach ($report->reviewEvents as $event) {
                if (in_array($event->action_taken, [LinkReportFarmer::AUDIT_ACTION, UnlinkReportFarmer::AUDIT_ACTION], true)) {
                    $entries[] = $this->entry(
                        'farmer-link-'.$event->getKey(),
                        'farmer_link',
                        'Farmer account link',
                        $event->created_at,
                        $event->actor?->name ?? 'Authorized reviewer',
                        [['label' => 'Action', 'value' => $event->action_taken === LinkReportFarmer::AUDIT_ACTION ? 'Linked' : 'Unlinked']],
                        $event->notes,
                    );

                    continue;
                }

                $fields = [];
                if ($event->case_state !== null) {
                    $fields[] = ['label' => 'Case state', 'value' => $this->label($event->case_state)];
                }
                if ($event->action_taken !== null) {
                    $fields[] = ['label' => 'Action taken', 'value' => $this->label($event->action_taken)];
                }
                if ($event->advisory_title_snapshot !== null) {
                    $fields[] = ['label' => 'Advisory sent', 'value' => $event->advisory_title_snapshot];
                }
                if ($event->authority_classified_condition !== null) {
                    $fields[] = [
                        'label' => 'Staff classification',
                        'value' => $this->label($event->authority_classified_condition),
                    ];
                }
                if ($event->verification_outcome !== null) {
                    $fields[] = [
                        'label' => 'Verification outcome',
                        'value' => $this->label($event->verification_outcome),
                    ];
                }

                $entries[] = $this->entry(
                    'review-'.$event->getKey(),
                    'review',
                    'Review',
                    $event->created_at,
                    $event->actor?->name ?? 'Authorized reviewer',
                    $fields,
                    $event->notes,
                );
            }
        }

        if ($report->relationLoaded('audits')) {
            $linkUuids = $report->audits->where('field', Report::AUDIT_FIELD_CANONICAL_REPORT)
                ->flatMap(fn ($audit) => [$audit->original_value, $audit->corrected_value])->filter()->unique();
            $references = Report::query()->visibleTo(request()->user())->whereIn('uuid', $linkUuids)->pluck('reference_code', 'uuid');
            foreach ($report->audits as $audit) {
                if ($audit->field === Report::AUDIT_FIELD_PRIORITY) {
                    $entries[] = $this->entry(
                        'priority-'.$audit->getKey(),
                        'priority',
                        'Priority',
                        $audit->created_at,
                        $audit->actor?->name ?? 'Authorized reviewer',
                        [['label' => 'Change', 'value' => $audit->corrected_value ? 'Marked priority' : 'Cleared priority']],
                        $audit->reason,
                    );

                    continue;
                }
                if ($audit->field === Report::AUDIT_FIELD_CANONICAL_REPORT) {
                    $linked = $audit->corrected_value !== null;
                    $reference = $references->get($linked ? $audit->corrected_value : $audit->original_value, 'Unavailable case');
                    $entries[] = $this->entry(
                        'duplicate-link-'.$audit->getKey(),
                        'duplicate_link',
                        'Duplicate link',
                        $audit->created_at,
                        $audit->actor?->name ?? 'Authorized reviewer',
                        [['label' => 'Action', 'value' => ($linked ? 'Linked to ' : 'Unlinked from ').$reference]],
                        $audit->reason,
                    );

                    continue;
                }

                $entries[] = $this->entry(
                    'correction-'.$audit->getKey(),
                    'correction',
                    'Correction',
                    $audit->created_at,
                    $audit->actor?->name ?? 'Authorized reviewer',
                    [
                        ['label' => 'Field', 'value' => self::CORRECTION_FIELD_LABELS[$audit->field] ?? $this->label($audit->field)],
                        [
                            'label' => 'Correction',
                            'value' => $this->value($audit->original_value).' to '.$this->value($audit->corrected_value),
                        ],
                        ['label' => 'Reason', 'value' => $audit->reason],
                    ],
                );
            }
        }

        $rounds = match (true) {
            $report->relationLoaded('fieldValidationAssignments') => $report->fieldValidationAssignments,
            $report->relationLoaded('fieldValidationAssignment') && $report->fieldValidationAssignment !== null => collect([$report->fieldValidationAssignment]),
            default => collect(),
        };
        foreach ($rounds as $assignment) {
            $roundLabel = $assignment->round_number > 1 ? 'Round '.$assignment->round_number.' · ' : '';
            $entries[] = $this->entry(
                'field-validation-assign-'.$assignment->uuid,
                'field_validation',
                'Field validation',
                $assignment->activated_at,
                $assignment->assignedBy?->name ?? 'Office reviewer',
                [
                    ['label' => 'Assignment', 'value' => $roundLabel.'Assigned to '.($assignment->assignee?->name ?? 'Unavailable')],
                    ...($assignment->target_visit_date ? [
                        ['label' => 'Target visit', 'value' => $assignment->target_visit_date->format('Y-m-d')],
                    ] : []),
                ],
            );

            if ($assignment->closed_at !== null && ! ($assignment->relationLoaded('completion') && $assignment->completion !== null)) {
                $entries[] = $this->entry(
                    'field-validation-closed-'.$assignment->uuid,
                    'field_validation',
                    'Field validation',
                    $assignment->closed_at,
                    $assignment->assignedBy?->name ?? 'Office reviewer',
                    [[
                        'label' => 'Visit',
                        'value' => $roundLabel.($assignment->isWithdrawn() ? 'Withdrawn by the office' : 'Retired when the case closed'),
                    ]],
                );
            }

            if ($assignment->relationLoaded('completion') && $assignment->completion !== null) {
                $completion = $assignment->completion;
                $entries[] = $this->entry(
                    'field-validation-complete-'.$assignment->uuid,
                    'field_validation',
                    'Field validation',
                    $completion->visited_at ?? $assignment->updated_at,
                    $assignment->assignee?->name ?? 'Field inspector',
                    [
                        ['label' => 'Action taken', 'value' => $completion->action_taken],
                        ['label' => 'Observation', 'value' => $completion->field_observation],
                        ['label' => 'Finding', 'value' => $completion->field_finding],
                        ...($completion->follow_up_outcome ? [
                            ['label' => 'Follow-up outcome', 'value' => $this->label($completion->follow_up_outcome)],
                        ] : []),
                    ],
                );
            }
        }

        if ($report->relationLoaded('referrals')) {
            foreach ($report->referrals as $consult) {
                $entries[] = $this->entry(
                    'consult-'.$consult->getKey(),
                    'referral',
                    'Referral',
                    $consult->referral_date,
                    $consult->referredBy?->name ?? 'Authorized reviewer',
                    [
                        ['label' => 'Destination', 'value' => $consult->destination],
                        ['label' => 'Tracking code', 'value' => $consult->tracking_code ?? 'Not available'],
                        ['label' => 'Reference', 'value' => $consult->reference ?? 'Not provided yet'],
                        ...($consult->due_date ? [
                            ['label' => 'Due date', 'value' => $consult->due_date->format('Y-m-d')],
                        ] : []),
                        ...($consult->expert_name ? [
                            ['label' => 'Expert', 'value' => $consult->expert_name],
                        ] : []),
                    ],
                    $consult->note,
                );

                if ($consult->response_date !== null) {
                    $entries[] = $this->entry(
                        'consult-response-'.$consult->getKey(),
                        'referral',
                        'Referral',
                        $consult->response_date,
                        $consult->responseRecordedBy?->name
                            ?? $consult->expert?->name
                            ?? $consult->expert_name
                            ?? 'Expert',
                        [
                            ['label' => 'Response', 'value' => 'Expert response received'],
                            ...($consult->finding_summary ? [
                                ['label' => 'Finding', 'value' => $consult->finding_summary],
                            ] : []),
                        ],
                        $consult->finding_details,
                    );
                }
            }
        }

        if (AerialSwitch::enabled() && $report->relationLoaded('aerialAnalysisHistory')) {
            $floor = (float) config('caneguard.aerial.min_canopy_coverage_percent', 10);
            foreach ($report->aerialAnalysisHistory as $analysis) {
                if ($analysis->removed_at !== null) {
                    $entries[] = $this->entry(
                        'aerial-remove-'.$analysis->uuid,
                        'aerial',
                        'Aerial check',
                        $analysis->removed_at,
                        $analysis->remover?->name ?? 'Office reviewer',
                        [
                            ['label' => 'Action', 'value' => 'Aerial check removed from case'],
                        ],
                    );
                }

                $enough = $analysis->canopy_coverage_percent >= $floor;
                $summary = $enough
                    ? round($analysis->abnormal_canopy_percent).'% abnormal-looking within detected canopy ('.round($analysis->canopy_coverage_percent).'% estimated canopy of whole photo)'
                    : 'Not enough detected canopy to split shares ('.round($analysis->canopy_coverage_percent).'% estimated canopy of whole photo)';

                $entries[] = $this->entry(
                    'aerial-upload-'.$analysis->uuid,
                    'aerial',
                    'Aerial check (AI)',
                    $analysis->created_at,
                    $analysis->uploader?->name ?? 'Office reviewer',
                    [
                        ['label' => 'Action', 'value' => 'Aerial photo analyzed by AI model'],
                        ['label' => 'AI result', 'value' => $summary],
                        ['label' => 'AI model', 'value' => $analysis->model_version],
                    ],
                );
            }
        }

        if ($report->relationLoaded('detailRequests')) {
            foreach ($report->detailRequests as $detailRequest) {
                $entries[] = $this->entry(
                    'details-requested-'.$detailRequest->uuid,
                    'detail_request',
                    'Details requested',
                    $detailRequest->requested_at,
                    $detailRequest->requestedBy?->name ?? 'Office reviewer',
                    [['label' => 'Details', 'value' => ucfirst($detailRequest->fieldNames())]],
                    $detailRequest->message,
                );
                if ($detailRequest->answered_at !== null) {
                    $entries[] = $this->entry(
                        'details-received-'.$detailRequest->uuid,
                        'detail_request',
                        'Details received',
                        $detailRequest->answered_at,
                        $detailRequest->answeredBy?->name ?? 'Field reporter',
                        collect($detailRequest->answers ?? [])
                            ->map(fn (array $answer, string $field): array => [
                                'label' => ucfirst(ReportDetailRequest::FIELD_LABELS[$field] ?? $field),
                                'value' => in_array($field, $detailRequest->ignored_fields ?? [], true)
                                    ? 'Not applied (corrected by office)'
                                    : (isset($answer['value']) ? $answer['value'] : "Planter doesn't know"),
                            ])
                            ->values()
                            ->all(),
                    );
                }
            }
        }

        usort($entries, function (array $left, array $right): int {
            return strcmp($right['timestamp'], $left['timestamp']);
        });

        $sources = [
            'review_events' => Schema::hasTable('report_review_events')
                && $report->relationLoaded('reviewEvents'),
            'corrections' => Schema::hasTable('report_audits')
                && $report->relationLoaded('audits'),
            'assignments' => Schema::hasTable('field_validation_assignments')
                && ($report->relationLoaded('fieldValidationAssignments')
                    || $report->relationLoaded('fieldValidationAssignment')),
            'consults' => Schema::hasTable('report_referrals')
                && $report->relationLoaded('referrals'),
        ];

        return [
            'entries' => $entries,
            'available' => ! in_array(false, $sources, true),
            'sources' => $sources,
        ];
    }

    /**
     * @param  array<int, array{label: string, value: string|null}>  $fields
     * @return array<string, mixed>
     */
    private function entry(
        string $id,
        string $type,
        string $typeLabel,
        mixed $timestamp,
        string $actor,
        array $fields,
        ?string $notes = null,
    ): array {
        return [
            'id' => $id,
            'type' => $type,
            'type_label' => $typeLabel,
            'timestamp' => $timestamp?->utc()->toISOString() ?? '',
            'actor' => $actor,
            'fields' => $fields,
            'notes' => $notes,
        ];
    }

    private function label(?string $value): string
    {
        return $value === null ? '' : str_replace('_', ' ', ucfirst($value));
    }

    private function value(mixed $value): string
    {
        if ($value === null || $value === '') {
            return 'Not provided';
        }

        if (is_bool($value)) {
            return $value ? 'Yes' : 'No';
        }

        // Invite issuance audits store structured before/after metadata. Keep
        // their history readable instead of failing the case detail response.
        if (is_array($value)) {
            return json_encode($value, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
        }

        return (string) $value;
    }
}
