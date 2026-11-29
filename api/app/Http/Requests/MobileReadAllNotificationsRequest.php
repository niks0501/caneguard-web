<?php

namespace App\Http\Requests;

use App\Models\User;

class MobileReadAllNotificationsRequest extends ReadAllNotificationsRequest
{
    public function authorize(): bool
    {
        return $this->user()?->role === User::ROLE_FIELD_REPORTER;
    }
}
