<?php

namespace App\Models;

use App\Actions\Reports\CloseOpenDetailRequests;
use App\Actions\Reports\CloseOpenFollowUpAssignments;
use App\Contracts\MobileReportUploadContract;
use App\Contracts\MobileReportUploadV2Contract;
use App\Contracts\ReportLifecycleContract;
use App\Security\DistrictAccess;
use Carbon\CarbonImmutable;
use Database\Factories\ReportFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

#[Fillable([
    'uuid',
    'origin',
    'reference_code',
    'reporter_id',
    'district_id',
    'client_uuid',
    'scan_record_client_uuid',
    'field_survey_client_uuid',
    'farmer_link_outcome',
    'farmer_link_reason_code',
    'farmer_link_message',
    'barangay',
    'farmer_or_farm_owner_name',
    'province',
    'municipality',
    'final_latitude',
    'final_longitude',
    'location_source',
    'location_unavailable_reason',
    'gps_accuracy',
    'observed_at',
    'sugarcane_variety',
    'crop_age',
    'cane_class',
    'plot_area_hectares',
    'plot_area_measurement',
    'affected_area_hectares',
    'affected_area_measurement',
    'affected_portion_percent',
    'affected_portion_measurement',
    'field_notes',
    'mismatch_reported',
    'reporter_suspected_condition',
    'reporter_observation_text',
    'image_path',
    'image_mime_type',
    'image_size_bytes',
    'image_source_type',
    'source_width',
    'source_height',
    'predicted_label',
    'confidence',
    'checklist_consistency',
    'reported_severity',
    'model_version',
    'preprocess_ms',
    'inference_ms',
    'total_ms',
    'captured_at',
    'submitted_at',
    'review_status',
    'case_state',
    'verification_outcome',
    'field_validation_state',
    'referral_state',
    'advisory_id',
    'advisory_title_snapshot',
    'advisory_content_snapshot',
    'advisory_selected_by_id',
    'advisory_selected_at',
    'advisory_delivery_state',
    'advisory_delivered_at',
    'advisory_acknowledged_at',
    'action_taken',
    'review_notes',
    'authority_classified_condition',
    'reviewer_id',
    'reviewed_at',
    'first_reviewed_at',
    'scheduled_revisit',
    'lock_version',
    'review_claimed_by_id',
    'review_claimed_at',
    'review_claim_expires_at',
    'review_handoff_note',
    'review_handoff_by_id',
    'review_handoff_at',
    'canonical_report_id',
])]
class Report extends Model
{
    public const FARMER_LINK_LINKED = 'linked';

    public const FARMER_LINK_REJECTED = 'rejected';

    public const FARMER_LINK_NOT_REQUESTED = 'not_requested';

    /** @use HasFactory<ReportFactory> */
    use HasFactory, HasUuids;

    protected $dateFormat = 'Y-m-d H:i:s.v';

    public const LABEL_HEALTHY = 'healthy';

    public const LABEL_MOSAIC = 'mosaic';

    public const LABEL_RUST = 'rust';

    public const LABEL_SMUT = 'smut';

    /** Model V2 label; accepted where an on-device result is carried (farmer inquiries). */
    public const LABEL_RSSI = 'rssi';

    public const ORIGIN_MOBILE = 'mobile';

    public const ORIGIN_OFFICE = 'office';

    /** Chart and API bucket for a case that has no AI prediction (office-born without a scan). */
    public const NO_AI_SCAN = 'no_ai_scan';

    /** Printed label for that same case, wherever a reader names the possible condition. */
    public const NO_AI_SCAN_LABEL = 'No AI scan';

    /** Stable free-text value used when Mobile reports RSSI as field evidence. */
    public const REPORTER_CONCERN_RSSI = 'RSSI';

    /** D-01: explicit provenance for a reported affected-area value. */
    public const MEASUREMENT_MEASURED = 'measured';

    public const MEASUREMENT_NOT_MEASURED = 'not_measured';

    /** D-02: a location that was deliberately not captured before submission. */
    public const LOCATION_SOURCE_UNAVAILABLE = 'unavailable';

    public const LOCATION_SOURCE_GPS = 'gps';

    public const LOCATION_SOURCE_MANUAL_MAP = 'manual_map';

    public const LOCATION_UNAVAILABLE_REASON_PERMISSION_DENIED = 'permission_denied';

    public const LOCATION_UNAVAILABLE_REASON_SERVICES_UNAVAILABLE = 'services_unavailable';

