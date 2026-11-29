<?php

namespace App\Actions\Reports;

use App\Models\Report;
use App\Models\ReportFarmer;
use App\Models\User;
use App\Support\MaskedEmail;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;

/**
 * Candidates a reviewer may connect to a case. Shows name, barangay and a masked
 * email only. Suggestions are a ranked hint for a human to confirm; nothing here
 * links anyone.
 */
class FindReportFarmerCandidates
{
    public const MAX_SUGGESTIONS = 5;

    public const MAX_SEARCH_RESULTS = 15;

    /** Farmers a link can be made to: active farmers with a verified email. */
    private function eligible(): Builder
    {
        return User::query()
            ->where('role', User::ROLE_FARMER)
            ->where('is_active', true)
            ->whereNotNull('email_verified_at');
    }

    /** @return Collection<int, array<string, mixed>> */
    public function suggestions(Report $report): Collection
    {
        $tokens = $this->tokens((string) $report->farmer_or_farm_owner_name);
        if ($tokens === []) {
            return collect();
        }

        $candidates = $this->eligible()
            ->whereNotIn('id', $this->linkedIds($report))
            ->where(function (Builder $query) use ($tokens): void {
                foreach ($tokens as $token) {
                    $query->orWhere('name', 'like', '%'.$this->escape($token).'%');
                }
            })
            ->limit(200)
            ->get();

        return $candidates
            ->map(function (User $farmer) use ($report, $tokens): array {
                $overlap = count(array_intersect($tokens, $this->tokens($farmer->name)));

                return ['farmer' => $farmer, 'overlap' => $overlap, 'barangay_match' => $this->sameBarangay($farmer, $report)];
            })
            ->filter(fn (array $row) => $row['overlap'] > 0)
            // Name overlap decides first; an exact barangay match breaks ties and lifts equal names.
            ->sort(fn (array $a, array $b) => [$b['overlap'] * 2 + (int) $b['barangay_match'], $a['farmer']->name]
                <=> [$a['overlap'] * 2 + (int) $a['barangay_match'], $b['farmer']->name])
            ->take(self::MAX_SUGGESTIONS)
            ->map(fn (array $row) => $this->present($row['farmer'], $row['barangay_match']))
            ->values();
    }

    /** @return Collection<int, array<string, mixed>> */
    public function search(Report $report, ?string $term, ?string $barangay): Collection
    {
        $term = trim((string) $term);
        if ($term === '' && ($barangay === null || $barangay === '')) {
            return collect();
        }

        $query = $this->eligible()
            ->when($term !== '', fn (Builder $q) => $q->where(
                fn (Builder $q) => $q->where('name', 'like', '%'.$this->escape($term).'%')
                    ->orWhere('email', $term),
            ))
            ->when($barangay, fn (Builder $q, string $b) => $q->where('barangay', $b));

        $linked = $this->linkedIds($report);

        return $query->orderBy('name')->orderBy('id')->limit(self::MAX_SEARCH_RESULTS)->get()
            ->map(fn (User $farmer) => $this->present($farmer, $this->sameBarangay($farmer, $report))
                + ['linked' => in_array($farmer->getKey(), $linked, true)])
            ->values();
    }

    /** @return array<int, int> */
    private function linkedIds(Report $report): array
    {
        return ReportFarmer::query()->where('report_id', $report->getKey())->active()
            ->pluck('farmer_user_id')->map(fn ($id) => (int) $id)->all();
    }

    /** @return array<string, mixed> */
    private function present(User $farmer, bool $barangayMatch): array
    {
        return [
            'uuid' => $farmer->uuid,
            'name' => $farmer->name,
            'barangay' => $farmer->barangay,
            'masked_email' => MaskedEmail::mask($farmer->email),
            'barangay_match' => $barangayMatch,
        ];
    }

    private function sameBarangay(User $farmer, Report $report): bool
    {
        $home = mb_strtolower(trim((string) $farmer->barangay));

        return $home !== '' && $home === mb_strtolower(trim((string) $report->barangay));
    }

    /** @return array<int, string> */
    private function tokens(string $name): array
    {
        $words = preg_split('/[^\p{L}\p{N}]+/u', mb_strtolower($name), -1, PREG_SPLIT_NO_EMPTY) ?: [];

        return array_values(array_unique(array_filter($words, fn (string $w) => mb_strlen($w) >= 2)));
    }

    private function escape(string $value): string
    {
        return str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $value);
    }
}
