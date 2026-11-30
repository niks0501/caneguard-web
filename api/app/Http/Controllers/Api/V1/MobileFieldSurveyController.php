<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\StoreFieldSurveyRequest;
use App\Models\FieldSurvey;
use App\Security\DistrictAccess;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Validation\ValidationException;

class MobileFieldSurveyController extends Controller
{
    public function __invoke(StoreFieldSurveyRequest $request, DistrictAccess $access): JsonResponse
    {
        $data = $request->validated();
        $districtId = $access->pilotId();

        // Authority is re-checked at the insert because only a revocation that
        // commits after this point is left to the next request to reject.
        $access->requireMobileCapability($request->user(), 'report:submit');

        // The unique key and createOrFirst's savepoint also protect simultaneous retries.
        $survey = FieldSurvey::query()->createOrFirst(['client_uuid' => $data['client_uuid']], [
            'inspector_id' => $request->user()->getKey(),
            'district_id' => $districtId,
            'polygon' => $data['polygon'],
            'area_sqm' => $data['area_sqm'],
            'label' => $data['label'] ?? null,
            'outline_from_survey_id' => $data['outline_from_survey_id'] ?? null,
            'affected_area_polygons' => $data['affected_area_polygons'] ?? null,
            'affected_area_sqm' => $data['affected_area_sqm'] ?? null,
            'affected_area_measurement' => $data['affected_area_measurement'],
            'measurement_provenance' => $data['measurement_provenance'] ?? null,
            'affected_area_waypoints' => $data['affected_area_waypoints'] ?? null,
            'farmer_reported_truckloads' => $data['farmer_reported_truckloads'] ?? null,
            'cane_reference_version' => $data['cane_reference_version'] ?? null,
            'captured_at' => CarbonImmutable::parse($data['captured_at'])->utc(),
        ]);

        // A UUID cannot be used to retrieve another inspector's (or district's) receipt.
        if ($survey->inspector_id !== $request->user()->getKey() || $survey->district_id !== $districtId) {
            throw ValidationException::withMessages([
                'client_uuid' => ['The client uuid is unavailable. Use a new survey UUID.'],
            ]);
        }

        // The phone only accepts a string receipt id.
        return response()->json(['id' => (string) $survey->getKey(), 'status' => 'kept'], 201);
    }
}
