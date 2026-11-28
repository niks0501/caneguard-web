<?php

namespace App\Http\Requests;

use App\Contracts\MobileReportDetailRequestContract;
use App\Models\User;

class AnswerReportDetailRequestRequest extends ApiFormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->role === User::ROLE_FIELD_REPORTER;
    }

    protected function prepareForValidation(): void
    {
        $answers = $this->input('answers');
        if (! is_array($answers)) {
            return;
        }

        foreach ($answers as $field => $answer) {
            if (is_array($answer) && is_string($answer['value'] ?? null)) {
                $answers[$field]['value'] = trim($answer['value']);
            }
        }
        $this->merge(['answers' => $answers]);
    }

    public function rules(): array
    {
        return MobileReportDetailRequestContract::rules();
    }
}
