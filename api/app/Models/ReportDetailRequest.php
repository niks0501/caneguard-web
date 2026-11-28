<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

#[Fillable([
    'uuid',
    'report_id',
    'requested_by_id',
    'fields',
    'message',
    'status',
    'answers',
    'ignored_fields',
    'response_client_uuid',
    'answered_by_id',
    'requested_at',
    'answered_at',
    'closed_at',
])]
class ReportDetailRequest extends Model
{
    public const STATUS_OPEN = 'open';

    public const STATUS_ANSWERED = 'answered';

    public const STATUS_WITHDRAWN = 'withdrawn';

    public const STATUS_CLOSED_WITH_CASE = 'closed_with_case';

    /** The only report columns an office reviewer may ask the reporter for. */
    public const REQUESTABLE_FIELDS = ['sugarcane_variety', 'crop_age', 'cane_class'];

    public const FIELD_LABELS = [
        'sugarcane_variety' => 'sugarcane variety',
        'crop_age' => 'crop age',
        'cane_class' => 'cane class',
    ];

    public const ANSWER_REASON = 'Supplied by reporter on office request';

    protected static function booted(): void
    {
        static::creating(function (self $request): void {
            $request->uuid ??= (string) Str::uuid7();
        });
    }

    public function getRouteKeyName(): string
    {
        return 'uuid';
    }

    /**
     * @return BelongsTo<Report, $this>
     */
    public function report(): BelongsTo
    {
        return $this->belongsTo(Report::class);
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function requestedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'requested_by_id');
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function answeredBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'answered_by_id');
    }

    public function isOpen(): bool
    {
        return $this->status === self::STATUS_OPEN;
    }

    /**
     * Plain-English field list, e.g. "crop age, sugarcane variety".
     */
    public function fieldNames(): string
    {
        return collect($this->fields)
            ->map(fn (string $field): string => self::FIELD_LABELS[$field] ?? $field)
            ->implode(', ');
    }

    /**
     * Stored result of the phone's answer, so a retry returns the same body.
     *
     * @return array<string, mixed>
     */
    public function mobileResponsePayload(): array
    {
        $report = $this->report;

        return ['data' => [
            'detail_request' => [
                'uuid' => $this->uuid,
                'fields' => $this->fields,
                'message' => $this->message,
                'status' => $this->status,
                'answers' => $this->answers,
                'requested_at' => $this->requested_at?->utc()->toISOString(),
                'answered_at' => $this->answered_at?->utc()->toISOString(),
            ],
            'ignored_fields' => $this->ignored_fields ?? [],
            'case' => [
                'uuid' => $report->uuid,
                'version' => (int) $report->lock_version,
            ],
        ]];
    }

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'fields' => 'array',
            'answers' => 'array',
            'ignored_fields' => 'array',
            'requested_at' => 'immutable_datetime',
            'answered_at' => 'immutable_datetime',
            'closed_at' => 'immutable_datetime',
        ];
    }
}
