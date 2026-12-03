<?php

namespace App\Http\Requests;

use App\Models\DistrictMembership;
use App\Models\Report;
use App\Models\User;
use App\Security\DistrictAccess;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\Validation\Validator;
use Illuminate\Validation\Rule;

class UpdateValidationRoundRequest extends ApiFormRequest
{
    public function authorize(): bool
    {
        $report = $this->route('report');

        return $report instanceof Report
            && ($this->user()?->can('review', $report) ?? false);
    }

    public function rules(): array
    {
        return [
            'expected_version' => ['required', 'integer', 'min:0'],
            'assignee_uuid' => ['sometimes', 'uuid', Rule::exists('users', 'uuid')],
            'target_visit_date' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
        ];
    }

    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $validator): void {
            if (! $this->has('assignee_uuid') && ! $this->has('target_visit_date')) {
                $validator->errors()->add('round', 'Choose an inspector or a visit date to change.');
            }

            $assignee = $this->input('assignee_uuid');
            if (is_string($assignee) && $assignee !== ''
                && ! User::query()
                    ->where('uuid', $assignee)
                    ->where('role', User::ROLE_FIELD_REPORTER)
                    ->where('is_active', true)
                    ->whereNotNull('email_verified_at')
                    ->whereIn('id', DistrictMembership::query()
                        ->where('district_id', app(DistrictAccess::class)->pilotId())
                        ->whereNull('revoked_at')->select('user_id'))
                    ->exists()
            ) {
                $validator->errors()->add('assignee_uuid', 'The selected assignee must be a field reporter.');
            }

            $target = $this->input('target_visit_date');
            if (is_string($target)
                && preg_match('/^\d{4}-\d{2}-\d{2}$/', $target) === 1
                && $target < CarbonImmutable::now('Asia/Manila')->toDateString()
            ) {
                $validator->errors()->add('target_visit_date', 'The check-back date cannot be in the past.');
            }
        });
    }
}
