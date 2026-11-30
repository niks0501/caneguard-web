import { infiniteQueryOptions, keepPreviousData, queryOptions } from "@tanstack/react-query";
import type { NotificationCategory } from "../domain/notificationPresentation";
import { notificationsRepository } from "../services/notifications.service";
import { getOperationalQueryRefreshOptions } from "./queryRefresh";

/** The API accepts up to 50; the bell loads the full page so filters work client-side. */
export const NOTIFICATION_FEED_LIMIT = 50;
export const NOTIFICATION_PAGE_SIZE = 20;

export interface NotificationPageFilters {
  category?: NotificationCategory;
  unread?: boolean;
  archived?: boolean;
  caseQuery?: string;
}

export const notificationsKeys = {
  all: ["notifications"] as const,
  feed: (limit = NOTIFICATION_FEED_LIMIT) => [...notificationsKeys.all, "feed", limit] as const,
  pages: (filters: NotificationPageFilters) => [...notificationsKeys.all, "pages", filters] as const,
};

export const notificationsQueryOptions = (
  options: { enabled?: boolean; limit?: number } = {},
) => {
  const limit = options.limit ?? NOTIFICATION_FEED_LIMIT;

  return queryOptions({
    queryKey: notificationsKeys.feed(limit),
    queryFn: () => notificationsRepository.listNotifications(limit),
    enabled: options.enabled,
    ...getOperationalQueryRefreshOptions(),
  });
};

export const notificationPagesQueryOptions = (filters: NotificationPageFilters) =>
  infiniteQueryOptions({
    queryKey: notificationsKeys.pages(filters),
    queryFn: ({ pageParam }) =>
      notificationsRepository.listNotificationsPage({
        ...filters,
        cursor: pageParam,
        perPage: NOTIFICATION_PAGE_SIZE,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // Changing tab or search keeps the current rows up until the next ones arrive.
    placeholderData: keepPreviousData,
    ...getOperationalQueryRefreshOptions(),
  });
