<?php

namespace App\Http\Requests;

use App\Models\User;
use Illuminate\Validation\Rule;

class RegisterDeviceRequest extends ApiFormRequest
{
    public function authorize(): bool
    {
        return in_array($this->user()?->role, [User::ROLE_FIELD_REPORTER, User::ROLE_FARMER], true);
    }

    /** The installation id comes from the path; validate it with the body. */
    public function validationData(): array
    {
        return [...$this->all(), 'installation_id' => $this->route('installation_id')];
    }

    public function rules(): array
    {
        return [
            'installation_id' => ['required', 'uuid'],
            'expo_push_token' => ['required', 'string', 'max:255', 'regex:/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,}\]$/'],
            'platform' => ['required', Rule::in(['ios', 'android'])],
            'app_version' => ['nullable', 'string', 'max:32'],
        ];
    }
}
