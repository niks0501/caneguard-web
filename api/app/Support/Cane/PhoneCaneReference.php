<?php

namespace App\Support\Cane;

/**
 * The only slice of the reference set a phone may hold: the set version, the yield per hectare
 * and the truckload size. Tonnes only. Nothing here can carry a payment or a cost.
 * Shape: api/docs/mobile-cane-reference-v1.md.
 */
final class PhoneCaneReference
{
    /** @return array{version: int, yield_t_per_ha: ?float, truckload_t: ?float} */
    public static function current(): array
    {
        $set = CaneReferenceSet::current();
        $yield = $set->yieldTonnesPerHectare();
        $truck = $set->truckloadTonnes();

        return [
            'version' => $set->version,
            'yield_t_per_ha' => $yield !== null && $yield > 0 ? $yield : null,
            'truckload_t' => $truck !== null && $truck > 0 ? $truck : null,
        ];
    }
}
