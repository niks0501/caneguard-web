<?php

namespace App\Actions\Reports;

use App\Actions\Notifications\CreateLifecycleNotifications;
use App\Models\FieldValidationAssignment;
use App\Models\Report;
use App\Models\ReportAudit;
use App\Models\User;
use App\Security\DistrictAccess;
use Illuminate\Support\Facades\DB;

/**
 * Mid-flight changes to the round that is still waiting for its visit: move the
 * target date, hand it to another inspector, or withdraw it. Clinical review
 * decisions stay on PATCH /review; these never touch the advisory or verdict.
 */
class ManageValidationRound
{
    public function __construct(
        private readonly CreateLifecycleNotifications $notifications,
    ) {}

    /**
     * @param  array{expected_version: int, assignee_uuid?: string, target_visit_date?: string|null}  $data
     */
    public function update(Report $report, FieldValidationAssignment $assignment, User $actor, array $data): FieldValidationAssignment
    {
        return DB::transaction(function () use ($report, $assignment, $actor, $data): FieldValidationAssignment {
            [$locked, $round] = $this->lock($report, $assignment, $actor, $data['expected_version']);

            $previousAssigneeId = $round->assignee_id;
            $previousDate = $round->target_visit_date?->format('Y-m-d');
            $changes = [];

            if (array_key_exists('assignee_uuid', $data)) {
                $assignee = User::query()
                    ->where('uuid', $data['assignee_uuid'])
                    ->where('role', User::ROLE_FIELD_REPORTER)
                    ->firstOrFail();
                abort_unless(app(DistrictAccess::class)->allows($assignee, $locked->district_id), 403);
                if ((string) $assignee->getKey() !== (string) $round->assignee_id) {
                    $changes['assignee_id'] = $assignee->getKey();
                }
            }
            if (array_key_exists('target_visit_date', $data) && $data['target_visit_date'] !== $previousDate) {
                $changes['target_visit_date'] = $data['target_visit_date'];
            }

            if ($changes === []) {
                // Idempotent: repeating the same change is a success and bumps nothing.
                return $round->setRelation('report', $locked);
            }

            $round->update([...$changes, 'assigned_by_id' => $actor->getKey()]);
            $now = now()->utc();
            if (array_key_exists('target_visit_date', $changes)) {
                ReportAudit::query()->create([
                    'report_id' => $locked->getKey(),
                    'actor_id' => $actor->getKey(),
                    'field' => 'field_validation_target_date',
                    'original_value' => $previousDate,
                    'corrected_value' => $round->target_visit_date?->format('Y-m-d'),
                    'reason' => 'Follow-up visit date changed.',
                    'created_at' => $now,
                ]);
            }
            $locked->forceFill(['lock_version' => $locked->lock_version + 1])->save();

            $changeKey = $round->updated_at?->utc()->toISOString() ?? (string) $locked->lock_version;
            if (! array_key_exists('assignee_id', $changes)) {
                $this->notifications->assignmentChanged($round, $changeKey);
            }
            if (array_key_exists('assignee_id', $changes)) {
                // The new assignee hears one hand-off notice below, not a
                // "changed" notice as well.
                $previous = User::query()->find($previousAssigneeId);
                if ($previous !== null) {
                    $this->notifications->assignmentReassignedAway($round, $previous, $changeKey);
                }
                // The new inspector gets the same Beat 1 hand-off a first assignment does.
                $this->notifications->assignmentCreated($round);
            }

            return $round->setRelation('report', $locked);
        }, attempts: 3);
    }

    /**
     * Cancel a visit nobody has done yet. Safe to repeat.
     *
     * @param  array{expected_version: int}  $data
     */
    public function withdraw(Report $report, FieldValidationAssignment $assignment, User $actor, array $data): FieldValidationAssignment
    {
        return DB::transaction(function () use ($report, $assignment, $actor, $data): FieldValidationAssignment {
            $locked = Report::query()->lockForUpdate()->findOrFail($report->getKey());
            $round = FieldValidationAssignment::query()
                ->lockForUpdate()
                ->where('report_id', $locked->getKey())
                ->findOrFail($assignment->getKey());

            if ($round->isWithdrawn()) {
                return $round->setRelation('report', $locked);
            }

            [$locked, $round] = $this->lock($report, $assignment, $actor, $data['expected_version']);

            $now = now()->utc();
            $round->update([
                'closed_at' => $now,
                'closed_reason' => FieldValidationAssignment::CLOSED_WITHDRAWN,
            ]);

            // Back to where the case stood before this round was sent.
            $fieldValidationState = $locked->fieldValidationAssignments()->whereHas('completion')->exists()
                ? Report::FIELD_VALIDATION_STATE_COMPLETED
                : Report::FIELD_VALIDATION_STATE_UNASSIGNED;
            $locked->forceFill([
                'field_validation_state' => $fieldValidationState,
                'review_status' => Report::legacyReviewStatusForLifecycle([
                    ...$locked->lifecycleSnapshot(),
                    'field_validation_state' => $fieldValidationState,
                ]),
                'scheduled_revisit' => false,
                'lock_version' => $locked->lock_version + 1,
            ])->save();

            $assignee = User::query()->find($round->assignee_id);
            if ($assignee !== null) {
                $this->notifications->assignmentReassignedAway(
                    $round,
                    $assignee,
                    $round->closed_at?->utc()->toISOString() ?? (string) $locked->lock_version,
                    withdrawn: true,
                );
            }

            return $round->setRelation('report', $locked);
        }, attempts: 3);
    }

    /**
     * Lock the report then the round (the same order review and completion use)
     * and refuse anything that is no longer a change the office may make.
     *
     * @return array{0: Report, 1: FieldValidationAssignment}
     */
    private function lock(Report $report, FieldValidationAssignment $assignment, User $actor, int $expectedVersion): array
    {
        $locked = Report::query()->lockForUpdate()->findOrFail($report->getKey());
        $round = FieldValidationAssignment::query()
            ->lockForUpdate()
            ->where('report_id', $locked->getKey())
            ->findOrFail($assignment->getKey());
        $stale = $locked->lock_version !== $expectedVersion;

        if ($locked->reviewClaimedByAnother($actor)) {
            throw new ValidationRoundRefused(
                'This case is being reviewed by another reviewer.',
                ValidationRoundRefused::REVIEW_CLAIMED,
                423,
            );
        }
        if ($round->completion()->exists()) {
            throw $stale
                ? new ValidationRoundRefused(
                    'The inspector already completed this visit.',
                    ValidationRoundRefused::ROUND_COMPLETED,
                    409,
                    ['report_version' => (int) $locked->lock_version],
                )
                : new ValidationRoundRefused(
                    'A completed visit is permanent evidence and cannot be changed.',
                    ValidationRoundRefused::ROUND_IMMUTABLE,
                    422,
                );
        }
        if ($round->closed_at !== null) {
            throw new ValidationRoundRefused(
                $round->isWithdrawn() ? 'This visit was withdrawn.' : 'This visit was closed with the case.',
                ValidationRoundRefused::ROUND_CLOSED,
                409,
                ['status' => $round->status()],
            );
        }
        if ($stale) {
            throw new ValidationRoundRefused(
                'The case changed since you opened it.',
                ValidationRoundRefused::VERSION_CONFLICT,
                409,
                ['report_version' => (int) $locked->lock_version],
            );
        }

        return [$locked, $round];
    }
}
