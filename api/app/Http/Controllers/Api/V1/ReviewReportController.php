<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Notifications\CreateLifecycleNotifications;
use App\Actions\Reports\BuildReportCaseHistory;
use App\Actions\Reports\ChangeReportPriority;
use App\Actions\Reports\RecordReportReviewEvent;
use App\Http\Controllers\Controller;
use App\Http\Requests\ReviewReportRequest;
use App\Http\Resources\ReportResource;
use App\Models\Advisory;
use App\Models\FieldValidationAssignment;
use App\Models\Report;
use App\Models\ReportAudit;
use App\Models\User;
use App\Security\DistrictAccess;
use App\Support\AerialSwitch;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\ValidationException;

class ReviewReportController extends Controller
{
    /**
     * Apply an explicit office review without coupling verification to closure.
     *
     * The legacy `status` input is kept as a compatibility path for old
     * clients. New inputs update only the dimensions they include.
     */
    public function __invoke(
        ReviewReportRequest $request,
        Report $report,
        CreateLifecycleNotifications $notifications,
        RecordReportReviewEvent $recordReviewEvent,
    ): JsonResponse {
        $data = $request->validated();

        $advisoryForDelivery = null;
        $updated = DB::transaction(function () use ($request, $report, $data, $notifications, $recordReviewEvent, &$advisoryForDelivery): Report {
            $locked = Report::query()
                ->lockForUpdate()
                ->findOrFail($report->getKey());

            // 423 is distinct from the 409 version conflict: the case is
            // not stale, another reviewer holds it right now.
            abort_if($locked->reviewClaimedByAnother($request->user()), 423, 'This case is being reviewed by another reviewer.');

            abort_unless(
                $locked->lock_version === $data['expected_version'],
                409,
            );

            $hasIndependentLifecycle = collect([
                'case_state',
                'verification_outcome',
                'field_validation_state',
                'field_validation_assignee_uuid',
                'field_validation_target_date',
                'action_taken',
                'follow_up',
            ])->contains(
                fn (string $key): bool => array_key_exists($key, $data),
            );

            $followUp = is_array($data['follow_up'] ?? null) ? $data['follow_up'] : null;
            $followUpRequested = $followUp !== null;
            // Rounds are sequential: only one can be in flight, and completed
            // rounds are permanent history the office never edits or removes.
            $existingAssignment = $locked->activeFieldValidationAssignment();
            // Re-pointing an advisory check-back round is not a new verification
            // decision, so it must not reset the staff verdict either.
            $preservesVerification = $followUpRequested
                || $existingAssignment?->purpose === FieldValidationAssignment::PURPOSE_ADVISORY_FOLLOW_UP;

            if (array_key_exists('status', $data) && ! $hasIndependentLifecycle) {
                $legacyLifecycle = Report::lifecycleForReviewStatus($data['status']);
                $reviewUpdate = [
                    'review_status' => $data['status'],
                    'case_state' => $legacyLifecycle['case_state'],
                    'verification_outcome' => $legacyLifecycle['verification_outcome'],
                ];
            } else {
                $lifecycle = $locked->lifecycleSnapshot();

                foreach ([
                    'case_state',
                    'verification_outcome',
                ] as $dimension) {
                    if (array_key_exists($dimension, $data)) {
                        $lifecycle[$dimension] = $data[$dimension];
                    }
                }

                $assignmentSelected = ($data['field_validation_state'] ?? null)
                    === Report::FIELD_VALIDATION_STATE_ASSIGNED
                    || filled($data['field_validation_assignee_uuid'] ?? null)
                    || $followUpRequested;
                if ($assignmentSelected) {
                    $lifecycle['field_validation_state'] = Report::FIELD_VALIDATION_STATE_ASSIGNED;
                    // A check-back after an advisory never rewrites the verification outcome.
                    if (! $preservesVerification) {
                        $lifecycle['verification_outcome'] = Report::VERIFICATION_OUTCOME_NOT_DETERMINED;
                    }
                } elseif (array_key_exists('field_validation_state', $data)) {
                    $lifecycle['field_validation_state'] = $data['field_validation_state'];
                }

                $reviewUpdate = [
                    'review_status' => Report::legacyReviewStatusForLifecycle($lifecycle),
                ];

                foreach ([
                    'case_state',
                    'verification_outcome',
                    'field_validation_state',
                ] as $dimension) {
                    if (array_key_exists($dimension, $data)
                        || ($dimension === 'field_validation_state' && $assignmentSelected)
                        || ($dimension === 'verification_outcome' && $assignmentSelected && ! $preservesVerification)
                    ) {
                        $reviewUpdate[$dimension] = $lifecycle[$dimension];
                    }
                }
            }

            $assignmentSelected = ($reviewUpdate['field_validation_state'] ?? null)
                === Report::FIELD_VALIDATION_STATE_ASSIGNED;
            if ($assignmentSelected
                && ($reviewUpdate['case_state'] ?? $locked->lifecycleSnapshot()['case_state'])
                    !== Report::CASE_STATE_OPEN
            ) {
                throw ValidationException::withMessages([
                    'field_validation_state' => 'Only open cases can be assigned for field validation.',
                ]);
            }
            $assignmentRemoved = ($reviewUpdate['field_validation_state'] ?? null)
                === Report::FIELD_VALIDATION_STATE_UNASSIGNED
                && array_key_exists('field_validation_state', $reviewUpdate);
            $assignmentForNotification = null;
            $assignmentWasChanged = false;
            $targetVisitDateChanged = false;
            $previousTargetVisitDate = $existingAssignment?->target_visit_date?->format('Y-m-d');
            $previousAssigneeId = $existingAssignment?->assignee_id;

            if ($followUpRequested && $existingAssignment !== null) {
                throw ValidationException::withMessages([
                    'follow_up' => 'A visit is already in progress for this case. Reschedule or withdraw it before scheduling another.',
                ]);
            }
            if ($assignmentRemoved
                && $existingAssignment === null
                && $locked->fieldValidationAssignments()->whereHas('completion')->exists()
            ) {
                throw ValidationException::withMessages([
                    'field_validation_state' => 'Completed validation evidence cannot be reassigned or removed.',
                ]);
            }
            if ($followUpRequested) {
                $reviewUpdate['scheduled_revisit'] = true;
            } elseif ($assignmentRemoved) {
                $reviewUpdate['scheduled_revisit'] = false;
            }

            // Notes are additive: a blank or null note leaves the saved one
            // alone, and removing it takes the explicit clear flag.
            if (filled($data['notes'] ?? null) && trim((string) $data['notes']) !== '') {
                $reviewUpdate['review_notes'] = $data['notes'];
            } elseif (($data['clear_review_notes'] ?? false) === true) {
                $reviewUpdate['review_notes'] = null;
            }

            foreach ([
                'authority_classified_condition' => 'authority_classified_condition',
                'action_taken' => 'action_taken',
            ] as $input => $column) {
                if (array_key_exists($input, $data)) {
                    $reviewUpdate[$column] = $data[$input];
                }
            }

            if (array_key_exists('advisory_uuid', $data) || array_key_exists('advisory_id', $data)) {
                $advisoryForDelivery = null;
                if (filled($data['advisory_uuid'] ?? null) || filled($data['advisory_id'] ?? null)) {
                    $selectedAdvisory = Advisory::query()
                        ->withTrashed()
                        ->lockForUpdate()
                        ->when(
                            filled($data['advisory_uuid'] ?? null),
                            fn ($query) => $query->where('uuid', $data['advisory_uuid']),
                            fn ($query) => $query->whereKey($data['advisory_id']),
                        )
                        ->firstOrFail();
                    // Re-checked under the lock: it may have been archived since validation.
                    if ($selectedAdvisory->isRemovedFromLibrary()) {
                        throw ValidationException::withMessages(['advisory_uuid' => Advisory::REMOVED_FROM_LIBRARY_MESSAGE]);
                    }
                    abort_unless($selectedAdvisory->status === Advisory::STATUS_VALIDATED, 422, 'Only a validated advisory can be delivered to a field reporter.');
                    $sameDeliveredAdvisory = (string) $locked->advisory_id === (string) $selectedAdvisory->getKey()
                        && in_array($locked->advisory_delivery_state, [
                            Report::ADVISORY_DELIVERY_DELIVERED,
                            Report::ADVISORY_DELIVERY_ACKNOWLEDGED,
                        ], true);
                    if (! $sameDeliveredAdvisory) {
                        $advisoryForDelivery = $selectedAdvisory;
                        $reviewUpdate['advisory_id'] = $selectedAdvisory->getKey();
                        // Freeze the wording sent now; later library edits never rewrite this case.
                        $reviewUpdate['advisory_title_snapshot'] = $selectedAdvisory->title;
                        $reviewUpdate['advisory_content_snapshot'] = $selectedAdvisory->content;
                        $reviewUpdate['advisory_selected_by_id'] = $request->user()->getKey();
                        $reviewUpdate['advisory_selected_at'] = now()->utc();
                        $reviewUpdate['advisory_delivery_state'] = Report::ADVISORY_DELIVERY_PENDING;
                        $reviewUpdate['advisory_delivered_at'] = null;
                        $reviewUpdate['advisory_acknowledged_at'] = null;
                    }
                } else {
                    $reviewUpdate['advisory_id'] = null;
                    $reviewUpdate['advisory_title_snapshot'] = null;
                    $reviewUpdate['advisory_content_snapshot'] = null;
                    $reviewUpdate['advisory_selected_by_id'] = null;
                    $reviewUpdate['advisory_selected_at'] = null;
                    $reviewUpdate['advisory_delivery_state'] = Report::ADVISORY_DELIVERY_NOT_SELECTED;
                    $reviewUpdate['advisory_delivered_at'] = null;
                    $reviewUpdate['advisory_acknowledged_at'] = null;
                }
            }

            $reviewUpdate['reviewer_id'] = $request->user()->getKey();
            $reviewUpdate['reviewed_at'] = now()->utc();
            $reviewUpdate['first_reviewed_at'] = $locked->first_reviewed_at
                ?? $reviewUpdate['reviewed_at'];
            $reviewUpdate['lock_version'] = $locked->lock_version + 1;
            // A saved review picks the case up where the handoff left it.
            $reviewUpdate['review_handoff_note'] = null;
            $reviewUpdate['review_handoff_by_id'] = null;
            $reviewUpdate['review_handoff_at'] = null;

            $this->applyMetadataCorrections(
                $locked,
                $data['metadata_corrections'] ?? [],
                $data['correction_reason'] ?? null,
                $request->user()->getKey(),
                $reviewUpdate['reviewed_at'],
            );

            if (($reviewUpdate['case_state'] ?? null) === Report::CASE_STATE_CLOSED) {
                ChangeReportPriority::record($locked, $request->user(), false, 'Case closed.');
            }

            // The new round is inserted below, after this write. Reopening
            // must not reconcile field_validation_state against the old,
            // closed round first and overwrite the assignment being made.
            $locked->skipReopenReconciliation = $assignmentSelected;
            try {
                $locked->update($reviewUpdate);
            } finally {
                $locked->skipReopenReconciliation = false;
            }

            $advisorySnapshot = $this->advisorySnapshot($locked, $data);
            $reviewEvent = $recordReviewEvent->record($locked, [
                ...$advisorySnapshot,
                'actor_id' => $request->user()->getKey(),
                'action_taken' => $reviewUpdate['action_taken'] ?? $locked->action_taken,
                'authority_classified_condition' => $reviewUpdate['authority_classified_condition'] ?? $locked->authority_classified_condition,
                'verification_outcome' => $reviewUpdate['verification_outcome'] ?? $locked->verification_outcome,
                'notes' => $reviewUpdate['review_notes'] ?? null,
                'case_state' => $reviewUpdate['case_state'] ?? $locked->case_state,
                'created_at' => $reviewUpdate['reviewed_at'],
            ]);

            if ($assignmentSelected) {
                $assignee = User::query()
                    ->where('uuid', $followUpRequested
                        ? $followUp['assignee_uuid']
                        : $data['field_validation_assignee_uuid'])
                    ->where('role', User::ROLE_FIELD_REPORTER)
                    ->firstOrFail();
                abort_unless(app(DistrictAccess::class)->allows($assignee, $locked->district_id), 403);
                $targetInput = $followUpRequested
                    ? array_key_exists('target_visit_date', $followUp)
                    : array_key_exists('field_validation_target_date', $data);
                $targetVisitDate = $targetInput
                    ? ($followUpRequested ? $followUp['target_visit_date'] : $data['field_validation_target_date'])
                    : $existingAssignment?->target_visit_date?->format('Y-m-d');

                if ($existingAssignment === null) {
                    $roundNumber = ((int) $locked->fieldValidationAssignments()->max('round_number')) + 1;
                    $assignmentForNotification = $locked->fieldValidationAssignments()->create([
                        'round_number' => $roundNumber,
                        'purpose' => match (true) {
                            $followUpRequested => FieldValidationAssignment::PURPOSE_ADVISORY_FOLLOW_UP,
                            $roundNumber === 1 => FieldValidationAssignment::PURPOSE_INITIAL_VALIDATION,
                            default => FieldValidationAssignment::PURPOSE_FIELD_CHECK,
                        },
                        'assignee_id' => $assignee->getKey(),
                        'assigned_by_id' => $request->user()->getKey(),
                        'triggered_by_review_event_id' => $reviewEvent?->getKey(),
                        'target_visit_date' => $targetVisitDate,
                        'activated_at' => $reviewUpdate['reviewed_at'],
                    ]);
                } else {
                    $existingAssignment->update([
                        'assignee_id' => $assignee->getKey(),
                        'assigned_by_id' => $request->user()->getKey(),
                        'target_visit_date' => $targetVisitDate,
                    ]);
                    $assignmentForNotification = $existingAssignment;
                }
                $targetVisitDateChanged = $existingAssignment !== null
                    && $previousTargetVisitDate !== $assignmentForNotification->target_visit_date?->format('Y-m-d');
                $assignmentWasChanged = $existingAssignment === null
                    || (string) $previousAssigneeId !== (string) $assignmentForNotification->assignee_id
                    || $targetVisitDateChanged;
                if ($targetVisitDateChanged) {
                    ReportAudit::query()->create([
                        'report_id' => $locked->getKey(),
                        'actor_id' => $request->user()->getKey(),
                        'field' => 'field_validation_target_date',
                        'original_value' => $previousTargetVisitDate,
                        'corrected_value' => $assignmentForNotification->target_visit_date?->format('Y-m-d'),
                        'reason' => trim((string) ($data['correction_reason'] ?? ''))
                            ?: 'Target visit date updated during office review.',
                        'created_at' => $reviewUpdate['reviewed_at'],
                    ]);
                }
            } elseif ($assignmentRemoved) {
                $existingAssignment?->delete();
            }

            if ($assignmentForNotification && $assignmentWasChanged) {
                if ($existingAssignment === null) {
                    $notifications->assignmentCreated($assignmentForNotification);
                } else {
                    $changeKey = $assignmentForNotification->updated_at?->utc()->toISOString() ?? (string) $locked->lock_version;
                    $notifications->assignmentChanged($assignmentForNotification, $changeKey);
                    if ((string) $previousAssigneeId !== (string) $assignmentForNotification->assignee_id) {
                        $previousAssignee = User::query()->find($previousAssigneeId);
                        if ($previousAssignee !== null) {
                            $notifications->assignmentReassignedAway(
                                $assignmentForNotification,
                                $previousAssignee,
                                $changeKey,
                            );
                        }
                    }
                }
            }

            if (! $assignmentSelected
                && $advisoryForDelivery === null
                && $this->isFinalOfficeReview($data, $reviewUpdate)
            ) {
                $notifications->officeReviewCompleted($locked);
            }

            return $locked;
        }, attempts: 3);

        if ($advisoryForDelivery !== null) {
            $notifications->advisorySelected($updated, $advisoryForDelivery);
            $updated->refresh();
        }

        $resource = new ReportResource($updated->load([
            'reporter',
            'reviewer',
            'advisory',
            'canonicalReport',
            'affectedFieldSurveys.inspector',
            'attachedFieldSurvey.inspector',
            'activeFarmerLinks.farmer',
            'classScores',
            'symptoms',
            'qualityWarnings',
            'referral.referredBy',
            'referral.expert',
            'referral.responseRecordedBy',
            'referral.findingRecordedBy',
            'referral.officeReviewer',
            'referrals.expert',
            'referral.symptomFindings',
            'referrals.symptomFindings',
            'audits.actor',
            ...$this->reviewEventRelations(),
            ...AerialSwitch::relations(),
        ]));

        return $resource->response()->header('Cache-Control', 'private, no-store');
    }

