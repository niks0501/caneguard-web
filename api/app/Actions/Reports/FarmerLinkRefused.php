<?php

namespace App\Actions\Reports;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/** A farmer-link rule refused the call; the controller renders it as `{message, code}`. */
class FarmerLinkRefused extends RuntimeException
{
    public const NOT_A_FARMER = 'NOT_A_FARMER';

    public const FARMER_DISABLED = 'FARMER_DISABLED';

    public const FARMER_UNVERIFIED = 'FARMER_UNVERIFIED';

    public function __construct(string $message, public readonly string $reasonCode, public readonly int $status = 422)
    {
        parent::__construct($message);
    }

    public function response(): JsonResponse
    {
        return response()->json(['message' => $this->getMessage(), 'code' => $this->reasonCode], $this->status);
    }
}
