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
    'answer_outcomes',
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

    public const FLAG_REQUESTED = 'requested';

    public const FLAG_RECEIVED = 'received';

    /** The only report columns an office reviewer may ask the reporter for. */
    public const REQUESTABLE_FIELDS = ['sugarcane_variety', 'crop_age', 'cane_class'];

    public const FIELD_LABELS = [
        'sugarcane_variety' => 'sugarcane variety',
        'crop_age' => 'crop age',
        'cane_class' => 'cane class',
    ];

    public const OUTCOME_ACCEPTED = 'accepted';

    public const OUTCOME_IGNORED = 'ignored';

    /** The office corrected this field after the request, so the answer was not applied. */
    public const REASON_OFFICE_CORRECTED = 'office_corrected';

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
     * The queue chip this request earns its case, or null for none.
     *
     * "Received" lasts until the next review save (answered_at > reviewed_at).
     * Answering bumps reports.lock_version and review saves are version-checked,
     * so a save that clears the chip was made from a page that already had the
     * answer loaded; a save from before the answer gets 409 and leaves it.
     */
    public function queueFlag(Report $report): ?string
    {
        if ($this->status === self::STATUS_OPEN) {
            return self::FLAG_REQUESTED;
        }

        if (
            $this->status === self::STATUS_ANSWERED
            && $report->case_state !== Report::CASE_STATE_CLOSED
            && ($report->reviewed_at === null || $this->answered_at > $report->reviewed_at)
        ) {
            return self::FLAG_RECEIVED;
        }

        return null;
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
            'outcomes' => $this->outcomes(),
            'case' => [
                'uuid' => $report->uuid,
                'version' => (int) $report->lock_version,
            ],
        ]];
    }

    /**
     * Per requested field: `accepted` (the answer is on the case; `value` is
     * what the phone sent, null for "unknown") or `ignored` (the office
     * corrected it first; `value` is the office's value and `reason` says why).
     * Frozen at answer time; rows answered before that fall back to the case's
     * current value.
     *
     * @return array<string, array{status: string, value: string|null, reason?: string}>
     */
    public function outcomes(): array
    {
        if (is_array($this->answer_outcomes)) {
            return $this->answer_outcomes;
        }

        $ignored = $this->ignored_fields ?? [];
        $outcomes = [];
        foreach ($this->answers ?? [] as $field => $answer) {
            $outcomes[$field] = in_array($field, $ignored, true)
                ? [
                    'status' => self::OUTCOME_IGNORED,
                    'value' => $this->report->getAttribute($field),
                    'reason' => self::REASON_OFFICE_CORRECTED,
                ]
                : ['status' => self::OUTCOME_ACCEPTED, 'value' => $answer['value'] ?? null];
        }

        return $outcomes;
    }

    /**
     * The one request the phone may still answer, as `{uuid, status, revision}`.
     * `revision` is the request's 1-based order within its case. Null when none is open.
     *
     * @param  iterable<self>  $requests  every request of one case
     * @return array{uuid: string, status: string, revision: int}|null
     */
    public static function activeSummary(iterable $requests): ?array
    {
        foreach (self::summaries($requests) as $summary) {
            if ($summary['status'] === self::STATUS_OPEN) {
                return $summary;
            }
        }

        return null;
    }

    /**
     * Every request of one case, newest first, as `{uuid, status, revision}`.
     *
     * @param  iterable<self>  $requests  every request of one case
     * @return list<array{uuid: string, status: string, revision: int}>
     */
    public static function summaries(iterable $requests): array
    {
        $ordered = collect($requests)
            ->sortBy([['requested_at', 'asc'], ['id', 'asc']])
            ->values();

        return $ordered
            ->map(fn (self $request, int $index): array => [
                'uuid' => $request->uuid,
                'status' => $request->status,
                'revision' => $index + 1,
            ])
            ->reverse()
            ->values()
            ->all();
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
            'answer_outcomes' => 'array',
            'requested_at' => 'immutable_datetime',
            'answered_at' => 'immutable_datetime',
            'closed_at' => 'immutable_datetime',
        ];
    }
}
