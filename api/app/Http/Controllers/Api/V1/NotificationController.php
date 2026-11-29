<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Notifications\NotificationInbox;
use App\Http\Controllers\Controller;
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
