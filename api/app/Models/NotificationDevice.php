<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class NotificationDevice extends Model
{
    protected $fillable = [
        'user_id', 'installation_id', 'expo_push_token', 'expo_push_token_hash',
        'platform', 'app_version', 'auth_device_id', 'last_registered_at',
    ];

    protected $hidden = ['expo_push_token', 'expo_push_token_hash'];

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['expo_push_token' => 'encrypted', 'last_registered_at' => 'datetime'];
    }

    public static function hashToken(string $token): string
    {
        return hash('sha256', $token);
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
