<?php

namespace App\Http\Requests;

use App\Models\Advisory;
use App\Models\DistrictMembership;
use App\Models\Report;
use App\Models\User;
use App\Security\DistrictAccess;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\Validation\Validator;
use Illuminate\Validation\Rule;

class ReviewReportRequest extends ApiFormRequest
{
    public function authorize(): bool
    {
        $report = $this->route('report');

        return $report instanceof Report
            && ($this->user()?->can('review', $report) ?? false);
    }

    protected function prepareForValidation(): void
    {
        if (! $this->has('advisory_uuid') && $this->has('advisory_id')
            && ! is_numeric($this->input('advisory_id'))
        ) {
            $this->merge(['advisory_uuid' => $this->input('advisory_id')]);
        }
        if (! $this->has('advisory_uuid') && $this->has('selected_advisory_uuid')) {
            $this->merge(['advisory_uuid' => $this->input('selected_advisory_uuid')]);
        }
    }

    public function rules(): array
    {
        return [
            // `status` remains accepted for old clients during the migration.
            // New clients should send the independent fields below instead.
            'status' => [
                'sometimes',
                Rule::in(array_values(array_diff(
                    Report::reviewStatuses(),
                    [Report::STATUS_SUBMITTED_UNVERIFIED],
                ))),
            ],
            'notes' => [
                'sometimes',
                'nullable',
                'string',
                'max:1000',
                'required_if:status,'.Report::STATUS_UNABLE_TO_VERIFY,
            ],
            // The only way to remove a saved note; blank or omitted `notes` never does.
            'clear_review_notes' => ['sometimes', 'boolean'],
            'authority_classified_condition' => [
                'sometimes',
                'nullable',
                Rule::in(Report::authorityClassifiedConditions()),
            ],
            'verification_outcome' => [
                'sometimes',
                Rule::in(Report::verificationOutcomes()),
            ],
            'field_validation_state' => [
                'sometimes',
                Rule::in([
                    Report::FIELD_VALIDATION_STATE_UNASSIGNED,
                    Report::FIELD_VALIDATION_STATE_ASSIGNED,
                ]),
            ],
            'field_validation_assignee_uuid' => [
                'sometimes',
                'nullable',
                'uuid',
                Rule::exists('users', 'uuid'),
            ],
            'field_validation_target_date' => [
                'sometimes',
                'nullable',
                'date_format:Y-m-d',
            ],
            'action_taken' => [
                'sometimes',
                'nullable',
                Rule::in(Report::actionTakenValues()),
            ],
            // Schedule a check-back visit in the same decision as an advisory or
            // technical assistance. Saved atomically with the review.
            'follow_up' => [
                'sometimes',
                'nullable',
                'array:assignee_uuid,target_visit_date',
            ],
            'follow_up.assignee_uuid' => [
                'required_with:follow_up',
                'uuid',
                Rule::exists('users', 'uuid'),
            ],
            'follow_up.target_visit_date' => [
                'sometimes',
                'nullable',
                'date_format:Y-m-d',
            ],
            'advisory_uuid' => [
                'sometimes',
                'nullable',
                'uuid',
                Rule::exists('advisories', 'uuid'),
            ],
            'advisory_id' => [
                'sometimes',
                'nullable',
                'integer',
                Rule::exists('advisories', 'id'),
            ],
            'case_state' => [
                'sometimes',
                Rule::in(Report::caseStates()),
            ],
            'metadata_corrections' => [
                'sometimes',
                'array:barangay,farmer_or_farm_owner_name,province,municipality,plot_area_hectares,affected_area_hectares,affected_portion_percent,final_latitude,final_longitude,location_source,gps_accuracy',
                'min:1',
            ],
            'metadata_corrections.barangay' => [
                'sometimes',
                'filled',
                'string',
                'max:120',
            ],
            'metadata_corrections.farmer_or_farm_owner_name' => [
                'sometimes',
                'nullable',
                'string',
                'max:160',
            ],
            'metadata_corrections.province' => [
                'sometimes',
                'nullable',
                'string',
                'max:120',
            ],
            'metadata_corrections.municipality' => [
                'sometimes',
                'nullable',
                'string',
                'max:120',
            ],
            'metadata_corrections.plot_area_hectares' => [
                'sometimes',
                'nullable',
                'numeric',
                'gt:0',
                'max:99999999.9999',
            ],
            'metadata_corrections.affected_area_hectares' => [
                'sometimes',
                'nullable',
                'numeric',
                'min:0',
            ],
            'metadata_corrections.affected_portion_percent' => [
                'sometimes',
                'nullable',
                'numeric',
                'between:0,100',
            ],
            'metadata_corrections.final_latitude' => [
                'sometimes',
                'nullable',
                'numeric',
                'between:-90,90',
            ],
            'metadata_corrections.final_longitude' => [
                'sometimes',
                'nullable',
                'numeric',
                'between:-180,180',
            ],
            'metadata_corrections.location_source' => [
                'sometimes',
                'nullable',
                Rule::in(['gps', 'manual_map']),
            ],
            'metadata_corrections.gps_accuracy' => [
                'sometimes',
                'nullable',
                'numeric',
                'min:0',
            ],
            'correction_reason' => [
                'sometimes',
                'nullable',
                'string',
                'max:1000',
                'required_with:metadata_corrections',
                'not_regex:/^\\s*$/',
            ],
            'expected_version' => ['required', 'integer', 'min:0'],
        ];
    }

    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $validator): void {
            $report = $this->route('report');
            if (
                $report instanceof Report
                && array_key_exists('authority_classified_condition', $this->all())
                && ! $report->canUpdateAuthorityClassifiedCondition(
                    $this->input('authority_classified_condition'),
                )
            ) {
                $validator->errors()->add(
                    'authority_classified_condition',
                    'Legacy Downy mildew can only be preserved on an existing historical classification.',
                );
            }

            $decisionKeys = [
                'status',
                'notes',
                'clear_review_notes',
                'authority_classified_condition',
                'verification_outcome',
                'field_validation_state',
                'field_validation_assignee_uuid',
                'field_validation_target_date',
                'action_taken',
                'advisory_uuid',
                'advisory_id',
                'case_state',
                'metadata_corrections',
                'follow_up',
            ];

            $hasDecision = collect($decisionKeys)
                ->contains(fn (string $key): bool => array_key_exists($key, $this->all()));

            if (! $hasDecision) {
                $validator->errors()->add(
                    'review',
                    'Choose at least one review field to update.',
                );
            }

            $followUp = $this->input('follow_up');
            $followUpRequested = is_array($followUp);
            $assignmentSelected = $this->input('field_validation_state') === Report::FIELD_VALIDATION_STATE_ASSIGNED
                || $this->input('status') === Report::STATUS_FOR_FIELD_VALIDATION
                || filled($this->input('field_validation_assignee_uuid'))
                || $followUpRequested;

            $requestedVerification = $this->input('verification_outcome');
            if ($requestedVerification === null && is_string($this->input('status'))
                && in_array($this->input('status'), Report::reviewStatuses(), true)
            ) {
                $requestedVerification = Report::lifecycleForReviewStatus($this->input('status'))['verification_outcome'];
            }
            $classification = array_key_exists('authority_classified_condition', $this->all())
                ? $this->input('authority_classified_condition')
                : ($report instanceof Report ? $report->authority_classified_condition : null);
            if (($requestedVerification === Report::VERIFICATION_OUTCOME_VERIFIED
                || ($this->has('authority_classified_condition')
                    && $requestedVerification === null
                    && $report instanceof Report
                    && $report->lifecycleSnapshot()['verification_outcome'] === Report::VERIFICATION_OUTCOME_VERIFIED))
                && blank($classification)
            ) {
                $validator->errors()->add('authority_classified_condition', 'Staff-Classified Condition is required for Verified.');
            }
            if ($assignmentSelected && ! $followUpRequested && $requestedVerification !== null
                && $requestedVerification !== Report::VERIFICATION_OUTCOME_NOT_DETERMINED
            ) {
                $validator->errors()->add('verification_outcome', 'Field Validation must remain Not Determined.');
            }
            if ($this->input('action_taken') === Report::ACTION_ADVISORY_PROVIDED
                && blank($this->input('advisory_uuid')) && blank($this->input('advisory_id'))
            ) {
                $validator->errors()->add('advisory_uuid', 'Select a validated advisory for Advisory Guidance.');
            }
            if ($this->input('action_taken') === Report::ACTION_TECHNICAL_ASSISTANCE_PROVIDED
                && (! is_string($this->input('notes'))
                    || ! preg_match('/[^\s\p{Z}]/u', $this->input('notes')))
            ) {
                $validator->errors()->add('notes', 'Meaningful Technical Assistance details are required.');
            }

            if ($followUpRequested) {
                $this->validateFollowUp($validator, $followUp);
            }

            if ($assignmentSelected && ! $followUpRequested && blank($this->input('field_validation_assignee_uuid'))) {
                $validator->errors()->add(
                    'field_validation_assignee_uuid',
                    'An eligible field reporter is required when field validation is selected.',
                );
            }

            if (
                $assignmentSelected
                && filled($this->input('field_validation_assignee_uuid'))
                && ! $this->assigneeIsEligible((string) $this->input('field_validation_assignee_uuid'))
            ) {
                $validator->errors()->add(
                    'field_validation_assignee_uuid',
                    'The selected assignee must be a field reporter.',
                );
            }

            $report = $this->route('report');
            $requestedCaseState = $this->input(
                'case_state',
                $report instanceof Report
                    ? $report->lifecycleSnapshot()['case_state']
                    : null,
            );
            if ($assignmentSelected && $requestedCaseState !== Report::CASE_STATE_OPEN) {
                $validator->errors()->add(
                    'field_validation_state',
                    'Only open cases can be assigned for field validation.',
                );
            }

            if (filled($this->input('advisory_uuid')) || filled($this->input('advisory_id'))) {
                $selected = Advisory::query()
                    ->withTrashed()
                    ->when(
                        filled($this->input('advisory_uuid')),
                        fn ($query) => $query->where('uuid', $this->input('advisory_uuid')),
                        fn ($query) => $query->whereKey($this->input('advisory_id')),
                    )
                    ->first();
                if ($selected?->isRemovedFromLibrary()) {
                    $validator->errors()->add('advisory_uuid', Advisory::REMOVED_FROM_LIBRARY_MESSAGE);
                } elseif ($selected !== null && $selected->status !== Advisory::STATUS_VALIDATED) {
                    $validator->errors()->add(
                        'advisory_uuid',
                        'Only a validated advisory can be delivered to a field reporter.',
                    );
                }
            }

            if (
                $this->input('verification_outcome') === Report::VERIFICATION_OUTCOME_UNABLE_TO_VERIFY
                && blank($this->input('notes'))
            ) {
                $validator->errors()->add(
                    'notes',
                    'The notes field is required when verification cannot be completed.',
                );
            }

            foreach (['referral_state', 'referral_destination', 'referral_reference', 'referral_date',
                'referral_note', 'referral_due_date', 'expert_name', 'expert_uuid', 'expert_contact',
                'consult_status', 'share_full_context'] as $field) {
                if ($this->has($field)) {
                    $validator->errors()->add($field, 'The in-system expert workflow was retired.');
                }
            }
            if ($this->input('action_taken') === Report::ACTION_REFERRED_FOR_EXPERT_VALIDATION) {
                $validator->errors()->add('action_taken', 'The in-system expert workflow was retired.');
            }
        });
    }

    /**
     * @param  array<string, mixed>  $followUp
     */
    private function validateFollowUp(Validator $validator, array $followUp): void
    {
        $action = $this->input('action_taken');
        if (! in_array($action, [
            Report::ACTION_ADVISORY_PROVIDED,
            Report::ACTION_TECHNICAL_ASSISTANCE_PROVIDED,
        ], true)) {
            $validator->errors()->add(
                'follow_up',
                'A follow-up visit can only be scheduled with an advisory or technical assistance.',
            );
        }

        if ($this->has('status')
            || $this->has('field_validation_state')
            || filled($this->input('field_validation_assignee_uuid'))
            || filled($this->input('field_validation_target_date'))
        ) {
            $validator->errors()->add(
                'follow_up',
                'Schedule the follow-up visit with follow_up only; do not combine it with the field validation fields.',
            );
        }

        $assignee = $followUp['assignee_uuid'] ?? null;
        if (is_string($assignee) && $assignee !== ''
            && ! $this->assigneeIsEligible($assignee)
        ) {
            $validator->errors()->add(
                'follow_up.assignee_uuid',
                'The selected assignee must be a field reporter.',
            );
        }

        $target = $followUp['target_visit_date'] ?? null;
        if (is_string($target)
            && preg_match('/^\d{4}-\d{2}-\d{2}$/', $target) === 1
            && $target < CarbonImmutable::now('Asia/Manila')->toDateString()
        ) {
            $validator->errors()->add(
                'follow_up.target_visit_date',
                'The check-back date cannot be in the past.',
            );
        }
    }

    private function assigneeIsEligible(string $uuid): bool
    {
        return User::query()
            ->where('uuid', $uuid)
            ->where('role', User::ROLE_FIELD_REPORTER)
            ->where('is_active', true)
            ->whereNotNull('email_verified_at')
            ->whereIn('id', DistrictMembership::query()
                ->where('district_id', app(DistrictAccess::class)->pilotId())
                ->whereNull('revoked_at')->select('user_id'))
            ->exists();
    }
}
