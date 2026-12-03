<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Notifications\NotificationInbox;
use App\Http\Controllers\Controller;
use App\Http\Requests\BulkUpdateNotificationsRequest;
use App\Http\Requests\ListNotificationsRequest;
use App\Http\Requests\NotificationMutationRequest;
use App\Http\Requests\ReadAllNotificationsRequest;
use App\Http\Requests\UpdateNotificationRequest;
use App\Http\Resources\NotificationResource;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

class NotificationController extends Controller
{
    public function index(
        ListNotificationsRequest $request,
        NotificationInbox $inbox,
    ): AnonymousResourceCollection {
        $user = $request->user();
        // Taken before the query so an item that lands while the feed is built
        // is newer than the watermark and cannot be swept up by read-all.
        $generatedAt = now()->utc()->toISOString();
        $notifications = $inbox->paginate(
            $user,
            $request->safe()->only(['category', 'unread', 'archived', 'case']),
            $request->pageSize(),
        );
        $counts = $inbox->unreadCounts($user);

        return NotificationResource::collection($notifications)
            ->additional([
                'meta' => [
                    'unread_count' => $counts['total'],
                    'unread_counts' => $counts,
                    'returned_count' => $notifications->count(),
                    'generated_at' => $generatedAt,
                ],
            ]);
    }

    public function update(
        UpdateNotificationRequest $request,
        NotificationInbox $inbox,
        string $notification,
    ): JsonResponse|NotificationResource {
        $user = $request->user();
        $item = $inbox->update(
            $inbox->find($user, $notification),
            $request->has('is_read') ? $request->boolean('is_read') : null,
            $request->has('archived') ? $request->boolean('archived') : null,
        );

        return (new NotificationResource($item))->additional([
            'meta' => ['unread_counts' => $inbox->unreadCounts($user)],
        ]);
    }

    /**
     * Up to 50 ids, one action. Every id gets its own result: ids the caller
     * cannot see (another owner's, out of scope, or missing) all answer the same
     * `not_found`, so ownership never leaks. Partial failure is a 200.
     */
    public function bulkUpdate(
        BulkUpdateNotificationsRequest $request,
        NotificationInbox $inbox,
    ): JsonResponse {
        $user = $request->user();
        $change = BulkUpdateNotificationsRequest::ACTIONS[$request->validated('action')];
        /** @var array<int, string> $ids */
        $ids = $request->validated('ids');
        $found = $inbox->scoped($user)->whereKey($ids)->get()->keyBy('id');

        $results = [];
        foreach ($ids as $id) {
            $item = $found->get($id);
            if ($item === null) {
                $results[] = ['id' => $id, 'status' => 'failed', 'reason' => 'not_found'];

                continue;
            }
            // Report what this call really changed so a client's Undo reverses
            // only those rows and never flips an already-read item back.
            $readBefore = $item->read_at !== null;
            $archivedBefore = $item->archived_at !== null;
            $updated = $inbox->update($item, $change['is_read'], $change['archived']);
            $results[] = [
                'id' => $id,
                'status' => 'ok',
                'changed' => ($updated->read_at !== null) !== $readBefore
                    || ($updated->archived_at !== null) !== $archivedBefore,
            ];
        }
        $okCount = count(array_filter($results, fn (array $r): bool => $r['status'] === 'ok'));

        return response()->json([
            'data' => $results,
            'meta' => [
                'ok_count' => $okCount,
                'failed_count' => count($results) - $okCount,
                'unread_counts' => $inbox->unreadCounts($user),
            ],
        ]);
    }

    /** Kept for existing callers: the same as PATCH {is_read: true}. */
    public function markRead(
        NotificationMutationRequest $request,
        NotificationInbox $inbox,
        string $notification,
    ): NotificationResource {
        return new NotificationResource(
            $inbox->update($inbox->find($request->user(), $notification), true, null),
        );
    }

    public function markAllAsRead(
        ReadAllNotificationsRequest $request,
        NotificationInbox $inbox,
    ): JsonResponse {
        $user = $request->user();
        $markedCount = $inbox->markAllRead(
            $user,
            $request->filled('before') ? CarbonImmutable::parse($request->validated('before')) : null,
            $request->validated('category'),
        );
        $counts = $inbox->unreadCounts($user);

        return response()->json([
            'data' => [],
            'meta' => [
                'marked_count' => $markedCount,
                'unread_count' => $counts['total'],
                'unread_counts' => $counts,
            ],
        ]);
    }
}
