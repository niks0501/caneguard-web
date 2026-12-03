<?php

namespace App\Support\Cane;

/**
 * The one rule for turning a farmer's stated truckloads into tonnes.
 *
 * - An explicit `cane_reference_version` that resolves: that set's truckload size ('captured').
 * - An explicit version that does not resolve (never existed, or no valid size): no tonnes
 *   ('unavailable'). The current set is never substituted for a version the phone named.
 * - No version (older phones): the current set, flagged 'approximate'.
 */
final class TruckloadConversion
{
    public const CAPTURED = 'captured';

    public const APPROXIMATE = 'approximate';

    public const UNAVAILABLE = 'unavailable';

    /** @var array<int, ?CaneReferenceSet> */
    private array $sets = [];

    public function __construct(private readonly CaneReferenceSet $current) {}

    /** @return array{tonnes_per_load: ?float, basis: string} */
    public function for(?int $version): array
    {
        if ($version === null) {
            $truck = self::valid($this->current);

            return ['tonnes_per_load' => $truck, 'basis' => $truck === null ? self::UNAVAILABLE : self::APPROXIMATE];
        }
        $set = $version === $this->current->version
            ? $this->current
            : ($this->sets[$version] ??= CaneReferenceSet::atVersion($version));
        $truck = $set === null ? null : self::valid($set);

        return ['tonnes_per_load' => $truck, 'basis' => $truck === null ? self::UNAVAILABLE : self::CAPTURED];
    }

    private static function valid(CaneReferenceSet $set): ?float
    {
        $truck = $set->truckloadTonnes();

        return $truck !== null && $truck > 0 ? $truck : null;
    }
}
