<?php

namespace App\Actions\Reports;

use App\Models\Report;
use App\Models\ReportAudit;
use App\Models\User;
use App\Security\DistrictAccess;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class UnlinkDuplicateReport
{
    public function __construct(
        private readonly GuardDuplicateLinkLifecycle $guardLifecycle,
        private readonly RecordReportReviewEvent $recordReviewEvent,
    ) {}

    public function handle(
        User $actor,
        Report $duplicate,
        int $expectedVersion,
        ?string $reason = null,
        bool $reopen = false,
    ): Report {
        return DB::transaction(function () use ($actor, $duplicate, $expectedVersion, $reason, $reopen): Report {
            $lockedDuplicate = Report::query()
                ->lockForUpdate()
                ->findOrFail($duplicate->getKey());

            abort_unless(app(DistrictAccess::class)->report($actor, $lockedDuplicate), 403);
            abort_unless(
                (int) $lockedDuplicate->lock_version === $expectedVersion,
                409,
            );

            abort_if($lockedDuplicate->reviewClaimedByAnother($actor), 423, 'This case is being reviewed by another reviewer.');
            if ($reopen && $lockedDuplicate->lifecycleSnapshot()['case_state'] === Report::CASE_STATE_CLOSED) {
                if ($lockedDuplicate->lifecycleSnapshot()['field_validation_state'] === Report::FIELD_VALIDATION_STATE_COMPLETED
                    || $lockedDuplicate->fieldValidationAssignments()->whereHas('completion')->exists()) {
                    throw ValidationException::withMessages([
                        'field_validation_state' => 'Duplicate links cannot be changed after field evidence is completed.',
                    ]);
                }
            } else {
                $this->guardLifecycle->handle($lockedDuplicate);
            }

            if ($lockedDuplicate->canonical_report_id === null) {
                throw ValidationException::withMessages([
                    'report' => 'This case is not linked as a duplicate.',
                ]);
            }

            $canonical = Report::query()
                ->lockForUpdate()
                ->findOrFail($lockedDuplicate->canonical_report_id);
            $timestamp = now()->utc();

            $updates = [
                'canonical_report_id' => null,
                'lock_version' => ((int) $lockedDuplicate->lock_version) + 1,
            ];
            $wasClosed = $lockedDuplicate->lifecycleSnapshot()['case_state'] === Report::CASE_STATE_CLOSED;
            if ($reopen && $wasClosed) {
                $lifecycle = $lockedDuplicate->lifecycleSnapshot();
                $lifecycle['case_state'] = Report::CASE_STATE_OPEN;
                $updates['case_state'] = Report::CASE_STATE_OPEN;
                $updates['review_status'] = Report::legacyReviewStatusForLifecycle($lifecycle);
            }
            $lockedDuplicate->update($updates);
            if ($reopen && $wasClosed) {
                $this->recordReviewEvent->handle($lockedDuplicate, [
                    'actor_id' => $actor->getKey(),
                    'action_taken' => $lockedDuplicate->action_taken,
                    'authority_classified_condition' => $lockedDuplicate->authority_classified_condition,
                    'verification_outcome' => $lockedDuplicate->verification_outcome,
                    'notes' => 'Reopened after duplicate linkage removal.',
                    'case_state' => Report::CASE_STATE_OPEN,
                    'created_at' => $timestamp,
                ]);
            }

            ReportAudit::query()->create([
                'report_id' => $lockedDuplicate->getKey(),
                'actor_id' => $actor->getKey(),
                'field' => Report::AUDIT_FIELD_CANONICAL_REPORT,
                'original_value' => $canonical->uuid,
                'corrected_value' => null,
                'reason' => trim((string) $reason) !== ''
                    ? trim((string) $reason)
                    : 'Duplicate linkage removed after authorized review.',
                'created_at' => $timestamp,
            ]);

            return $lockedDuplicate->refresh();
        }, attempts: 3);
    }
}
