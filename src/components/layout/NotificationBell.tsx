import { Bell, Check, LoaderCircle, RefreshCw, Settings } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { Link } from "react-router";
import { routes } from "../../app/routes";
import type { AppNotification } from "../../domain/notification.types";
import {
  formatUpdatedAgo,
  getNotificationPresentation,
} from "../../domain/notificationPresentation";
import type { NotificationCategory } from "../../domain/notificationPresentation";
import { formatDateTime } from "../../lib/formatters";
import { Button } from "../ui/Button";
import {
  useMarkAllNotificationsRead,
  useNotifications,
} from "../../hooks/useNotifications";
import { NOTIFICATION_FEED_LIMIT } from "../../hooks/notificationQueries";
import { NotificationList } from "../notifications/NotificationList";
import { WEB_MOBILE_PUSH_SETTINGS_ENABLED } from "../../domain/notificationFeatures";
import { NotificationPreferencesDialog } from "../notifications/NotificationPreferencesDialog";
import { useNotificationRowActions } from "../notifications/useNotificationRowActions";

const categoryOf = (item: AppNotification) =>
  getNotificationPresentation(item.eventType, {
    category: item.category,
    priority: item.priority,
  }).category;

export const MARK_ALL_UNDO_MS = 5000;
const UPDATED_REFRESH_MS = 30_000;

type NotificationFilter = "all" | "unread" | "action" | "reminders";

const filterLabels: Record<NotificationFilter, string> = {
  all: "All",
  unread: "Unread",
  action: "Action needed",
  reminders: "Reminders",
};
const filterOrder: NotificationFilter[] = ["all", "unread", "action", "reminders"];

const emptyMessages: Record<NotificationFilter, string> = {
  all: "No attention items yet. New submitted cases will appear here.",
  unread: "You're all caught up. Nothing unread.",
  action: "You're all caught up. Nothing needs action.",
  reminders: "You're all caught up. No reminders.",
};

