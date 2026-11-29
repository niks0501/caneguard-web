<?php

namespace App\Actions\Reports;

use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;

/**
 * Registered farmers an inspector may attach to a report: active, verified farmers
 * whose home barangay is the one asked for, matched on the start of the name or on
 * any word in it. Returns models; the resource decides what is exposed (uuid, name
 * and barangay only).
 */
class LookupInspectorFarmers
{
    public const MIN_QUERY_LENGTH = 3;

    public const MAX_RESULTS = 20;

    /** @return Collection<int, User> */
    public function handle(string $barangay, string $term): Collection
    {
        $like = $this->escape(mb_strtolower(trim($term)));

        return $this->eligible()
            ->whereRaw('LOWER(barangay) = ?', [mb_strtolower(trim($barangay))])
            ->where(fn (Builder $query) => $query
                ->whereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$like.'%'])
                ->orWhereRaw("LOWER(name) LIKE ? ESCAPE '!'", ['% '.$like.'%']))
            ->orderBy('name')
            ->orderBy('id')
            ->limit(self::MAX_RESULTS)
            ->get(['id', 'uuid', 'name', 'barangay']);
    }

    /** The same rule {@see LinkReportFarmer::assertEligible()} enforces on persist. */
    private function eligible(): Builder
    {
        return User::query()
            ->where('role', User::ROLE_FARMER)
            ->where('is_active', true)
            ->whereNotNull('email_verified_at');
    }

    private function escape(string $value): string
    {
        return str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $value);
    }
}
