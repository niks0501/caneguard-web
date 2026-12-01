<?php

namespace App\Actions\Reports;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/** A follow-up round rule refused the call; the controller renders it as JSON. */
class ValidationRoundRefused extends RuntimeException
{
    public const VERSION_CONFLICT = 'VERSION_CONFLICT';

    /** The inspector finished the visit first (409), or the client already saw it done (422). */
    public const ROUND_COMPLETED = 'ROUND_COMPLETED';

    public const ROUND_IMMUTABLE = 'ROUND_IMMUTABLE';

    public const ROUND_CLOSED = 'ROUND_CLOSED';

    public const REVIEW_CLAIMED = 'REVIEW_CLAIMED';

    public const NOTHING_TO_CHANGE = 'NOTHING_TO_CHANGE';

    /**
     * @param  array<string, mixed>  $extra
     */
    public function __construct(
        string $message,
        public readonly string $reasonCode,
        public readonly int $status,
        public readonly array $extra = [],
    ) {
        parent::__construct($message);
    }

    public function response(): JsonResponse
    {
        return response()->json([
            'message' => $this->getMessage(),
            'code' => $this->reasonCode,
            ...$this->extra,
        ], $this->status)->header('Cache-Control', 'private, no-store');
    }
}
