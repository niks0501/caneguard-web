<?php

namespace App\Http\Requests;

use App\Models\User;
use App\Notifications\NotificationTaxonomy;
use Illuminate\Contracts\Validation\Validator;
use Illuminate\Http\Exceptions\HttpResponseException;

/** Partial update: only the keys sent change. Failures carry a specific `code`. */
class UpdateNotificationPreferencesRequest extends ApiFormRequest
{
    private const TIME = '/^([01]\d|2[0-3]):[0-5]\d$/';

    private string $errorCode = 'VALIDATION_ERROR';

    public function authorize(): bool
    {
        return in_array($this->user()?->role, [User::ROLE_FIELD_REPORTER, User::ROLE_FARMER, ...User::officeRoles()], true);
    }

    public function rules(): array
    {
        return [
            'categories' => ['sometimes', 'array'],
            'categories.*' => ['array'],
            'categories.*.push' => ['sometimes', 'boolean'],
            'quiet_hours' => ['sometimes', 'array'],
            'quiet_hours.enabled' => ['sometimes', 'boolean'],
            'quiet_hours.start' => ['sometimes', 'string', 'regex:'.self::TIME],
            'quiet_hours.end' => ['sometimes', 'string', 'regex:'.self::TIME],
            'quiet_hours.timezone' => ['sometimes', 'string', 'timezone:all'],
        ];
    }

    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $validator): void {
            $categories = $this->input('categories');
            foreach (is_array($categories) ? $categories : [] as $category => $values) {
                if (! in_array($category, NotificationTaxonomy::CATEGORIES, true)) {
                    $validator->errors()->add("categories.$category", 'Unknown notification category.');
                    $this->errorCode = 'UNKNOWN_CATEGORY';

                    continue;
                }
                foreach (is_array($values) ? array_keys($values) : [] as $key) {
                    if ($key === 'in_app') {
                        if (($values['in_app'] ?? null) !== true) {
                            $validator->errors()->add("categories.$category.in_app", 'In-app notifications cannot be turned off.');
                            $this->errorCode = 'IN_APP_ALWAYS_ON';
                        }
                    } elseif ($key !== 'push') {
                        $validator->errors()->add("categories.$category.$key", 'Unknown setting.');
                    }
                }
            }
            foreach (['start', 'end'] as $key) {
                if ($validator->errors()->has("quiet_hours.$key") && $this->errorCode === 'VALIDATION_ERROR') {
                    $this->errorCode = 'INVALID_TIME';
                }
            }
        });
    }

    protected function failedValidation(Validator $validator): void
    {
        throw new HttpResponseException(response()->json([
            'message' => 'The given data was invalid.',
            'code' => $this->errorCode,
            'errors' => $validator->errors(),
        ], 422));
    }
}
