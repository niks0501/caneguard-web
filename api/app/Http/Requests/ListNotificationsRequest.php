<?php

namespace App\Http\Requests;

use App\Notifications\NotificationTaxonomy;
use Illuminate\Pagination\Cursor;
use Illuminate\Validation\Rule;

class ListNotificationsRequest extends ApiFormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->isWebUser() ?? false;
    }

    public function rules(): array
    {
        return [
            'limit' => ['sometimes', 'integer', 'min:1', 'max:50'],
            'per_page' => ['sometimes', 'integer', 'min:1', 'max:50'],
            'cursor' => [
                'sometimes',
                'string',
                'max:512',
                function (string $attribute, mixed $value, \Closure $fail): void {
                    $parameters = Cursor::fromEncoded($value)?->toArray();
                    if (! is_array($parameters) || ! isset($parameters['created_at'], $parameters['id'])) {
                        $fail('The cursor is invalid.');
                    }
                },
            ],
            'category' => ['sometimes', 'string', Rule::in(NotificationTaxonomy::CATEGORIES)],
            'unread' => ['sometimes', 'boolean'],
            'archived' => ['sometimes', 'boolean'],
            'case' => ['sometimes', 'string', 'max:32'],
        ];
    }

    /** Page size: `per_page`, else the legacy `limit`, else 20 (cap 50). */
    public function pageSize(): int
    {
        return $this->integer('per_page', $this->integer('limit', 20));
    }
}
