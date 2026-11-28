<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\FieldSurvey;
use App\Models\Report;
use App\Security\DistrictAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * What the office decided about each field map the signed-in inspector sent:
 * `confirmed` when a case links it, `wrong_field` when the case it was attached
 * to now links a different map, `pending` otherwise. Derived, never stored.
 */
class MobileFieldSurveyOfficeStatusController extends Controller
{
    /** Most recent maps reported; older ones no longer need an answer on the phone. */
    public const LIMIT = 200;

    public function __invoke(Request $request, DistrictAccess $access): JsonResponse
    {
        $districtId = $access->pilotId();
        $surveys = $districtId === null
            ? collect()
            : FieldSurvey::query()
                ->where('inspector_id', $request->user()->getKey())
                ->where('district_id', $districtId)
                ->orderByDesc('id')
                ->limit(self::LIMIT)
                ->get(['id', 'client_uuid']);

        $byId = $surveys->keyBy('id');
        $reports = $surveys->isEmpty()
            ? collect()
            : Report::query()
                ->where('district_id', $districtId)
                ->where(fn ($query) => $query
                    ->whereIn('field_survey_client_uuid', $surveys->pluck('client_uuid'))
                    ->orWhereHas('affectedFieldSurveys', fn ($fields) => $fields->whereIn('field_surveys.id', $byId->keys())))
                ->with('affectedFieldSurveys:field_surveys.id')
                ->get(['id', 'field_survey_client_uuid']);

        $verdicts = [];
        $ownedUuids = $surveys->keyBy('client_uuid');
        foreach ($reports as $report) {
            $clientUuid = $report->field_survey_client_uuid;
            if ($ownedUuids->has($clientUuid) && ($verdicts[$clientUuid] ?? null) !== 'confirmed') {
                if ($report->affectedFieldSurveys->isNotEmpty()) {
                    $verdicts[$clientUuid] = 'wrong_field';
                } else {
                    $verdicts[$clientUuid] ??= 'pending';
                }
            }
            foreach ($report->affectedFieldSurveys as $survey) {
                $owned = $byId->get($survey->getKey());
                if ($owned !== null) {
                    $verdicts[$owned->client_uuid] = 'confirmed';
                }
            }
        }

        return response()->json([
            'data' => collect($verdicts)
                ->map(fn (string $verdict, string $clientUuid): array => [
                    'client_uuid' => $clientUuid,
                    'verdict' => $verdict,
                ])
                ->values()
                ->all(),
        ])->header('Cache-Control', 'private, no-store');
    }
}
