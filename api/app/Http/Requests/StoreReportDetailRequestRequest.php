<?php

namespace App\Http\Requests;

use App\Contracts\MobileReportDetailRequestContract;
use App\Models\Report;
use Illuminate\Validation\Rule;

class StoreReportDetailRequestRequest extends ApiFormRequest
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
            'fields' => ['required', 'array', 'min:1', 'max:'.count(MobileReportDetailRequestContract::requestableFields())],
            'fields.*' => ['required', 'string', 'distinct', Rule::in(MobileReportDetailRequestContract::requestableFields())],
            'message' => ['sometimes', 'nullable', 'string', 'max:500'],
            'expected_version' => ['required', 'integer', 'min:0'],
        ];
    }
}