    public const LOCATION_UNAVAILABLE_REASON_LOW_ACCURACY = 'low_accuracy';

    public const LOCATION_UNAVAILABLE_REASON_OFFLINE_NO_MAP = 'offline_no_map';

    public const LOCATION_UNAVAILABLE_REASON_OTHER = 'other';

    public const AUTHORITY_CONDITION_HEALTHY = 'healthy';

    public const AUTHORITY_CONDITION_SMUT = 'smut';

    public const AUTHORITY_CONDITION_MOSAIC = 'mosaic';

    public const AUTHORITY_CONDITION_RUST = 'rust';

    public const AUTHORITY_CONDITION_RSSI = 'rssi';

    public const AUTHORITY_CONDITION_DOWNY_MILDEW = 'downy_mildew';

    public const AUTHORITY_CONDITION_MIXED_OR_MULTIPLE = 'mixed_or_multiple';

    public const AUTHORITY_CONDITION_UNABLE_TO_CLASSIFY = 'unable_to_classify';

    public const STATUS_SUBMITTED_UNVERIFIED = 'submitted_unverified';

    public const STATUS_FOR_FIELD_VALIDATION = 'for_field_validation';

    public const STATUS_VERIFIED_BY_STAFF = 'verified_by_staff';

    public const STATUS_UNABLE_TO_VERIFY = 'unable_to_verify';

    public const STATUS_RESOLVED = 'resolved';

    public const QUEUE_NEEDS_REVIEW = 'needs_review';

    public const QUEUE_NEEDS_VISIT = 'needs_visit';

    public const QUEUE_FOLLOW_UP_DUE = 'follow_up_due';

    /** Open, incomplete assignments whose target date is today or later. */
    public const QUEUE_UPCOMING = 'upcoming';

    /** Open, unverified cases with no active field or expert work. */
    public const QUEUE_UNVERIFIED_NO_ACTIVE_WORK = 'unverified_no_active_work';

    public const CASE_STATE_OPEN = 'open';

    /** Close through Eloquent only: query-builder mass updates bypass the `updated` event that closes open detail requests. */
    public const CASE_STATE_CLOSED = 'closed';

    public const VERIFICATION_OUTCOME_NOT_DETERMINED = 'not_determined';

    public const VERIFICATION_OUTCOME_VERIFIED = 'verified';

    public const VERIFICATION_OUTCOME_UNABLE_TO_VERIFY = 'unable_to_verify';

    public const FIELD_VALIDATION_STATE_UNASSIGNED = 'unassigned';

    public const FIELD_VALIDATION_STATE_ASSIGNED = 'assigned';

    public const FIELD_VALIDATION_STATE_IN_PROGRESS = 'in_progress';

    public const FIELD_VALIDATION_STATE_COMPLETED = 'completed';

    /** Reviewer queue workflow states derived with a fixed precedence. */
    public const WORKFLOW_STATUS_NEEDS_REVIEW = 'needs_review';

    public const WORKFLOW_STATUS_UNDER_REVIEW = 'under_review';

    public const WORKFLOW_STATUS_FIELD_VALIDATION = 'field_validation';

    public const WORKFLOW_STATUS_REFERRED = 'referred';

    public const WORKFLOW_STATUS_FOLLOW_UP = 'follow_up';

    public const WORKFLOW_STATUS_RESOLVED = 'resolved';

    public const REFERRAL_STATE_NOT_REFERRED = 'not_referred';

    public const REFERRAL_STATE_REFERRED = 'referred';

    public const REFERRAL_STATE_EXPERT_RESPONSE_RECEIVED = 'expert_response_received';

    public const ACTION_ADVISORY_PROVIDED = 'advisory_provided';

    public const ACTION_TECHNICAL_ASSISTANCE_PROVIDED = 'technical_assistance_provided';

    public const ACTION_REFERRED_FOR_EXPERT_VALIDATION = 'referred_for_expert_validation';

    public const ACTION_NO_FURTHER_ACTION_REQUIRED = 'no_further_action_required';

    public const ADVISORY_DELIVERY_NOT_SELECTED = 'not_selected';

    public const ADVISORY_DELIVERY_PENDING = 'pending';

    public const ADVISORY_DELIVERY_DELIVERED = 'delivered';

    public const ADVISORY_DELIVERY_ACKNOWLEDGED = 'acknowledged';

    /** Stable marker for one advisory selection, stored in its notification. */
    public static function selectionGeneration(?\DateTimeInterface $selectedAt): ?string
    {
        return $selectedAt === null
            ? null
            : CarbonImmutable::instance($selectedAt)->utc()->format('Y-m-d\TH:i:s.v\Z');
    }

