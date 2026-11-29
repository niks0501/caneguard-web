<?php

namespace App\Http\Requests;

use App\Models\Report;

class StoreReportFarmerRequest extends ApiFormRequest
{
    public function authorize(): bool
    {
        $report = $this->route('report');

        return $report instanceof Report && ($this->user()?->can('manageFarmers', $report) ?? false);
    }

    public function rules(): array
    {
        return ['farmer_uuid' => ['required', 'uuid']];
    }
}
