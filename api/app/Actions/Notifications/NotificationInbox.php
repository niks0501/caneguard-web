<?php

namespace App\Actions\Notifications;

use App\Models\Report;
use App\Models\User;
use App\Models\UserNotification;
use App\Notifications\NotificationTaxonomy;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Relations\Relation;
use Illuminate\Pagination\CursorPaginator;

/**
 * Shared reads and writes for the web inbox and the mobile mirror. Every query
 * starts from {@see ScopeNotifications}, so owner and district scope hold on
 * every path, and filtering uses the indexed taxonomy columns.
 */
final class NotificationInbox
{
    public const MAX_PER_PAGE = 50;

    public const DEFAULT_PER_PAGE = 20;

    /** Reference-code search never fans out past this many cases. */
    private const MAX_CASE_MATCHES = 500;

    public function __construct(private readonly ScopeNotifications $scope) {}

    public function scoped(User $user): Builder|Relation
    {
        return $this->scope->handle($user->notifications(), $user);
    }

    /** @param  array<string, mixed>  $filters */
    public function paginate(User $user, array $filters, int $perPage): CursorPaginator
    {
        $query = $this->scoped($user);
        $query->{(bool) ($filters['archived'] ?? false) ? 'whereNotNull' : 'whereNull'}('archived_at');

        if (! empty($filters['category'])) {
            $query->where('category', $filters['category']);
        }
        if (! empty($filters['unread'])) {
            $query->whereNull('read_at');
        }
        if (isset($filters['case']) && $filters['case'] !== '') {
            $query->whereIn('group_key', $this->caseGroupKeys($user, (string) $filters['case']));
        }

        return $query
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->cursorPaginate($perPage);
    }

    /**
     * Unread, non-archived counts: a total plus one entry per category.
     *
     * @return array<string, int>
     */
    public function unreadCounts(User $user): array
    {
        $byCategory = $this->scoped($user)
            ->whereNull('read_at')
            ->whereNull('archived_at')
            ->reorder()
            ->selectRaw('category, count(*) as aggregate')
            ->groupBy('category')
            ->pluck('aggregate', 'category');

        $counts = ['total' => (int) $byCategory->sum()];
        foreach (NotificationTaxonomy::CATEGORIES as $category) {
            $counts[$category] = (int) ($byCategory[$category] ?? 0);
        }

        return $counts;
    }

    public function find(User $user, string $id): UserNotification
    {
        /** @var UserNotification */
        return $this->scoped($user)->whereKey($id)->firstOrFail();
    }

    /** Partial and idempotent: an already-satisfied change keeps its first timestamp. */
    public function update(UserNotification $notification, ?bool $isRead, ?bool $archived): UserNotification
    {
        $now = now();
        if ($isRead === true && $notification->read_at === null) {
            $notification->read_at = $now;
        } elseif ($isRead === false && $notification->read_at !== null) {
            $notification->read_at = null;
        }
        if ($archived === true && $notification->archived_at === null) {
            $notification->archived_at = $now;
        } elseif ($archived === false && $notification->archived_at !== null) {
            $notification->archived_at = null;
        }
        if ($notification->isDirty()) {
            $notification->save();
        }

        return $notification->refresh();
    }

    /**
     * Mark unread, non-archived items read. `$before` limits the change to items
     * created before the whole second that holds that instant. `created_at` is
     * stored to the second, so an item stamped in the watermark's own second may
     * have arrived after the feed the user saw; it stays unread rather than
     * being marked read unseen.
     */
    public function markAllRead(User $user, ?CarbonImmutable $before, ?string $category): int
    {
        $query = $this->scoped($user)->whereNull('read_at')->whereNull('archived_at');
        if ($before !== null) {
            $query->where('created_at', '<', $before->utc()->startOfSecond());
        }
        if ($category !== null) {
            $query->where('category', $category);
        }

        return $query->update(['read_at' => now()]);
    }

    /** @return array<int, string> */
    private function caseGroupKeys(User $user, string $reference): array
    {
        $escaped = addcslashes($reference, '\\%_');
        $uuids = Report::query()->visibleTo($user, false)
            ->where('reports.reference_code', 'like', $escaped.'%')
            ->limit(self::MAX_CASE_MATCHES)
            ->pluck('reports.uuid');

        // An empty list matches nothing, which is the honest answer.
        return $uuids->map(fn (string $uuid): string => NotificationTaxonomy::groupKey(null, $uuid))->all();
    }
}