    public const AUDIT_FIELD_CANONICAL_REPORT = 'canonical_report_id';

    /**
     * Resolve the recorded measurement provenance for affected area.
     *
     * Rows written before D-01 have no explicit provenance, so a stored number
     * reads as measured and a missing number reads as not measured.
     */
    public function affectedAreaMeasurement(): string
    {
        return $this->affected_area_measurement
            ?? ($this->affected_area_hectares === null
                ? self::MEASUREMENT_NOT_MEASURED
                : self::MEASUREMENT_MEASURED);
    }

    /** @see affectedAreaMeasurement() */
    public function plotAreaMeasurement(): string
    {
        return $this->plot_area_measurement
            ?? ($this->plot_area_hectares === null
                ? self::MEASUREMENT_NOT_MEASURED
                : self::MEASUREMENT_MEASURED);
    }

    /** @see affectedAreaMeasurement() */
    public function affectedPortionMeasurement(): string
    {
        return $this->affected_portion_measurement
            ?? ($this->affected_portion_percent === null
                ? self::MEASUREMENT_NOT_MEASURED
                : self::MEASUREMENT_MEASURED);
    }

    /** True when the reporter submitted without an exact coordinate on purpose. */
    public function hasLocationUnavailable(): bool
    {
        return $this->location_source === self::LOCATION_SOURCE_UNAVAILABLE;
    }

    /**
     * Evidence submitted by Mobile is immutable after the report is created.
     * Operational metadata uses the explicit audited correction path instead.
     *
     * @return array<int, string>
     */
    public static function immutableEvidenceAttributes(): array
    {
        return [
            'uuid',
            'reference_code',
            'reporter_id',
            'client_uuid',
            'scan_record_client_uuid',
            'field_survey_client_uuid',
            'image_path',
            'image_mime_type',
            'image_size_bytes',
            'image_source_type',
            'source_width',
            'source_height',
            'predicted_label',
            'confidence',
            'checklist_consistency',
            'reported_severity',
            'model_version',
            'preprocess_ms',
            'inference_ms',
            'total_ms',
            'captured_at',
            'observed_at',
            'submitted_at',
            'mismatch_reported',
            'reporter_suspected_condition',
            'field_notes',
            'reporter_observation_text',
        ];
    }

    /**
     * Columns that make up a case's reportable evidence: the synchronized
     * evidence plus the office decisions a weekly report states. Deliberately
     * excludes review leases, read/claim timestamps and updated_at, which move
     * when someone merely opens a case.
     *
     * @return array<int, string>
     */
    public static function weeklyReportEvidenceAttributes(): array
    {
        return [
            ...self::immutableEvidenceAttributes(),
            'district_id',
            'barangay',
            'municipality',
            'province',
            'farmer_or_farm_owner_name',
            'plot_area_hectares',
            'affected_area_hectares',
            'affected_portion_percent',
            'review_status',
            'case_state',
            'verification_outcome',
            'field_validation_state',
            'authority_classified_condition',
            'action_taken',
            'advisory_id',
            'advisory_delivery_state',
            'scheduled_revisit',
            'reviewed_at',
        ];
    }

    /**
     * Set by a write that creates the new assignment itself, so reopening does
     * not reconcile field_validation_state against the retired round first.
     */
    public bool $skipReopenReconciliation = false;

    protected static function booted(): void
    {
        static::creating(function (self $report): void {
            $reviewStatus = $report->getAttribute('review_status')
                ?? self::STATUS_SUBMITTED_UNVERIFIED;

            foreach (self::lifecycleForReviewStatus((string) $reviewStatus) as $attribute => $value) {
                if ($report->getAttribute($attribute) === null) {
                    $report->setAttribute($attribute, $value);
                }
            }
        });

        // Every close path ends here, inside the transaction and row lock the
        // path already holds, so no path can leave a request open on a closed case.
        static::updated(function (self $report): void {
            if ($report->wasChanged('case_state') && $report->case_state === self::CASE_STATE_CLOSED) {
                app(CloseOpenDetailRequests::class)->handle($report, now()->utc());
                app(CloseOpenFollowUpAssignments::class)->handle($report, now()->utc());
            }
            if ($report->wasChanged('case_state')
                && $report->case_state === self::CASE_STATE_OPEN
                && ! $report->skipReopenReconciliation
            ) {
                app(CloseOpenFollowUpAssignments::class)->reconcileAfterReopen($report);
            }
        });

        static::updating(function (self $report): void {
            $changedEvidence = array_values(array_intersect(
                array_keys($report->getDirty()),
                self::immutableEvidenceAttributes(),
            ));

            if ($changedEvidence !== []) {
                throw new \LogicException(
                    'Synchronized report evidence is immutable: '
                    .implode(', ', $changedEvidence),
                );
            }
        });
    }

