<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Support\Cane\PhoneCaneReference;
use Illuminate\Http\JsonResponse;

/** Tonnes-only reference for the phone's truckload cross-check. See api/docs/mobile-cane-reference-v1.md. */
class MobileCaneReferenceController extends Controller
{
    public function __invoke(): JsonResponse
    {
        return response()->json(PhoneCaneReference::current())->header('Cache-Control', 'private, no-store');
    }
}
