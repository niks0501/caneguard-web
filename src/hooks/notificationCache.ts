import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import type {
  AppNotification,
  NotificationUpdate,
  NotificationsFeed,
} from "../domain/notification.types";
import { getNotificationPresentation } from "../domain/notificationPresentation";
import { notificationsKeys } from "./notificationQueries";

type CachedData = NotificationsFeed | InfiniteData<NotificationsFeed> | undefined;
export type NotificationSnapshot = [readonly unknown[], CachedData][];

function isCountedAsUnread(item: AppNotification) {
  return !item.isRead && !item.archivedAt;
}

function patchItem(item: AppNotification, update: NotificationUpdate): AppNotification {
  const now = new Date().toISOString();
  return {
    ...item,
    ...(update.isRead === undefined
      ? {}
      : { isRead: update.isRead, readAt: update.isRead ? (item.readAt ?? now) : null }),
    ...(update.archived === undefined
      ? {}
      : { archivedAt: update.archived ? (item.archivedAt ?? now) : null }),
  };
}

function patchFeed(feed: NotificationsFeed, id: string, update: NotificationUpdate) {
  const previous = feed.notifications.find((item) => item.id === id);
  if (!previous) return feed;

  const next = patchItem(previous, update);
  const delta = Number(isCountedAsUnread(next)) - Number(isCountedAsUnread(previous));
  const category =
    previous.category ?? getNotificationPresentation(previous.eventType).category;

  return {
    ...feed,
    notifications: feed.notifications.map((item) => (item.id === id ? next : item)),
    unreadCount: Math.max(0, feed.unreadCount + delta),
    unreadCounts: feed.unreadCounts
      ? {
          ...feed.unreadCounts,
          total: Math.max(0, feed.unreadCounts.total + delta),
          [category]: Math.max(0, feed.unreadCounts[category] + delta),
        }
      : undefined,
  };
}

function patchData(data: CachedData, id: string, update: NotificationUpdate): CachedData {
  if (!data) return data;
  if ("pages" in data) {
    return { ...data, pages: data.pages.map((page) => patchFeed(page, id, update)) };
  }
  return patchFeed(data, id, update);
}

/** Applies a change to every cached feed and returns what is needed to undo it. */
export function applyOptimisticUpdate(
  queryClient: QueryClient,
  id: string,
  update: NotificationUpdate,
): NotificationSnapshot {
  const snapshot = queryClient.getQueriesData<CachedData>({
    queryKey: notificationsKeys.all,
  }) as NotificationSnapshot;
  for (const [key, data] of snapshot) {
    queryClient.setQueryData(key, patchData(data, id, update));
  }
  return snapshot;
}

export function restoreSnapshot(queryClient: QueryClient, snapshot: NotificationSnapshot) {
  for (const [key, data] of snapshot) queryClient.setQueryData(key, data);
}
