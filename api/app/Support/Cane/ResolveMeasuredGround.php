<?php

namespace App\Support\Cane;

use App\Models\FieldSurvey;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Turns office-confirmed field surveys into measured ground, in integer 0.0001 ha units
 * (1 unit = 1 m²). Nothing here prices or estimates anything.
 *
 * Rules (plan section 08): one plot lineage counts once at its largest measured affected
 * area; the same survey linked to several cases is one survey (callers pass it once); an
 * unmeasured affected area stays null and is never read as zero.
 */
final class ResolveMeasuredGround
{
    /** Longest lineage chain followed, so a corrupt cycle cannot loop. */
    private const MAX_DEPTH = 50;

    /**
     * @param  iterable<FieldSurvey>  $surveys  confirmed surveys only
     * @return list<array{lineage_root_id: int, survey_ids: list<int>, source_survey_id: int, plot_units: ?int, affected_units: ?int}>
     */
    public function lineages(iterable $surveys): array
    {
        /** @var Collection<int, FieldSurvey> $unique */
        $unique = collect($surveys)->unique(fn (FieldSurvey $survey) => $survey->getKey())->keyBy(fn (FieldSurvey $survey) => (int) $survey->getKey());
        if ($unique->isEmpty()) {
            return [];
        }
        $roots = $this->roots($unique);
        $out = [];
        foreach ($unique->groupBy(fn (FieldSurvey $survey) => $roots[(int) $survey->getKey()])->sortKeys() as $root => $members) {
            $out[] = $this->lineage((int) $root, $members);
        }

        return $out;
    }

    /** @param Collection<int, FieldSurvey> $members */
    private function lineage(int $root, Collection $members): array
    {
        $plot = $members->map(fn (FieldSurvey $s) => self::plotUnits($s))->filter(fn ($u) => $u !== null)->max();
        $best = null;
        $bestAffected = null;
        foreach ($members->sortByDesc(fn (FieldSurvey $s) => (int) $s->getKey()) as $survey) {
            $affected = self::affectedUnits($survey);
            if ($affected !== null && ($bestAffected === null || $affected > $bestAffected)) {
                $best = $survey;
                $bestAffected = $affected;
            }
        }
        $source = $best ?? $members->sortByDesc(fn (FieldSurvey $s) => (int) $s->getKey())->first();

        return [
            'lineage_root_id' => $root,
            'survey_ids' => $members->map(fn (FieldSurvey $s) => (int) $s->getKey())->sort()->values()->all(),
            'source_survey_id' => (int) $source->getKey(),
            'plot_units' => $plot,
            'affected_units' => $bestAffected === null ? null : ($plot === null ? $bestAffected : min($bestAffected, $plot)),
        ];
    }

    /** Whole square metres of plot, or null when the plot has no usable area. */
    public static function plotUnits(FieldSurvey $survey): ?int
    {
        $sqm = (float) $survey->area_sqm;

        return $sqm > 0 ? max(1, (int) round($sqm)) : null;
    }

    /** Whole square metres affected; null when not measured. A measured zero is 0. */
    public static function affectedUnits(FieldSurvey $survey): ?int
    {
        if ($survey->affectedAreaMeasurement() !== FieldSurvey::MEASUREMENT_MEASURED || $survey->affected_area_sqm === null) {
            return null;
        }

        return max(0, (int) round((float) $survey->affected_area_sqm));
    }

    /**
     * Root survey id of every survey, following outline_from_survey_id.
     *
     * @param  Collection<int, FieldSurvey>  $surveys
     * @return array<int, int>
     */
    private function roots(Collection $surveys): array
    {
        $parent = $surveys->map(fn (FieldSurvey $s) => $s->outline_from_survey_id === null ? null : (int) $s->outline_from_survey_id)->all();
        $known = $parent;
        $pending = collect($parent)->filter()->unique()->reject(fn ($id) => array_key_exists($id, $known))->values()->all();
        for ($depth = 0; $pending !== [] && $depth < self::MAX_DEPTH; $depth++) {
            $next = [];
            foreach (DB::table('field_surveys')->whereIn('id', $pending)->get(['id', 'outline_from_survey_id']) as $row) {
                $known[(int) $row->id] = $row->outline_from_survey_id === null ? null : (int) $row->outline_from_survey_id;
                if ($row->outline_from_survey_id !== null && ! array_key_exists((int) $row->outline_from_survey_id, $known)) {
                    $next[] = (int) $row->outline_from_survey_id;
                }
            }
            foreach ($pending as $id) {
                $known[$id] ??= null;
            }
            $pending = array_values(array_unique($next));
        }
        $roots = [];
        foreach (array_keys($parent) as $id) {
            $current = $id;
            for ($hops = 0; $hops < self::MAX_DEPTH && ($known[$current] ?? null) !== null; $hops++) {
                $current = $known[$current];
            }
            $roots[$id] = $current;
        }

        return $roots;
    }
}
