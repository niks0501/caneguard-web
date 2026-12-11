<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class FarmerInquiryFollowup extends Model
{
    use HasUuids;

    protected $guarded = [];

    protected $casts = ['withdrawn_at' => 'datetime', 'answered_at' => 'datetime'];

    public function uniqueIds(): array
    {
        return ['uuid'];
    }

    public function inquiry(): BelongsTo
    {
        return $this->belongsTo(FarmerInquiry::class, 'farmer_inquiry_id');
    }
}
