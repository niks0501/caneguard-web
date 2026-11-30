import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type {
  NotificationBulkAction,
  NotificationUpdate,
  NotificationsFeed,
} from "../domain/notification.types";
import type { NotificationCategory } from "../domain/notificationPresentation";
import { notificationsRepository } from "../services/notifications.service";
import {
  applyOptimisticUpdate,
  restoreSnapshot,
  type NotificationSnapshot,
} from "./notificationCache";
import {
  notificationPagesQueryOptions,
  notificationsKeys,
  notificationsQueryOptions,
  type NotificationPageFilters,
} from "./notificationQueries";

export function useNotifications(options: {
  enabled?: boolean;
  limit?: number;
} = {}) {
  return useQuery(notificationsQueryOptions(options));
}

/** Cursor-paginated inbox for the full page. */
export function useNotificationPages(filters: NotificationPageFilters) {
  return useInfiniteQuery(notificationPagesQueryOptions(filters));
}

export function useMarkNotificationRead() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (notificationId: string) =>
      notificationsRepository.markNotificationRead(notificationId),
    onMutate: (notificationId) =>
      applyOptimisticUpdate(queryClient, notificationId, { isRead: true }),
    onError: (_error, _id, snapshot) => {
      if (snapshot) restoreSnapshot(queryClient, snapshot);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: notificationsKeys.all }),
  });
}

/** Optimistic read/unread and archive/unarchive; rolls back when the server refuses. */
export function useUpdateNotification() {
  const queryClient = useQueryClient();

  return useMutation<
    unknown,
    Error,
    { id: string; update: NotificationUpdate },
    NotificationSnapshot
  >({
    mutationFn: ({ id, update }) => notificationsRepository.updateNotification(id, update),
    onMutate: async ({ id, update }) => {
      await queryClient.cancelQueries({ queryKey: notificationsKeys.all });
      return applyOptimisticUpdate(queryClient, id, update);
    },
    onError: (_error, _variables, snapshot) => {
      if (snapshot) restoreSnapshot(queryClient, snapshot);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: notificationsKeys.all }),
  });
}

/**
 * `before` is the `generatedAt` of the feed the user was looking at, so an item
 * that arrived after it is never marked read by mistake.
 */
export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (options: { before?: string | null; category?: NotificationCategory } = {}) =>
      notificationsRepository.markAllNotificationsRead(options),
    onSuccess: (_result, options) => {
      queryClient.setQueryData<NotificationsFeed>(
        notificationsKeys.feed(),
        (current) => {
          if (!current) return current;

          const readAt = new Date().toISOString();
          const covered = (createdAt: string | null) =>
            !options?.before || !createdAt || createdAt <= options.before;
          const notifications = current.notifications.map((notification) =>
            !notification.archivedAt && covered(notification.createdAt)
              ? {
                  ...notification,
                  isRead: true,
                  readAt: notification.readAt ?? readAt,
                }
              : notification,
          );
          return {
            ...current,
            notifications,
            unreadCount: notifications.filter(
              (item) => !item.isRead && !item.archivedAt,
            ).length,
          };
        },
      );
      return queryClient.invalidateQueries({
        queryKey: notificationsKeys.all,
      });
    },
  });
}

/** Bulk read/archive and their Undo inverses. Every id gets its own result; the lists refetch afterwards. */
export function useBulkUpdateNotifications() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ ids, action }: { ids: string[]; action: NotificationBulkAction }) =>
      notificationsRepository.bulkUpdateNotifications(ids, action),
    onSettled: () => queryClient.invalidateQueries({ queryKey: notificationsKeys.all }),
  });
}
