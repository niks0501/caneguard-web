<?php

namespace App\Http\Requests;

use App\Actions\Reports\LookupInspectorFarmers;
use Illuminate\Http\Exceptions\HttpResponseException;

class MobileFarmerLookupRequest extends ApiFormRequest
{
    protected function prepareForValidation(): void
    {
        foreach (['barangay', 'q'] as $key) {
            if (is_string($this->input($key))) {
                $this->merge([$key => trim($this->input($key))]);
            }
        }
    }

    public function rules(): array
    {
        return [
            'barangay' => ['required', 'string', 'max:120'],
            // Empty or missing is a short query, not a generic validation error.
            'q' => ['nullable', 'string', 'max:80'],
        ];
    }

    protected function passedValidation(): void
    {
        if (mb_strlen((string) $this->input('q')) < LookupInspectorFarmers::MIN_QUERY_LENGTH) {
            throw new HttpResponseException(response()->json([
                'message' => 'Type at least '.LookupInspectorFarmers::MIN_QUERY_LENGTH.' characters of the Farmer account name.',
                'code' => 'QUERY_TOO_SHORT',
            ], 422));
        }
    }
}