    /**
     * @return array<int, string>
     */
    public static function labels(): array
    {
        return MobileReportUploadContract::enumValues('predicted_label');
    }

    /**
     * Labels accepted by the breaking Model V1 mobile report contract.
     * The legacy accessor intentionally remains V1-compatible for unrelated
     * API consumers.
     *
     * @return array<int, string>
     */
    public static function v2Labels(): array
    {
        return MobileReportUploadV2Contract::enumValues('predicted_label');
    }

    /**
     * Values that may be selected for a new Staff-Classified Condition review.
     *
     * @return array<int, string>
     */
    public static function activeAuthorityClassifiedConditions(): array
    {
        return [
            self::AUTHORITY_CONDITION_HEALTHY,
            self::AUTHORITY_CONDITION_SMUT,
            self::AUTHORITY_CONDITION_MOSAIC,
            self::AUTHORITY_CONDITION_RUST,
            self::AUTHORITY_CONDITION_RSSI,
            self::AUTHORITY_CONDITION_MIXED_OR_MULTIPLE,
            self::AUTHORITY_CONDITION_UNABLE_TO_CLASSIFY,
        ];
    }

    /**
     * Values retained so historical reports remain readable during the
     * expand-first compatibility transition. They are not new-review options.
     *
     * @return array<int, string>
     */
    public static function legacyAuthorityClassifiedConditions(): array
    {
        return [self::AUTHORITY_CONDITION_DOWNY_MILDEW];
    }

    /**
     * All values accepted at the API boundary, including legacy values that
     * must continue to parse and persist when already present on a report.
     *
     * @return array<int, string>
     */
    public static function authorityClassifiedConditions(): array
    {
        return [
            ...self::activeAuthorityClassifiedConditions(),
            ...self::legacyAuthorityClassifiedConditions(),
        ];
    }

    /**
     * Legacy Downy mildew may only be carried forward from a historical
     * record; it is not a valid new Staff-Classified Condition selection.
     */
    public function canUpdateAuthorityClassifiedCondition(?string $condition): bool
    {
        return $condition !== self::AUTHORITY_CONDITION_DOWNY_MILDEW
            || $this->authority_classified_condition === self::AUTHORITY_CONDITION_DOWNY_MILDEW;
    }

    /**
     * @return array<int, string>
     */
    public static function reviewStatuses(): array
    {
        return [
            self::STATUS_SUBMITTED_UNVERIFIED,
            self::STATUS_FOR_FIELD_VALIDATION,
            self::STATUS_VERIFIED_BY_STAFF,
            self::STATUS_UNABLE_TO_VERIFY,
            self::STATUS_RESOLVED,
        ];
    }

    /**
     * Reviewer queue states in ratified precedence order (highest first).
     *
     * @return array<int, string>
     */
    public static function workflowStatuses(): array
    {
        return [
            self::WORKFLOW_STATUS_RESOLVED,
            self::WORKFLOW_STATUS_FIELD_VALIDATION,
            self::WORKFLOW_STATUS_REFERRED,
            self::WORKFLOW_STATUS_FOLLOW_UP,
            self::WORKFLOW_STATUS_UNDER_REVIEW,
            self::WORKFLOW_STATUS_NEEDS_REVIEW,
        ];
    }

    /**
     * @return array<int, string>
     */
    public static function operationalQueues(): array
    {
        return [
            self::QUEUE_NEEDS_REVIEW,
            self::QUEUE_NEEDS_VISIT,
            self::QUEUE_FOLLOW_UP_DUE,
            self::QUEUE_UPCOMING,
            self::QUEUE_UNVERIFIED_NO_ACTIVE_WORK,
        ];
    }

    /**
     * @return array<int, string>
     */
    public static function caseStates(): array
    {
        return ReportLifecycleContract::values('case_state');
    }

    /**
     * @return array<int, string>
     */
    public static function verificationOutcomes(): array
    {
        return ReportLifecycleContract::values('verification_outcome');
    }

