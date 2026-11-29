<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** A push waiting for its burst window to close or for quiet hours to end. */
class PendingPush extends Model
{
    protected $fillable = ['user_id', 'notification_id', 'held', 'release_at'];

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['held' => 'boolean', 'release_at' => 'datetime'];
    }
}
