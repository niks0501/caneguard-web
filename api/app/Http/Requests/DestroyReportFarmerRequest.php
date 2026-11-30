<?php

namespace App\Http\Requests;

use App\Models\Report;
use App\Models\ReportFarmer;

class DestroyReportFarmerRequest extends ApiFormRequest
{
    public function authorize(): bool
    {
        $report = $this->route('report');

        return $report instanceof Report && ($this->user()?->can('manageFarmers', $report) ?? false);
    }

    public function rules(): array
    {
        return ['reason' => ['required', 'string', 'max:'.ReportFarmer::MAX_UNLINK_REASON, 'regex:/\S/']];
    }
}
