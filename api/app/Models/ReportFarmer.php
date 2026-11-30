<?php

namespace App\Models;

use Database\Factories\ReportFarmerFactory;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A registered farmer connected to a case by a human. Personal data: the row
 * is kept (state = unlinked) so the audit survives, and it is never replayed
 * as a notification for events that happened before the link.
 */
class ReportFarmer extends Model
{
    /** @use HasFactory<ReportFarmerFactory> */
    use HasFactory, HasUuids;

    public const STATE_ACTIVE = 'active';

    public const STATE_UNLINKED = 'unlinked';

    public const METHOD_OFFICE_LINKED = 'office_linked';

    public const METHOD_INSPECTOR_CONFIRMED = 'inspector_confirmed';

    public const METHOD_INQUIRY_ORIGIN = 'inquiry_origin';

    public const METHODS = [
        self::METHOD_OFFICE_LINKED,
        self::METHOD_INSPECTOR_CONFIRMED,
        self::METHOD_INQUIRY_ORIGIN,
    ];

    public const MAX_UNLINK_REASON = 200;

    protected $dateFormat = 'Y-m-d H:i:s.v';

    protected $guarded = [];

    public function uniqueIds(): array
    {
        return ['uuid'];
    }

    public function getRouteKeyName(): string
    {
        return 'uuid';
    }

    /** @return BelongsTo<Report, $this> */
    public function report(): BelongsTo
    {
        return $this->belongsTo(Report::class);
    }

    /** @return BelongsTo<User, $this> */
    public function farmer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'farmer_user_id');
    }

    /** @return BelongsTo<User, $this> */
    public function linkedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'linked_by_id');
    }

    /** @return BelongsTo<User, $this> */
    public function unlinkedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'unlinked_by_id');
    }

    /** @param Builder<ReportFarmer> $query */
    public function scopeActive(Builder $query): void
    {
        $query->where('state', self::STATE_ACTIVE);
    }

    public function isActive(): bool
    {
        return $this->state === self::STATE_ACTIVE;
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'linked_at' => 'immutable_datetime',
            'unlinked_at' => 'immutable_datetime',
        ];
    }
}
