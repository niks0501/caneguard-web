<?php

namespace App\Support\Cane;

use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * One immutable version of the cane reference values (yield, truckload, truck payment, cost).
 *
 * `current()` reads the newest set; `fromSnapshot()` rebuilds one from sealed JSON so a
 * stored report never depends on today's values. The pesos-per-tonne rate is derived here.
 */
final class CaneReferenceSet
{
    public const KEY_YIELD = 'reference_yield_t_per_ha';

    public const KEY_TRUCKLOAD = 'truckload_t';

    public const KEY_PAYMENT = 'truck_payment_php';

    public const KEY_COST = 'production_cost_php_per_ha';

    /** Keys in display order; the estimate needs the first three. */
    public const KEYS = [self::KEY_YIELD, self::KEY_TRUCKLOAD, self::KEY_PAYMENT, self::KEY_COST];

    public const REQUIRED_FOR_ESTIMATE = [self::KEY_YIELD, self::KEY_TRUCKLOAD, self::KEY_PAYMENT];

    public const ROW_FIELDS = ['value', 'value_high', 'unit', 'source_kind', 'citation', 'source_url', 'source_year', 'location', 'sample_note'];

    /** @param array<string, array<string, mixed>> $rows keyed by reference key */
    public function __construct(
        public readonly int $version,
        public readonly ?CarbonImmutable $recordedAt,
        public readonly array $rows,
    ) {}

    public static function current(): self
    {
        $version = (int) DB::table('cane_reference_values')->max('set_version');

        return $version === 0 ? new self(0, null, []) : self::atVersion($version) ?? new self(0, null, []);
    }

    public static function atVersion(int $version): ?self
    {
        $records = DB::table('cane_reference_values')->where('set_version', $version)->get();
        if ($records->isEmpty()) {
            return null;
        }
        $rows = [];
        $recordedAt = null;
        foreach ($records as $record) {
            $rows[$record->key] = self::normalizeRow((array) $record);
            $at = CarbonImmutable::parse((string) $record->recorded_at, 'UTC');
            $recordedAt = $recordedAt === null || $at->greaterThan($recordedAt) ? $at : $recordedAt;
        }

        return new self($version, $recordedAt, $rows);
    }

    /** @return list<int> */
    public static function versions(): array
    {
        return DB::table('cane_reference_values')->distinct()->orderBy('set_version')->pluck('set_version')->map(fn ($v) => (int) $v)->all();
    }

    /** @param array<string, mixed> $snapshot the output of snapshot() */
    public static function fromSnapshot(array $snapshot): self
    {
        $rows = [];
        foreach ((array) ($snapshot['rows'] ?? []) as $key => $row) {
            $rows[(string) $key] = self::normalizeRow((array) $row);
        }

        return new self(
            (int) ($snapshot['version'] ?? 0),
            isset($snapshot['recorded_at']) ? CarbonImmutable::parse((string) $snapshot['recorded_at'], 'UTC') : null,
            $rows,
        );
    }

    /** Sealed JSON form. Stable key order so a re-render of a stored snapshot is byte-identical. */
    public function snapshot(): array
    {
        $rows = [];
        foreach (self::KEYS as $key) {
            if (isset($this->rows[$key])) {
                $rows[$key] = $this->rows[$key];
            }
        }

        return [
            'version' => $this->version,
            'recorded_at' => $this->recordedAt?->utc()->format('Y-m-d\TH:i:s.v\Z'),
            'rows' => $rows,
        ];
    }

    public function value(string $key): ?float
    {
        $value = $this->rows[$key]['value'] ?? null;

        return $value === null ? null : (float) $value;
    }

    public function valueHigh(string $key): ?float
    {
        $value = $this->rows[$key]['value_high'] ?? null;

        return $value === null ? null : (float) $value;
    }

    public function yieldTonnesPerHectare(): ?float
    {
        return $this->value(self::KEY_YIELD);
    }

    public function truckloadTonnes(): ?float
    {
        return $this->value(self::KEY_TRUCKLOAD);
    }

    /** Derived: low truck payment ÷ truckload tonnes. Never stored. */
    public function ratePerTonneLow(): ?float
    {
        $truck = $this->truckloadTonnes();
        $low = $this->value(self::KEY_PAYMENT);

        return $truck === null || $low === null || $truck <= 0 ? null : $low / $truck;
    }

    public function ratePerTonneHigh(): ?float
    {
        $truck = $this->truckloadTonnes();
        $high = $this->valueHigh(self::KEY_PAYMENT);

        return $truck === null || $high === null || $truck <= 0 ? null : $high / $truck;
    }

    /** Keys the estimate cannot run without: absent, not positive, or a payment range with low above high. */
    public function missingKeys(): array
    {
        $missing = [];
        foreach (self::REQUIRED_FOR_ESTIMATE as $key) {
            $value = $this->value($key);
            $ok = $value !== null && $value > 0;
            if ($ok && $key === self::KEY_PAYMENT) {
                $high = $this->valueHigh($key);
                $ok = $high !== null && $high > 0 && $value <= $high;
            }
            if (! $ok) {
                $missing[] = $key;
            }
        }

        return $missing;
    }

    public function isComplete(): bool
    {
        return $this->missingKeys() === [];
    }

    /** @param array<string, mixed> $row */
    private static function normalizeRow(array $row): array
    {
        $out = [];
        foreach (self::ROW_FIELDS as $field) {
            $value = $row[$field] ?? null;
            $out[$field] = match ($field) {
                'value' => $value === null ? null : (float) $value,
                'value_high' => $value === null ? null : (float) $value,
                'source_year' => $value === null ? null : (int) $value,
                default => $value,
            };
        }

        return $out;
    }
}
