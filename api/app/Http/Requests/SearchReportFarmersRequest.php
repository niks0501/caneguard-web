<?php

namespace App\Http\Requests;

use App\Http\Controllers\Api\V1\LocationReferenceController;
use App\Models\Report;
use Illuminate\Validation\Rule;

class SearchReportFarmersRequest extends ApiFormRequest
{
    public function authorize(): bool
    {
        $report = $this->route('report');

        return $report instanceof Report && ($this->user()?->can('manageFarmers', $report) ?? false);
    }

    public function rules(): array
    {
        return [
            // Three characters minimum so the directory cannot be walked one letter at a time.
            'q' => ['sometimes', 'nullable', 'string', 'min:3', 'max:80'],
            'barangay' => ['sometimes', 'nullable', 'string', Rule::in(LocationReferenceController::barangayScope())],
        ];
    }
}
