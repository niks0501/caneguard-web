import { queryOptions } from "@tanstack/react-query";
import { notificationsRepository } from "../services/notifications.service";
import { getOperationalQueryRefreshOptions } from "./queryRefresh";

/** The API accepts up to 50; the bell loads the full page so filters work client-side. */
export const NOTIFICATION_FEED_LIMIT = 50;

export const notificationsKeys = {
  all: ["notifications"] as const,
  feed: (limit = NOTIFICATION_FEED_LIMIT) => [...notificationsKeys.all, "feed", limit] as const,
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
