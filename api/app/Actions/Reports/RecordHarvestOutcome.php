<?php

namespace App\Actions\Reports;

use App\Models\FieldHarvestOutcome;
use App\Models\Report;
use App\Models\ReportAudit;
use App\Models\User;
use App\Support\Cane\CaneReferenceSet;
use App\Support\Cane\CropYear;
use App\Support\Cane\ResolveMeasuredGround;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Records or corrects what an office-confirmed field actually yielded in one crop year.
 *
 * The harvest belongs to the field (its survey lineage), not the case, so two cases on one
 * field share one row. It is a record about the field: closed cases accept it and are never
 * reopened, and the case version is not touched.
 */
final class RecordHarvestOutcome
{
    public const MAX_TONNES = 20000;

    public const MAX_TRUCKLOADS = 2000;

    public function __construct(private readonly ResolveMeasuredGround $ground) {}

    /**
     * @param  array{field_survey_id?: ?int, unit: string, amount: float|int|string, harvest_date: string, source: string, note?: ?string, correction_reason?: ?string}  $input
     * @param  ?int  $correctCropYear  set by PUT: the existing record to correct; it must exist
     * @return array{outcome: FieldHarvestOutcome, created: bool, source_survey_id: int}
     */
    public function handle(Report $report, User $actor, array $input, ?int $correctCropYear = null): array
    {
        return DB::transaction(function () use ($report, $actor, $input, $correctCropYear): array {
            // Serialises writers on this case; the harvest never changes the case itself.
            Report::query()->whereKey($report->getKey())->lockForUpdate()->first();
            $lineage = $this->lineageFor($report, $input['field_survey_id'] ?? null);
            DB::table('field_surveys')->where('id', $lineage['lineage_root_id'])->lockForUpdate()->first();

            $date = CarbonImmutable::createFromFormat('Y-m-d', $input['harvest_date'], 'Asia/Manila')->startOfDay();
            $cropYear = CropYear::forDate($date);
            if ($correctCropYear !== null && $cropYear !== $correctCropYear) {
                throw ValidationException::withMessages(['harvest_date' => 'To correct the '.CropYear::label($correctCropYear).' harvest, enter a date between '.CropYear::startsOn($correctCropYear).' and '.CropYear::endsOn($correctCropYear).'.']);
            }
            $existing = FieldHarvestOutcome::query()
                ->where('lineage_root_id', $lineage['lineage_root_id'])
                ->where('crop_year', $cropYear)
                ->lockForUpdate()
                ->first();
            if ($correctCropYear !== null && $existing === null) {
                throw ValidationException::withMessages(['crop_year' => 'No harvest is recorded for this field in '.CropYear::label($correctCropYear).'. Record it instead.']);
            }

            [$tonnes, $truckload] = $this->tonnes($input['unit'], (float) $input['amount']);
            $now = CarbonImmutable::now('UTC');
            $attributes = [
                'harvested_tonnes' => $tonnes,
                'entered_unit' => $input['unit'],
                'entered_amount' => (float) $input['amount'],
                'truckload_t' => $truckload,
                'harvest_date' => $date->toDateString(),
                'source' => $input['source'],
                'note' => isset($input['note']) && trim((string) $input['note']) !== '' ? trim((string) $input['note']) : null,
                'plot_units' => $lineage['plot_units'],
                'affected_units' => $lineage['affected_units'],
                'recorded_by' => $actor->getKey(),
                'recorded_at' => $now,
            ];

            $before = $existing === null ? null : $this->summary($existing);
            if ($existing === null) {
                $outcome = FieldHarvestOutcome::query()->create([...$attributes, 'lineage_root_id' => $lineage['lineage_root_id'], 'crop_year' => $cropYear]);
            } else {
                $existing->update($attributes);
                $outcome = $existing->refresh();
            }

            ReportAudit::query()->create([
                'report_id' => $report->getKey(),
                'actor_id' => $actor->getKey(),
                'field' => 'harvest_outcome',
                'original_value' => $before,
                'corrected_value' => $this->summary($outcome),
                'reason' => trim((string) ($input['correction_reason'] ?? '')) ?: ($existing === null ? 'Harvest outcome recorded.' : 'Harvest outcome corrected.'),
                'created_at' => $now,
            ]);

            return ['outcome' => $outcome->load('recorder'), 'created' => $existing === null, 'source_survey_id' => $lineage['source_survey_id']];
        });
    }

    /** @return array{lineage_root_id: int, survey_ids: list<int>, source_survey_id: int, plot_units: ?int, affected_units: ?int} */
    private function lineageFor(Report $report, ?int $fieldSurveyId): array
    {
        $lineages = $this->ground->lineages($report->affectedFieldSurveys()->get());
        if ($lineages === []) {
            throw ValidationException::withMessages(['field_survey_id' => 'Confirm the field map on this case before recording a harvest.']);
        }
        if ($fieldSurveyId === null) {
            if (count($lineages) > 1) {
                throw ValidationException::withMessages(['field_survey_id' => 'This case has more than one field. Choose which field was harvested.']);
            }

            return $lineages[0];
        }
        foreach ($lineages as $lineage) {
            if (in_array($fieldSurveyId, $lineage['survey_ids'], true) || $fieldSurveyId === $lineage['lineage_root_id']) {
                return $lineage;
            }
        }
        throw ValidationException::withMessages(['field_survey_id' => 'That field is not one of the confirmed fields on this case.']);
    }

    /** @return array{0: float, 1: ?float} harvested tonnes and the truckload value used (null when entered in tonnes) */
    private function tonnes(string $unit, float $amount): array
    {
        if ($unit === FieldHarvestOutcome::UNIT_TONNES) {
            return [round($amount, 4), null];
        }
        $truckload = CaneReferenceSet::current()->truckloadTonnes();
        if ($truckload === null || $truckload <= 0) {
            throw ValidationException::withMessages(['amount' => 'The truckload value is not set. Ask an admin to set it in Settings, or enter tonnes.']);
        }

        return [round($amount * $truckload, 4), $truckload];
    }

    private function summary(FieldHarvestOutcome $outcome): string
    {
        $unit = $outcome->entered_unit === FieldHarvestOutcome::UNIT_TRUCKLOADS
            ? rtrim(rtrim(number_format($outcome->entered_amount, 4, '.', ''), '0'), '.').' truckloads (= '
            : '';
        $tonnes = rtrim(rtrim(number_format($outcome->harvested_tonnes, 4, '.', ''), '0'), '.').' t';

        return sprintf('%s%s%s · %s · %s · crop year %s', $unit, $tonnes, $unit === '' ? '' : ')', str_replace('_', ' ', $outcome->source), $outcome->harvest_date->format('Y-m-d'), CropYear::label($outcome->crop_year));
    }
}