    /**
     * @return array<int, string>
     */
    public static function fieldValidationStates(): array
    {
        return ReportLifecycleContract::values('field_validation_state');
    }

    /**
     * @return array<int, string>
     */
    public static function referralStates(): array
    {
        return ReportLifecycleContract::values('referral_state');
    }

    /**
     * @return array<int, string>
     */
    public static function actionTakenValues(): array
    {
        return [
            self::ACTION_ADVISORY_PROVIDED,
            self::ACTION_TECHNICAL_ASSISTANCE_PROVIDED,
            self::ACTION_REFERRED_FOR_EXPERT_VALIDATION,
            self::ACTION_NO_FURTHER_ACTION_REQUIRED,
        ];
    }

    /**
     * Translate independent lifecycle dimensions into a safe legacy status.
     *
     * Open cases never appear completed to an older client. Field-validation
     * progress remains visible when possible, while referral and action data
     * fall back to the open submitted status because legacy clients cannot
     * represent those dimensions.
     */
    public static function legacyReviewStatusForLifecycle(array $lifecycle): string
    {
        if (($lifecycle['case_state'] ?? null) === self::CASE_STATE_CLOSED) {
            return match ($lifecycle['verification_outcome'] ?? null) {
                self::VERIFICATION_OUTCOME_VERIFIED => self::STATUS_VERIFIED_BY_STAFF,
                self::VERIFICATION_OUTCOME_UNABLE_TO_VERIFY => self::STATUS_UNABLE_TO_VERIFY,
                default => self::STATUS_RESOLVED,
            };
        }

        return ($lifecycle['field_validation_state'] ?? self::FIELD_VALIDATION_STATE_UNASSIGNED)
            === self::FIELD_VALIDATION_STATE_UNASSIGNED
            ? self::STATUS_SUBMITTED_UNVERIFIED
            : self::STATUS_FOR_FIELD_VALIDATION;
    }

    /**
     * Translate the legacy flat status into independent lifecycle dimensions.
     *
     * This mapping is intentionally conservative for `resolved`: resolution
     * records closure, but does not invent a verification outcome that the old
     * status did not store. Unknown legacy values are treated as closed so a
     * malformed historical row cannot create a new work item.
     *
     * @return array{case_state: string, verification_outcome: string, field_validation_state: string, referral_state: string}
     */
    public static function lifecycleForReviewStatus(string $reviewStatus): array
    {
        return ReportLifecycleContract::legacyProjection($reviewStatus);
    }

    /**
     * Return lifecycle values with a compatibility fallback for records read
     * while an older schema or partially backfilled data is still present.
     *
     * @return array{case_state: string, verification_outcome: string, field_validation_state: string, referral_state: string}
     */
    public function lifecycleSnapshot(): array
    {
        $defaults = self::lifecycleForReviewStatus(
            (string) ($this->review_status ?? self::STATUS_SUBMITTED_UNVERIFIED),
        );

        return [
            'case_state' => $this->case_state ?? $defaults['case_state'],
            'verification_outcome' => $this->verification_outcome
                ?? $defaults['verification_outcome'],
            'field_validation_state' => $this->field_validation_state
                ?? $defaults['field_validation_state'],
            'referral_state' => $this->referral_state ?? $defaults['referral_state'],
        ];
    }

    /**
     * Reviewer-facing workflow status. It follows deriveWorkflowStatus in
     * src/domain/workflowStatus.ts except that a scheduled revisit outranks the
     * generic field-validation state, so the server's follow_up filter is
     * reachable (audit wave 2, BUG-03). Precedence: resolved, follow_up (scheduled
     * revisit), field_validation, referred, under_review, needs_review.
     */
    public function workflowStatus(): string
    {
        $lifecycle = $this->lifecycleSnapshot();

        if ($lifecycle['case_state'] === self::CASE_STATE_CLOSED) {
            return 'resolved';
        }

        // Scheduling a follow-up also assigns a visit, so a scheduled revisit
        // must outrank the generic field-validation state to be reachable.
        if ($this->scheduled_revisit === true) {
            return 'follow_up';
        }

        if (in_array($lifecycle['field_validation_state'], [
            self::FIELD_VALIDATION_STATE_ASSIGNED,
            self::FIELD_VALIDATION_STATE_IN_PROGRESS,
        ], true)) {
            return 'field_validation';
        }

        if (in_array($lifecycle['referral_state'], [
            self::REFERRAL_STATE_REFERRED,
            self::REFERRAL_STATE_EXPERT_RESPONSE_RECEIVED,
        ], true)) {
            return 'referred';
        }

        return $this->first_reviewed_at !== null ? 'under_review' : 'needs_review';
    }

