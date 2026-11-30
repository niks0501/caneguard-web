<?php

namespace App\Http\Requests;

class UpdateNotificationRequest extends ApiFormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->isWebUser() ?? false;
    }

    public function rules(): array
    {
        return [
            'is_read' => ['required_without:archived', 'boolean'],
            'archived' => ['required_without:is_read', 'boolean'],
        ];
    }
}
