<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\FieldSurvey;
use App\Models\Report;
use App\Security\DistrictAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * What the office decided about each field map the signed-in inspector sent,
 * one decision per case that carries it: `confirmed` when the case links it,
 * `wrong_field` when the case it was attached to now links a different map,
 * `pending` otherwise. Derived, never stored.
 *
 * `verdict` is the survey-level aggregate older phones read. It is the
 * least-settled verdict across the cases, so one case's confirmation can never
 * hide another case's replacement: `wrong_field` > `pending` > `confirmed`.
 * `mixed` says the cases disagree; `decisions` carries each case's own answer.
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
                ->orderBy('id')
                ->get(['id', 'uuid', 'field_survey_client_uuid']);

        $ownedUuids = $surveys->keyBy('client_uuid');
        $decisions = [];
        foreach ($reports as $report) {
            $linked = $report->affectedFieldSurveys->keyBy(fn ($survey) => $survey->getKey());
            $origin = $report->field_survey_client_uuid;
            if ($origin !== null && $ownedUuids->has($origin) && $linked->isEmpty()) {
                $decisions[$origin][] = $this->decision($report, 'pending', null);
            } elseif ($origin !== null && $ownedUuids->has($origin) && ! $linked->has($ownedUuids->get($origin)->getKey())) {
                $decisions[$origin][] = $this->decision(
                    $report,
                    'wrong_field',
                    $linked->map(fn ($survey) => $survey->pivot->updated_at)->max(),
                );
            }
            foreach ($linked as $id => $survey) {
                $owned = $byId->get($id);
                if ($owned !== null) {
                    $decisions[$owned->client_uuid][] = $this->decision($report, 'confirmed', $survey->pivot->updated_at);
                }
            }
        }

        $rows = [];
        foreach ($decisions as $clientUuid => $cases) {
            $verdicts = array_column($cases, 'verdict');
            $rows[] = [
                'client_uuid' => $clientUuid,
                'verdict' => match (true) {
                    in_array('wrong_field', $verdicts, true) => 'wrong_field',
                    in_array('pending', $verdicts, true) => 'pending',
                    default => 'confirmed',
                },
                'mixed' => count(array_unique($verdicts)) > 1,
                'decisions' => $cases,
            ];
        }

        return response()->json([
            'data' => $rows,
        ])->header('Cache-Control', 'private, no-store');
    }

    /**
     * @return array{case_uuid: string, verdict: string, decided_at: string|null, reason: null}
     */
    private function decision(Report $report, string $verdict, mixed $decidedAt): array
    {
        return [
            'case_uuid' => $report->uuid,
            'verdict' => $verdict,
            'decided_at' => $decidedAt?->toIso8601ZuluString('millisecond'),
            // No reason is stored for a link or a replacement, so there is none to give yet.
            'reason' => null,
        ];
    }
}