    /**
     * @return array<int, string>
     */
    public function uniqueIds(): array
    {
        return ['uuid'];
    }

    /**
     * Cases that carry no AI prediction. Only office-born cases may be saved
     * this way; phone uploads still require a prediction.
     *
     * @param  Builder<Report>  $query
     * @return Builder<Report>
     */
    public function scopeWithoutAiScan(Builder $query): Builder
    {
        return $query->whereNull($query->qualifyColumn('predicted_label'));
    }

    /**
     * Reports whose affected area is a real measurement, for aggregates.
     *
     * Rows written before D-01 carry no provenance, so a stored figure with a
     * null measurement still reads as measured (see affectedAreaMeasurement());
     * anything marked not_measured, or with no figure, never contributes.
     *
     * @param  Builder<Report>  $query
     * @return Builder<Report>
     */
    public function scopeWithMeasuredAffectedArea(Builder $query): Builder
    {
        return $query
            ->whereNotNull($query->qualifyColumn('affected_area_hectares'))
            ->where(function (Builder $measured) use ($query): void {
                $measured->where($query->qualifyColumn('affected_area_measurement'), self::MEASUREMENT_MEASURED)
                    ->orWhereNull($query->qualifyColumn('affected_area_measurement'));
            });
    }

    public function hasAiScan(): bool
    {
        return $this->predicted_label !== null;
    }

    public function scopeVisibleTo(Builder $query, ?User $user, bool $ownerOnly = true): Builder
    {
        return app(DistrictAccess::class)->scope($query, $user, $ownerOnly);
    }

    /**
     * Pre-change uploads may hold an upper-case client_uuid, so match without case.
     *
     * @param  Builder<Report>  $query
     * @return Builder<Report>
     */
    public function scopeClientUuid(Builder $query, string $clientUuid): Builder
    {
        return $query->whereRaw('LOWER(client_uuid) = ?', [strtolower($clientUuid)]);
    }

