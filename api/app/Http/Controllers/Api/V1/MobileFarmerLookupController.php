<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Reports\LookupInspectorFarmers;
use App\Http\Controllers\Controller;
use App\Http\Requests\MobileFarmerLookupRequest;
use Illuminate\Http\JsonResponse;

class MobileFarmerLookupController extends Controller
{
    public function __invoke(MobileFarmerLookupRequest $request, LookupInspectorFarmers $lookup): JsonResponse
    {
        $farmers = $lookup->handle($request->validated('barangay'), $request->validated('q'));

        // Name and barangay only: no email, phone or database id.
        return response()->json(['data' => $farmers->map(fn ($farmer) => [
            'uuid' => $farmer->uuid,
            'name' => $farmer->name,
            'barangay' => $farmer->barangay,
        ])->values()]);
    }
}
