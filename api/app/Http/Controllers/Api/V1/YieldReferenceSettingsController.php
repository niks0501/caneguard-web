<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Auth\CheckStepUpPassword;
use App\Http\Controllers\Controller;
use App\Models\District;
use App\Models\SecurityAudit;
use App\Security\DistrictAccess;
use App\Support\Cane\CaneReferenceSet;
use App\Support\Cane\LocalYieldEvidence;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;

/**
 * Admin-only reference values behind the cane yield and exposure estimate.
 * Every save appends a whole new set version. Nothing is edited in place.
 */
final class YieldReferenceSettingsController extends Controller
{
    public const SOURCE_KINDS = ['stakeholder_interview', 'peer_reviewed', 'sra_official', 'mill_record', 'office_record'];

    /** Typo guards, not agronomy. Each error names the field and the fix. */
    public const BOUNDS = [
        CaneReferenceSet::KEY_YIELD => ['label' => 'Reference yield', 'unit' => 't/ha', 'min' => 1, 'max' => 250],
        CaneReferenceSet::KEY_TRUCKLOAD => ['label' => 'Truckload', 'unit' => 't', 'min' => 1, 'max' => 40],
        CaneReferenceSet::KEY_PAYMENT => ['label' => 'Gross payment per truck', 'unit' => 'PHP/truck', 'min' => 1000, 'max' => 500000],
        CaneReferenceSet::KEY_COST => ['label' => 'Production cost', 'unit' => 'PHP/ha', 'min' => 1000, 'max' => 1000000],
    ];

    private const FIELDS = ['value', 'value_high', 'source_kind', 'citation', 'source_url', 'source_year', 'location', 'sample_note'];

    public function show(Request $request, DistrictAccess $access): JsonResponse
    {
        Gate::authorize('update', District::findOrFail($access->pilotId()));

        return response()->json(['data' => $this->payload()])->header('Cache-Control', 'private, no-store');
    }

    public function store(Request $request, DistrictAccess $access, CheckStepUpPassword $stepUp): JsonResponse
    {
        Gate::authorize('update', District::findOrFail($access->pilotId()));
        $actor = $request->user();
        $key = (string) $request->input('key');
        $bounds = self::BOUNDS[$key] ?? null;
        $input = $request->validate([
            'key' => ['required', 'string', 'in:'.implode(',', CaneReferenceSet::KEYS)],
            'value' => ['required', 'numeric'],
            'value_high' => [$key === CaneReferenceSet::KEY_PAYMENT ? 'required' : 'prohibited', 'numeric'],
            'source_kind' => ['required', 'string', 'in:'.implode(',', self::SOURCE_KINDS)],
            'citation' => ['required', 'string', 'min:10', 'max:500'],
            'source_url' => ['nullable', 'string', 'max:500', 'url'],
            'source_year' => ['required', 'integer', 'between:1990,'.((int) now()->year + 1)],
            'location' => ['nullable', 'string', 'max:120'],
            'sample_note' => ['nullable', 'string', 'max:200'],
            'office_reference' => ['required', 'string', 'max:160'],
            'current_password' => ['required', 'string', 'max:255'],
        ], [
            'citation.min' => 'Citation needs at least 10 characters: name the source, for example author and year or the mill record.',
            'citation.required' => 'Citation is required: name the source of this value.',
            'value_high.required' => 'Enter the high end of the payment range.',
            'value_high.prohibited' => 'Only the truck payment has a high value. Clear it.',
        ]);
        if ($bounds !== null) {
            $this->assertBounds($bounds, $input);
        }
        abort_unless($stepUp->handle($actor, $input['current_password'], 'yield_reference_changed', $actor), 403);

        $newVersion = DB::transaction(function () use ($actor, $input): int {
            Gate::forUser($actor->fresh())->authorize('update', District::query()->findOrFail(app(DistrictAccess::class)->pilotId()));
            $latest = (int) DB::table('cane_reference_values')->lockForUpdate()->max('set_version');
            $current = $latest === 0 ? [] : DB::table('cane_reference_values')->where('set_version', $latest)->get()->keyBy('key');
            $row = [
                'key' => $input['key'],
                'value' => $input['value'],
                'value_high' => $input['value_high'] ?? null,
                'unit' => self::BOUNDS[$input['key']]['unit'],
                'source_kind' => $input['source_kind'],
                'citation' => trim($input['citation']),
                'source_url' => $input['source_url'] ?? null,
                'source_year' => (int) $input['source_year'],
                'location' => $input['location'] ?? null,
                'sample_note' => $input['sample_note'] ?? null,
            ];
            $before = isset($current[$input['key']]) ? (array) $current[$input['key']] : null;
            if ($before !== null && $this->sameRow($before, $row)) {
                throw ValidationException::withMessages(['value' => 'Nothing changed. Edit the value or its source before saving.']);
            }
            $next = $latest + 1;
            $now = now()->utc();
            $inserts = [];
            foreach ($current as $key => $existing) {
                if ($key === $input['key']) {
                    continue;
                }
                $copy = (array) $existing;
                unset($copy['id']);
                $inserts[] = [...$copy, 'set_version' => $next];
            }
            $inserts[] = [...$row, 'set_version' => $next, 'recorded_by' => $actor->id, 'recorded_at' => $now];
            DB::table('cane_reference_values')->insert($inserts);
            SecurityAudit::query()->create(['actor_id' => $actor->id, 'target_user_id' => $actor->id, 'action' => 'yield_reference_changed', 'outcome' => 'success', 'created_at' => $now,
                'metadata' => [
                    'office_reference' => $input['office_reference'],
                    'key' => $input['key'],
                    'set_version' => $next,
                    'from' => $before === null ? null : ['value' => (float) $before['value'], 'value_high' => $before['value_high'] === null ? null : (float) $before['value_high']],
                    'to' => ['value' => (float) $row['value'], 'value_high' => $row['value_high'] === null ? null : (float) $row['value_high']],
                    'source_kind' => $row['source_kind'],
                    'citation' => $row['citation'],
                ]]);

            return $next;
        });

        return response()->json(['data' => $this->payload()], 201)
            ->header('Cache-Control', 'private, no-store')
            ->header('X-Set-Version', (string) $newVersion);
    }