    public function getRouteKeyName(): string
    {
        return 'uuid';
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function reporter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reporter_id');
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function reviewClaimant(): BelongsTo
    {
        return $this->belongsTo(User::class, 'review_claimed_by_id');
    }

    public function reviewHandoffBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'review_handoff_by_id');
    }

    /**
     * The note a reviewer left when they stepped away, until the next review
     * is saved.
     *
     * @return array<string, mixed>|null
     */
    public function reviewHandoffPayload(): ?array
    {
        if ($this->review_handoff_at === null) {
            return null;
        }

        $author = $this->reviewHandoffBy;

        return [
            'note' => $this->review_handoff_note,
            'by' => $author ? ['uuid' => $author->uuid, 'name' => $author->name] : null,
            'at' => $this->review_handoff_at->utc()->toISOString(),
        ];
    }

    /** True while someone other than $user holds an unexpired review claim. */
    public function reviewClaimedByAnother(User $user): bool
    {
        return $this->review_claimed_by_id !== null
            && (int) $this->review_claimed_by_id !== (int) $user->getKey()
            && $this->review_claim_expires_at !== null
            && $this->review_claim_expires_at->isFuture();
    }

    /**
     * The active review lease, or null when nobody holds one. An expired
     * lease reads as null so clients never show a stale "in review".
     *
     * @return array<string, mixed>|null
     */
    public function reviewClaimPayload(?User $viewer): ?array
    {
        if ($this->review_claimed_by_id === null
            || $this->review_claim_expires_at === null
            || ! $this->review_claim_expires_at->isFuture()
        ) {
            return null;
        }

        $claimant = $this->reviewClaimant;

        return [
            'claimed_by' => $claimant ? ['uuid' => $claimant->uuid, 'name' => $claimant->name] : null,
            'claimed_at' => $this->review_claimed_at?->utc()->toISOString(),
            'expires_at' => $this->review_claim_expires_at->utc()->toISOString(),
            'held_by_me' => $viewer !== null && (int) $this->review_claimed_by_id === (int) $viewer->getKey(),
        ];
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function reviewer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewer_id');
    }

    /**
     * @return BelongsTo<Report, $this>
     */
    public function canonicalReport(): BelongsTo
    {
        return $this->belongsTo(self::class, 'canonical_report_id');
    }

    /**
     * @return HasMany<Report, $this>
     */
    public function duplicateReports(): HasMany
    {
        return $this->hasMany(self::class, 'canonical_report_id');
    }

    /**
     * @return BelongsToMany<FieldSurvey, $this>
     */
    public function affectedFieldSurveys(): BelongsToMany
    {
        return $this->belongsToMany(FieldSurvey::class, 'report_affected_field_surveys')
            ->withPivot('loss_rate_percent')
            ->withTimestamps();
    }

    /**
     * Supporting aerial canopy checks. Removed rows stay stored but are hidden.
     *
     * @return HasMany<ReportAerialAnalysis, $this>
     */
    public function aerialAnalyses(): HasMany
    {
        return $this->hasMany(ReportAerialAnalysis::class)
            ->whereNull('removed_at')
            ->latest('id');
    }

    /**
     * Full aerial check history (including soft-removed rows) for Case History
     * auditing while the aerial switch is enabled.
     *
     * @return HasMany<ReportAerialAnalysis, $this>
     */
    public function aerialAnalysisHistory(): HasMany
    {
        return $this->hasMany(ReportAerialAnalysis::class)->latest('id');
    }

    /**
     * The boundary the inspector attached on the phone, matched by the client
     * identity the report carries. Null until that boundary has been uploaded.
     *
     * @return BelongsTo<FieldSurvey, $this>
     */
    public function attachedFieldSurvey(): BelongsTo
    {
        return $this->belongsTo(FieldSurvey::class, 'field_survey_client_uuid', 'client_uuid');
    }

    /**
     * The current round: the highest round number the office has not
     * withdrawn. Kept under its original name so older readers see one visit.
     *
     * @return HasOne<FieldValidationAssignment, $this>
     */
    public function fieldValidationAssignment(): HasOne
    {
        return $this->hasOne(FieldValidationAssignment::class)->ofMany(
            ['round_number' => 'max'],
            fn (Builder $query) => $query->notWithdrawn(),
        );
    }

    /**
     * The newest visit that was actually done, which stays the case's "latest
     * validation" while a later round is still waiting for its inspector.
     *
     * @return HasOne<FieldValidationAssignment, $this>
     */
    public function latestCompletedFieldValidationAssignment(): HasOne
    {
        return $this->hasOne(FieldValidationAssignment::class)->ofMany(
            ['round_number' => 'max'],
            fn (Builder $query) => $query->whereHas('completion'),
        );
    }

    /**
     * Every round, oldest first, including withdrawn ones for the history.
     *
     * @return HasMany<FieldValidationAssignment, $this>
     */
    public function fieldValidationAssignments(): HasMany
    {
        return $this->hasMany(FieldValidationAssignment::class)->orderBy('round_number');
    }

    /** The round the office can still change, if one is in flight. */
    public function activeFieldValidationAssignment(): ?FieldValidationAssignment
    {
        return $this->fieldValidationAssignments()->active()->first();
    }

    /**
     * The latest completed visit the office has not reviewed yet: the
     * "Follow-up received" signal. Cleared by the next saved review.
     */
    public function followUpReturn(): ?FieldValidationCompletion
    {
        if ($this->case_state === self::CASE_STATE_CLOSED
            || $this->lifecycleSnapshot()['field_validation_state'] !== self::FIELD_VALIDATION_STATE_COMPLETED
        ) {
            return null;
        }

        $assignment = $this->relationLoaded('fieldValidationAssignment')
            ? $this->fieldValidationAssignment
            : $this->fieldValidationAssignment()->first();
        $completion = $assignment === null
            ? null
            : ($assignment->relationLoaded('completion') ? $assignment->completion : $assignment->completion()->first());

        if ($completion === null) {
            return null;
        }

        return $this->reviewed_at === null || $completion->created_at->gt($this->reviewed_at)
            ? $completion
            : null;
    }

    /**
     * The latest attributed consult remains available through the legacy
     * referral name so existing clients can adopt the richer record safely.
     *
     * @return HasOne<ReportReferral, $this>
     */
    public function referral(): HasOne
    {
        return $this->hasOne(ReportReferral::class)->latestOfMany();
    }

    /** @return BelongsTo<Advisory, $this> */
    public function advisory(): BelongsTo
    {
        // Archived advisories stay readable: the case history still points at them.
        return $this->belongsTo(Advisory::class, 'advisory_id')->withTrashed();
    }

    /** @return BelongsTo<User, $this> */
    public function advisorySelectedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'advisory_selected_by_id');
    }

    /**
     * @return HasMany<ReportReferral, $this>
     */
    public function referrals(): HasMany
    {
        return $this->hasMany(ReportReferral::class);
    }

    /**
     * The consult name is the Phase 1 vocabulary; referrals remains the
     * compatibility relation for existing callers.
     *
     * @return HasMany<ReportReferral, $this>
     */
    public function consults(): HasMany
    {
        return $this->hasMany(ReportReferral::class);
    }

    /**
     * @return HasMany<ReportClassScore, $this>
     */
    public function classScores(): HasMany
    {
        return $this->hasMany(ReportClassScore::class);
    }

    /**
     * @return HasMany<ReportSymptom, $this>
     */
    public function symptoms(): HasMany
    {
        return $this->hasMany(ReportSymptom::class);
    }

    /**
     * @return HasMany<ReportQualityWarning, $this>
     */
    public function qualityWarnings(): HasMany
    {
        return $this->hasMany(ReportQualityWarning::class);
    }

    /**
     * @return HasMany<ReportAudit, $this>
     */
    public function audits(): HasMany
    {
        return $this->hasMany(ReportAudit::class)
            ->orderByDesc('created_at')
            ->orderByDesc('id');
    }

    /**
     * Only one request per case can be open, so the latest is the open one
     * whenever one exists.
     *
     * @return HasOne<ReportDetailRequest, $this>
     */
    public function latestDetailRequest(): HasOne
    {
        return $this->hasOne(ReportDetailRequest::class)->latestOfMany();
    }

    /**
     * Office requests for skipped optional details, latest first.
     *
     * @return HasMany<ReportDetailRequest, $this>
     */
    public function detailRequests(): HasMany
    {
        return $this->hasMany(ReportDetailRequest::class)
            ->orderByDesc('requested_at')
            ->orderByDesc('id');
    }

    /**
     * @return HasMany<ReportReviewEvent, $this>
     */
    public function reviewEvents(): HasMany
    {
        return $this->hasMany(ReportReviewEvent::class)
            ->orderByDesc('created_at')
            ->orderByDesc('id');
    }

    /**
     * Every farmer ever linked to this case, active or unlinked.
     *
     * @return HasMany<ReportFarmer, $this>
     */
    public function farmerLinks(): HasMany
    {
        return $this->hasMany(ReportFarmer::class)->orderBy('linked_at')->orderBy('id');
    }

    /**
     * Farmers currently connected to this case.
     *
     * @return HasMany<ReportFarmer, $this>
     */
    public function activeFarmerLinks(): HasMany
    {
        return $this->farmerLinks()->where('state', ReportFarmer::STATE_ACTIVE);
    }

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'district_id' => 'integer',
            'image_size_bytes' => 'integer',
            'source_width' => 'integer',
            'source_height' => 'integer',
            'farmer_or_farm_owner_name' => 'string',
            'province' => 'string',
            'municipality' => 'string',
            'final_latitude' => 'decimal:7',
            'final_longitude' => 'decimal:7',
            'location_source' => 'string',
            'location_unavailable_reason' => 'string',
            'gps_accuracy' => 'decimal:2',
            'sugarcane_variety' => 'string',
            'crop_age' => 'string',
            'cane_class' => 'string',
            'plot_area_hectares' => 'decimal:4',
            'plot_area_measurement' => 'string',
            'affected_area_hectares' => 'decimal:4',
            'affected_area_measurement' => 'string',
            'affected_portion_percent' => 'decimal:4',
            'affected_portion_measurement' => 'string',
            'field_notes' => 'string',
            'mismatch_reported' => 'boolean',
            'reporter_suspected_condition' => 'string',
            'reporter_observation_text' => 'string',
            'authority_classified_condition' => 'string',
            'confidence' => 'decimal:7',
            'preprocess_ms' => 'decimal:3',
            'inference_ms' => 'decimal:3',
            'total_ms' => 'decimal:3',
            'captured_at' => 'immutable_datetime',
            'observed_at' => 'immutable_datetime',
            'submitted_at' => 'immutable_datetime',
            'reviewed_at' => 'immutable_datetime',
            'first_reviewed_at' => 'immutable_datetime',
            'scheduled_revisit' => 'boolean',
            'advisory_selected_at' => 'immutable_datetime',
            'advisory_delivered_at' => 'immutable_datetime',
            'advisory_acknowledged_at' => 'immutable_datetime',
            'lock_version' => 'integer',
            'review_claimed_at' => 'immutable_datetime',
            'review_claim_expires_at' => 'immutable_datetime',
            'review_handoff_at' => 'immutable_datetime',
        ];
    }
}
