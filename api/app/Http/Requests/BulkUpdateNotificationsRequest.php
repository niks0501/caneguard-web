<?php

namespace App\Http\Requests;

use Illuminate\Validation\Rule;

class BulkUpdateNotificationsRequest extends ApiFormRequest
{
    public const MAX_IDS = 50;

    /** Each action and the state change it applies; `unread` and `unarchive` are the Undo inverses. */
    public const ACTIONS = [
        'read' => ['is_read' => true, 'archived' => null],
        'unread' => ['is_read' => false, 'archived' => null],
        'archive' => ['is_read' => null, 'archived' => true],
        'unarchive' => ['is_read' => null, 'archived' => false],
    ];

    public function authorize(): bool
    {
        return $this->user()?->isWebUser() ?? false;
    }

    public function rules(): array
    {
        return [
            'action' => ['required', 'string', Rule::in(array_keys(self::ACTIONS))],
            'ids' => ['required', 'array', 'min:1', 'max:'.self::MAX_IDS],
            'ids.*' => ['required', 'uuid', 'distinct'],
        ];
    }
}
