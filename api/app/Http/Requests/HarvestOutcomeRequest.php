<?php

namespace App\Http\Requests;

use App\Actions\Reports\RecordHarvestOutcome;
use App\Models\FieldHarvestOutcome;
use App\Models\Report;
use Closure;
use Illuminate\Validation\Rule;

/** POST and PUT /api/v1/reports/{report}/harvest-outcome. Reviewer or admin only. */
class HarvestOutcomeRequest extends ApiFormRequest
{
    public function authorize(): bool
    {
        $report = $this->route('report');

        return $report instanceof Report
            && ($this->user()?->can('recordHarvest', $report) ?? false);
    }

    public function rules(): array
    {
        $unit = (string) $this->input('unit');
        $max = $unit === FieldHarvestOutcome::UNIT_TRUCKLOADS ? RecordHarvestOutcome::MAX_TRUCKLOADS : RecordHarvestOutcome::MAX_TONNES;

        return [
            'field_survey_id' => ['nullable', 'integer', 'min:1'],
            'unit' => ['required', Rule::in([FieldHarvestOutcome::UNIT_TONNES, FieldHarvestOutcome::UNIT_TRUCKLOADS])],
            'amount' => ['required', 'numeric', 'gt:0', 'max:'.$max],
            'harvest_date' => ['required', 'date_format:Y-m-d', 'after_or_equal:2000-01-01', function (string $attribute, mixed $value, Closure $fail): void {
                if (is_string($value) && $value > now('Asia/Manila')->toDateString()) {
                    $fail('The harvest date cannot be in the future.');
                }
            }],
            'source' => ['required', Rule::in(FieldHarvestOutcome::SOURCES)],
            'note' => ['nullable', 'string', 'max:500'],
            'correction_reason' => ['nullable', 'string', 'max:200'],
            'request_id' => [$this->isMethod('PUT') ? 'prohibited' : 'nullable', 'string', 'min:8', 'max:64', 'regex:/^[A-Za-z0-9_-]+$/'],
            'expected_version' => [$this->isMethod('PUT') ? 'nullable' : 'prohibited', 'integer', 'min:1'],
            'crop_year' => [$this->isMethod('PUT') ? 'required' : 'prohibited', 'integer', 'between:2000,2200'],
        ];
    }

    public function messages(): array
    {
        return [
            'amount.gt' => 'Enter a harvest greater than zero.',
            'amount.max' => 'That harvest looks too large. Check the amount and the unit.',
            'request_id.prohibited' => 'The request id is for recording a harvest with POST.',
            'expected_version.prohibited' => 'The expected version is for correcting a harvest with PUT.',
            'crop_year.prohibited' => 'Crop year is set by the harvest date. Send it only when correcting with PUT.',
        ];
    }
}