export function NotificationBell({ enabled = true }: { enabled?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [prefsCategory, setPrefsCategory] = useState<NotificationCategory | undefined>();
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const [now, setNow] = useState(() => new Date());
  const [announcement, setAnnouncement] = useState("");
  const notificationsQuery = useNotifications({
    enabled,
    limit: NOTIFICATION_FEED_LIMIT,
  });
  const { actions: rowActions, toast: rowToast } = useNotificationRowActions({
    onNavigate: () => setIsOpen(false),
  });
  const markAllRead = useMarkAllNotificationsRead();
  const rawNotifications = useMemo(
    () => notificationsQuery.data?.notifications.filter((item) => !item.archivedAt),
    [notificationsQuery.data?.notifications],
  );
  const feedGeneratedAt = notificationsQuery.data?.generatedAt ?? null;
  const rawUnreadCount = notificationsQuery.data?.unreadCount ?? 0;

  // Optimistic "mark all as read": ids shown as read while the 5 s Undo window runs.
  const [pendingReadIds, setPendingReadIds] = useState<ReadonlySet<string> | null>(null);
  const [markAllFailed, setMarkAllFailed] = useState(false);
  const pendingRef = useRef<{ timer: number; before: string | null } | null>(null);
  const markAllMutateRef = useRef(markAllRead.mutateAsync);
  useEffect(() => {
    markAllMutateRef.current = markAllRead.mutateAsync;
  });

  const notifications = useMemo(() => {
    const feed = rawNotifications ?? [];
    if (!pendingReadIds) return feed;
    return feed.map((item) =>
      !item.isRead && pendingReadIds.has(item.id) ? { ...item, isRead: true } : item,
    );
  }, [rawNotifications, pendingReadIds]);
  // Mark-all covers every unread item up to the watermark, not just the 50
  // shown, so the optimistic count settles at zero rather than at
  // total-minus-feed-size.
  const unreadCount = pendingReadIds ? 0 : rawUnreadCount;

  const sendMarkAll = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    pendingRef.current = null;
    // The watermark is the feed the user was looking at, so an item that
    // arrived during the Undo window is not marked read.
    void markAllMutateRef.current({ before: pending.before }).then(
      () => setPendingReadIds(null),
      () => {
        setPendingReadIds(null);
        setMarkAllFailed(true);
      },
    );
  }, []);

  useEffect(() => {
    const flush = () => sendMarkAll();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") sendMarkAll();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
      sendMarkAll();
    };
  }, [sendMarkAll]);

  const markAllAsRead = () => {
    if (pendingRef.current || unreadCount === 0) return;
    setMarkAllFailed(false);
    setPendingReadIds(
      new Set(notifications.filter((item) => !item.isRead).map((item) => item.id)),
    );
    pendingRef.current = {
      timer: window.setTimeout(sendMarkAll, MARK_ALL_UNDO_MS),
      before: feedGeneratedAt,
    };
  };

  const undoMarkAll = () => {
    if (pendingRef.current) window.clearTimeout(pendingRef.current.timer);
    pendingRef.current = null;
    setPendingReadIds(null);
  };

  // Tab title badge.
  useEffect(() => {
    if (unreadCount <= 0) return;
    const base = document.title.replace(/^\(\d+\)\s/, "");
    const badged = `(${unreadCount}) ${base}`;
    document.title = badged;
    return () => {
      if (document.title === badged) document.title = base;
    };
  }, [unreadCount]);

  // Announce notifications that arrive between fetches (never on first load).
  const seenIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!rawNotifications) return;
    const seen = seenIdsRef.current;
    seenIdsRef.current = new Set(rawNotifications.map((item) => item.id));
    if (!seen) return;
    const arrived = rawNotifications.filter((item) => !seen.has(item.id));
    if (arrived.length === 0) return;
    setAnnouncement(
      arrived.length === 1
        ? `1 new notification: ${arrived[0].title}`
        : `${arrived.length} new notifications`,
    );
  }, [rawNotifications]);

  const closePanel = useCallback((returnFocus: boolean) => {
    setIsOpen(false);
    if (returnFocus) bellRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePanel(true);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, closePanel]);

  useEffect(() => {
    if (isOpen) panelRef.current?.focus();
  }, [isOpen]);

  // Keep "Updated 2m ago" (and the rows' relative times) fresh while the panel is open.
  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setInterval(() => setNow(new Date()), UPDATED_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [isOpen]);

  const openSettings = (category?: NotificationCategory) => {
    setPrefsCategory(category);
    setIsOpen(false);
    setPrefsOpen(true);
  };

  const toggleNotifications = () => {
    if (!isOpen) {
      setNow(new Date());
      if (enabled) void notificationsQuery.refetch();
    }
    setIsOpen(!isOpen);
  };

  const actionUnread = notifications.filter(
    (item) => !item.isRead && categoryOf(item) === "action_needed",
  ).length;
  const reminderUnread = notifications.filter(
    (item) => !item.isRead && categoryOf(item) === "reminder",
  ).length;
  const filterCounts: Record<NotificationFilter, number> = {
    all: notifications.length,
    unread: unreadCount,
    action: actionUnread,
    reminders: reminderUnread,
  };

  const visible = notifications.filter((item) => {
    const category = categoryOf(item);
    if (filter === "unread") return !item.isRead;
    if (filter === "action") return category === "action_needed";
    if (filter === "reminders") return category === "reminder";
    return true;
  });

  const handleTabKeyDown = (event: ReactKeyboardEvent, index: number) => {
    let next: number;
    if (event.key === "ArrowRight") next = (index + 1) % filterOrder.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + filterOrder.length) % filterOrder.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = filterOrder.length - 1;
    else return;
    event.preventDefault();
    setFilter(filterOrder[next]);
    panelRef.current
      ?.querySelector<HTMLElement>(`#notification-tab-${filterOrder[next]}`)
      ?.focus();
  };

  const showEmpty =
    !notificationsQuery.isPending && !notificationsQuery.isError && visible.length === 0;

  return (
    <div className="notification-center" ref={rootRef}>
      <button
        ref={bellRef}
        className={`header-icon header-notifications${isOpen ? " is-open" : ""}`}
        type="button"
        aria-label={
          unreadCount > 0
            ? `Notifications, ${unreadCount} unread`
            : "Notifications"
        }
        aria-expanded={isOpen}
        aria-controls="notification-panel"
        onClick={toggleNotifications}
      >
        <Bell aria-hidden="true" />
        {unreadCount > 0 ? (
          <span className="notification-count" aria-hidden="true">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </button>

      <div className="sr-only" aria-live="polite" role="log">
        {announcement}
      </div>

      {pendingReadIds ? (
        <div className="notification-toast" role="status">
          <span>{pendingReadIds.size} marked as read</span>
          <button type="button" onClick={undoMarkAll}>
            Undo
          </button>
        </div>
      ) : null}

      {rowToast}

      {WEB_MOBILE_PUSH_SETTINGS_ENABLED && prefsOpen ? (
        <NotificationPreferencesDialog
          open
          initialCategory={prefsCategory}
          onClose={() => {
            setPrefsOpen(false);
            bellRef.current?.focus();
          }}
        />
      ) : null}

      {isOpen ? (
        <section
          className="notification-panel"
          id="notification-panel"
          role="dialog"
          aria-label="Notifications"
          tabIndex={-1}
          ref={panelRef}
        >
          <div className="notification-panel__header">
            <div>
              <h2>Notifications</h2>
              <span>
                {unreadCount > 0
                  ? `${unreadCount} unread ${unreadCount === 1 ? "item" : "items"}`
                  : "All caught up"}
              </span>
              {notificationsQuery.dataUpdatedAt > 0 ? (
                <span className="notification-panel__updated">
                  <time
                    dateTime={new Date(notificationsQuery.dataUpdatedAt).toISOString()}
                    title={formatDateTime(new Date(notificationsQuery.dataUpdatedAt).toISOString())}
                  >
                    {formatUpdatedAgo(notificationsQuery.dataUpdatedAt, now)}
                  </time>
                </span>
              ) : null}
            </div>
            <div className="notification-panel__actions">
              <button
                className="notification-panel__icon"
                type="button"
                aria-label="Refresh notifications"
                disabled={notificationsQuery.isFetching}
                onClick={() => void notificationsQuery.refetch()}
              >
                <RefreshCw
                  className={notificationsQuery.isFetching ? "spin" : ""}
                  aria-hidden="true"
                />
              </button>
              {WEB_MOBILE_PUSH_SETTINGS_ENABLED ? (
                <button
                  className="notification-panel__icon notification-panel__settings"
                  type="button"
                  aria-label="Notification settings"
                  onClick={() => openSettings()}
                >
                  <Settings aria-hidden="true" />
                </button>
              ) : null}
              <button
                className="notification-panel__mark-all"
                type="button"
                disabled={unreadCount === 0 || markAllRead.isPending}
                onClick={markAllAsRead}
              >
                {markAllRead.isPending ? (
                  <LoaderCircle className="spin" aria-hidden="true" />
                ) : (
                  <Check aria-hidden="true" />
                )}
                <span>Mark all as read</span>
              </button>
            </div>
          </div>

          <div className="notification-tabs" role="tablist" aria-label="Filter notifications">
            {filterOrder.map((key, index) => (
              <button
                key={key}
                id={`notification-tab-${key}`}
                className="notification-tab"
                type="button"
                role="tab"
                aria-selected={filter === key}
                aria-controls="notification-tabpanel"
                tabIndex={filter === key ? 0 : -1}
                onClick={() => setFilter(key)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
              >
                {filterLabels[key]}
                <span className="notification-tab__count">{filterCounts[key]}</span>
              </button>
            ))}
          </div>

          {notificationsQuery.isPending ? (
            <p className="notification-panel__state" role="status">
              Loading notifications...
            </p>
          ) : null}
          {notificationsQuery.isError ? (
            <div className="notification-panel__state notification-panel__state--error" role="alert">
              <p>Notifications are temporarily unavailable. Refresh to try again.</p>
              <Button
                type="button"
                variant="secondary"
                disabled={notificationsQuery.isFetching}
                onClick={() => void notificationsQuery.refetch()}
              >
                Try again
              </Button>
            </div>
          ) : null}
          {markAllRead.isError || markAllFailed ? (
            <p className="notification-panel__state notification-panel__state--error" role="alert">
              The notification could not be updated. Your inbox is still available.
            </p>
          ) : null}
          {showEmpty ? (
            <p className="notification-panel__state">{emptyMessages[filter]}</p>
          ) : null}
          <div
            id="notification-tabpanel"
            role="tabpanel"
            aria-labelledby={`notification-tab-${filter}`}
          >
            {visible.length > 0 ? (
              <NotificationList
                items={visible}
                now={now}
                actions={rowActions}
                onOpenSettings={WEB_MOBILE_PUSH_SETTINGS_ENABLED ? openSettings : undefined}
              />
            ) : null}
          </div>
          <div className="notification-panel__footer">
            <Link
              className="notification-panel__view-all"
              to={routes.notifications}
              aria-keyshortcuts="g n"
              title="View all notifications (press g, then n)"
              onClick={() => setIsOpen(false)}
            >
              View all notifications
            </Link>
          </div>
        </section>
      ) : null}
    </div>
  );
}