    /** @param array{label: string, unit: string, min: int, max: int} $bounds */
    private function assertBounds(array $bounds, array $input): void
    {
        $errors = [];
        $unit = $bounds['unit'];
        foreach (['value' => $input['value'], 'value_high' => $input['value_high'] ?? null] as $field => $number) {
            if ($number === null) {
                continue;
            }
            if ((float) $number < $bounds['min'] || (float) $number > $bounds['max']) {
                $errors[$field] = sprintf('%s must be between %s and %s %s. Check for a typo.', $bounds['label'], number_format($bounds['min']), number_format($bounds['max']), $unit);
            }
        }
        if (! isset($errors['value']) && isset($input['value_high']) && (float) $input['value'] > (float) $input['value_high']) {
            $errors['value'] = 'The low payment cannot be above the high payment. Swap them or lower the low value.';
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }
    }

    private function sameRow(array $a, array $b): bool
    {
        foreach (['value', 'value_high'] as $field) {
            if (($a[$field] === null) !== ($b[$field] === null)) {
                return false;
            }
            if ($a[$field] !== null && abs((float) $a[$field] - (float) $b[$field]) > 0.00005) {
                return false;
            }
        }
        foreach (['source_kind', 'citation', 'source_url', 'source_year', 'location', 'sample_note'] as $field) {
            if ((string) ($a[$field] ?? '') !== (string) ($b[$field] ?? '')) {
                return false;
            }
        }

        return true;
    }

    /** @return array<string, mixed> */
    private function payload(): array
    {
        $set = CaneReferenceSet::current();
        $items = [];
        foreach (CaneReferenceSet::KEYS as $key) {
            $row = $set->rows[$key] ?? null;
            $items[] = ['key' => $key, 'label' => self::BOUNDS[$key]['label'], 'min' => self::BOUNDS[$key]['min'], 'max' => self::BOUNDS[$key]['max'], ...($row ?? ['value' => null, 'value_high' => null, 'unit' => self::BOUNDS[$key]['unit'], 'source_kind' => null, 'citation' => null, 'source_url' => null, 'source_year' => null, 'location' => null, 'sample_note' => null])];
        }
        $low = $set->ratePerTonneLow();
        $high = $set->ratePerTonneHigh();
        $yield = $set->yieldTonnesPerHectare();
        $truck = $set->truckloadTonnes();
        $cost = $set->value(CaneReferenceSet::KEY_COST);
        $grossLow = $low !== null && $yield !== null ? $low * $yield : null;
        $grossHigh = $high !== null && $yield !== null ? $high * $yield : null;

        return [
            'version' => $set->version,
            'recorded_at' => $set->recordedAt?->utc()->toIso8601String(),
            'missing_keys' => $set->missingKeys(),
            'items' => $items,
            'derived' => [
                'rate_per_tonne_low' => $low,
                'rate_per_tonne_high' => $high,
                'truckloads_per_ha' => $yield !== null && $truck !== null && $truck > 0 ? $yield / $truck : null,
                'gross_value_per_ha_low' => $grossLow,
                'gross_value_per_ha_high' => $grossHigh,
                'net_return_per_ha_low' => $grossLow !== null && $cost !== null ? $grossLow - $cost : null,
                'net_return_per_ha_high' => $grossHigh !== null && $cost !== null ? $grossHigh - $cost : null,
            ],
            'source_kinds' => self::SOURCE_KINDS,
            'history' => $this->history(),
            'local_evidence' => (new LocalYieldEvidence)->handle(self::BOUNDS[CaneReferenceSet::KEY_YIELD]),
            'timezone' => 'Asia/Manila',
            'can_manage' => true,
        ];
    }

    /** Newest first. One entry per key whose value or source changed against the previous set. */
    private function history(): array
    {
        $names = DB::table('users')->pluck('name', 'id');
        $previous = [];
        $entries = [];
        foreach (DB::table('cane_reference_values')->orderBy('set_version')->orderBy('id')->get() as $row) {
            $before = $previous[$row->key] ?? null;
            $previous[$row->key] = $row;
            if ($before !== null && $this->sameRow((array) $before, (array) $row)) {
                continue;
            }
            $entries[] = [
                'set_version' => (int) $row->set_version,
                'key' => $row->key,
                'label' => self::BOUNDS[$row->key]['label'] ?? $row->key,
                'unit' => $row->unit,
                'from' => $before === null ? null : ['value' => (float) $before->value, 'value_high' => $before->value_high === null ? null : (float) $before->value_high],
                'to' => ['value' => (float) $row->value, 'value_high' => $row->value_high === null ? null : (float) $row->value_high],
                'citation' => $row->citation,
                'recorded_by' => $row->recorded_by === null ? null : ($names[$row->recorded_by] ?? null),
                'recorded_at' => CarbonImmutable::parse((string) $row->recorded_at, 'UTC')->toIso8601String(),
            ];
        }

        return array_reverse($entries);
    }
}