    /**
     * The advisory wording this decision sent, frozen on its review event so a
     * later advisory never rewrites what an earlier round delivered.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function advisorySnapshot(Report $report, array $data): array
    {
        $sendsAdvisory = filled($data['advisory_uuid'] ?? null)
            || filled($data['advisory_id'] ?? null)
            || ($data['action_taken'] ?? null) === Report::ACTION_ADVISORY_PROVIDED;
        if (! $sendsAdvisory || $report->advisory_id === null) {
            return [];
        }

        return [
            'advisory_id' => $report->advisory_id,
            'advisory_title_snapshot' => $report->advisory_title_snapshot,
            'advisory_content_snapshot' => $report->advisory_content_snapshot,
        ];
    }

    /**
     * Review history is optional while older deployments catch up to the
     * migration that introduced it.
     *
     * @return array<int, string>
     */
    private function reviewEventRelations(): array
    {
        $relations = app(BuildReportCaseHistory::class)->relations();

        if (Schema::hasTable('report_review_events')) {
            $relations[] = 'reviewEvents.actor';
        }

        return array_values(array_unique($relations));
    }

    /**
     * A review is attention-worthy only when it records a final office
     * finding/disposition. Notes and metadata corrections remain quiet.
     *
     * @param  array<string, mixed>  $data
     * @param  array<string, mixed>  $reviewUpdate
     */
    private function isFinalOfficeReview(array $data, array $reviewUpdate): bool
    {
        if (($reviewUpdate['case_state'] ?? null) === Report::CASE_STATE_CLOSED) {
            return true;
        }

        if (in_array($data['status'] ?? null, [
            Report::STATUS_VERIFIED_BY_STAFF,
            Report::STATUS_UNABLE_TO_VERIFY,
            Report::STATUS_RESOLVED,
        ], true)) {
            return true;
        }

        if (array_key_exists('verification_outcome', $data)
            && $data['verification_outcome'] !== Report::VERIFICATION_OUTCOME_NOT_DETERMINED
        ) {
            return true;
        }

        return array_key_exists('action_taken', $data)
            && $data['action_taken'] !== null
            && $data['action_taken'] !== Report::ACTION_REFERRED_FOR_EXPERT_VALIDATION;
    }

