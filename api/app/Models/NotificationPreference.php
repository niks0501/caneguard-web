<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class NotificationPreference extends Model
{
    protected $fillable = ['user_id', 'overrides'];

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['overrides' => 'array'];
    }
}
