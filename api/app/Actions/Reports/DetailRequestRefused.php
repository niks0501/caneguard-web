<?php

namespace App\Actions\Reports;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/** A detail-request rule refused the call; the controller renders it as JSON. */
class DetailRequestRefused extends RuntimeException
{
    public const OPEN_REQUEST_EXISTS = 'OPEN_REQUEST_EXISTS';

    public const FIELD_ALREADY_PROVIDED = 'FIELD_ALREADY_PROVIDED';

    public const CASE_CLOSED = 'CASE_CLOSED';

    public const NO_REPORTER = 'NO_REPORTER';

    public const ALREADY_ANSWERED = 'ALREADY_ANSWERED';

    public const REQUEST_CLOSED = 'REQUEST_CLOSED';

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
        ], $this->status);
    }
}