    /**
     * Corrected value field => the provenance field that must follow it.
     *
     * @var array<string, string>
     */
    private const MEASUREMENT_FIELDS = [
        'plot_area_hectares' => 'plot_area_measurement',
        'affected_area_hectares' => 'affected_area_measurement',
        'affected_portion_percent' => 'affected_portion_measurement',
    ];

    /**
     * @param  array<string, mixed>  $corrections
     */
    private function applyMetadataCorrections(
        Report $report,
        array $corrections,
        ?string $reason,
        int|string $actorId,
        mixed $timestamp,
    ): void {
        if ($corrections === []) {
            return;
        }

        foreach ($corrections as $field => $correctedValue) {
            $correctedValue = $this->normalizeCorrectionValue($field, $correctedValue);
            $originalValue = $report->getAttribute($field);

            if ($this->sameValue($originalValue, $correctedValue)) {
                continue;
            }

            ReportAudit::query()->create([
                'report_id' => $report->getKey(),
                'actor_id' => $actorId,
                'field' => $field,
                'original_value' => $originalValue,
                'corrected_value' => $correctedValue,
                'reason' => (string) $reason,
                'created_at' => $timestamp,
            ]);

            $report->setAttribute($field, $correctedValue);
        }

        // A corrected figure and its provenance are one fact. Every correction
        // of a measured field re-derives its measurement in the same write, even
        // when the figure itself is unchanged, so an office edit can never leave
        // a number marked not measured or an empty value marked measured. This
        // runs inside the review transaction, so both land together or not at all.
        foreach (self::MEASUREMENT_FIELDS as $valueField => $measurementField) {
            if (! array_key_exists($valueField, $corrections)) {
                continue;
            }

            $report->setAttribute(
                $measurementField,
                $report->getAttribute($valueField) === null
                    ? Report::MEASUREMENT_NOT_MEASURED
                    : Report::MEASUREMENT_MEASURED,
            );
        }
    }

    private function normalizeCorrectionValue(string $field, mixed $value): mixed
    {
        if (! is_string($value)) {
            return $value;
        }

        if (! in_array($field, [
            'barangay',
            'farmer_or_farm_owner_name',
            'province',
            'municipality',
            'location_source',
        ], true)) {
            return $value;
        }

        $trimmed = trim($value);

        return $trimmed === '' && $field !== 'barangay' ? null : $trimmed;
    }

    private function sameValue(mixed $original, mixed $corrected): bool
    {
        if ($original === null || $corrected === null) {
            return $original === $corrected;
        }

        if (is_numeric($original) && is_numeric($corrected)) {
            return (float) $original === (float) $corrected;
        }

        return (string) $original === (string) $corrected;
    }
}
