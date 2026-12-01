<?php

namespace App\Models;

use Database\Factories\FieldValidationAssignmentFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;

#[Fillable([
    'uuid',
    'report_id',
    'round_number',
    'purpose',
    'assignee_id',
    'assigned_by_id',
    'triggered_by_review_event_id',
    'target_visit_date',
    'activated_at',
    'closed_at',
    'closed_reason',
])]
class FieldValidationAssignment extends Model
{
    /** @use HasFactory<FieldValidationAssignmentFactory> */
    use HasFactory, HasUuids;

    public const PURPOSE_INITIAL_VALIDATION = 'initial_validation';

    public const PURPOSE_ADVISORY_FOLLOW_UP = 'advisory_follow_up';

    /** A later field check the office sent without an advisory attached. */
    public const PURPOSE_FIELD_CHECK = 'field_check';

    public const CLOSED_WITHDRAWN = 'withdrawn';

    public const CLOSED_WITH_CASE = 'case_closed';

    public const STATUS_ACTIVE = 'active';

    public const STATUS_COMPLETED = 'completed';

    public const STATUS_WITHDRAWN = 'withdrawn';

    public const STATUS_CLOSED_WITH_CASE = 'closed_with_case';

    protected $dateFormat = 'Y-m-d H:i:s.v';

    public function uniqueIds(): array
    {
        return ['uuid'];
    }

    /**
     * @return BelongsTo<Report, $this>
     */
    public function report(): BelongsTo
    {
        return $this->belongsTo(Report::class);
    }

    /**
     * @return HasOne<FieldValidationCompletion, $this>
     */
    public function completion(): HasOne
    {
        return $this->hasOne(FieldValidationCompletion::class, 'assignment_id');
    }

    /**
     * @return BelongsTo<ReportReviewEvent, $this>
     */
    public function triggeredByReviewEvent(): BelongsTo
    {
        return $this->belongsTo(ReportReviewEvent::class, 'triggered_by_review_event_id');
    }

    /**
     * Rounds the office can still change: not completed and not retired.
     *
     * @param  Builder<FieldValidationAssignment>  $query
     * @return Builder<FieldValidationAssignment>
     */
    public function scopeActive(Builder $query): Builder
    {
        return $query->whereNull('closed_at')->whereDoesntHave('completion');
    }

    /**
     * Drops rounds the office withdrew. Rounds retired by a case closure stay
     * visible because the closed case still shows its last visit.
     *
     * @param  Builder<FieldValidationAssignment>  $query
     * @return Builder<FieldValidationAssignment>
     */
    public function scopeNotWithdrawn(Builder $query): Builder
    {
        return $query->where(function (Builder $query): void {
            $query->whereNull('closed_at')
                ->orWhere('closed_reason', '!=', self::CLOSED_WITHDRAWN);
        });
    }

    public function isWithdrawn(): bool
    {
        return $this->closed_at !== null && $this->closed_reason === self::CLOSED_WITHDRAWN;
    }

    public function status(): string
    {
        return match (true) {
            $this->relationLoaded('completion') ? $this->completion !== null : $this->completion()->exists() => self::STATUS_COMPLETED,
            $this->isWithdrawn() => self::STATUS_WITHDRAWN,
            $this->closed_at !== null => self::STATUS_CLOSED_WITH_CASE,
            default => self::STATUS_ACTIVE,
        };
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function assignee(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assignee_id');
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function assignedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_by_id');
    }

    public function getRouteKeyName(): string
    {
        return 'uuid';
    }

    protected function casts(): array
    {
        return [
            'target_visit_date' => 'date:Y-m-d',
            'activated_at' => 'immutable_datetime',
            'closed_at' => 'immutable_datetime',
            'round_number' => 'integer',
        ];
    }
}
