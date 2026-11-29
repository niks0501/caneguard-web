<?php

namespace App\Http\Requests;

use App\Notifications\NotificationTaxonomy;
use Illuminate\Validation\Rule;

class ReadAllNotificationsRequest extends ApiFormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->isWebUser() ?? false;
    }

    public function rules(): array
    {
        return [
            'before' => ['sometimes', 'string', 'regex:/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/', 'date'],
            'category' => ['sometimes', 'string', Rule::in(NotificationTaxonomy::CATEGORIES)],
        ];
    }
}
