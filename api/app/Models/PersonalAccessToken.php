<?php

namespace App\Models;

use App\Actions\Auth\IssueMobileToken;
use Laravel\Sanctum\PersonalAccessToken as SanctumPersonalAccessToken;

class PersonalAccessToken extends SanctumPersonalAccessToken
{
    /**
     * @var array<int, string>
     */
    protected $fillable = [
        'name',
        'token',
        'abilities',
        'expires_at',
        'device_id',
    ];

    protected static function booted(): void
    {
        // Signing a phone out (logout, device revoke) ends its push registration too.
        static::deleted(function (self $token): void {
            if (is_string($token->device_id) && $token->device_id !== '') {
                NotificationDevice::query()
                    ->where('user_id', $token->tokenable_id)
                    ->where('auth_device_id', $token->device_id)
                    ->delete();
            }
        });
    }

    public function isMobileInspectorSession(): bool
    {
        return is_string($this->name)
            && str_starts_with($this->name, IssueMobileToken::TOKEN_NAME_PREFIX)
            && ($this->can('report:submit') || $this->can('assignment:complete'));
    }
}
