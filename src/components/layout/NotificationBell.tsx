import { Bell, Check, LoaderCircle, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { useNavigate } from "react-router";
import type { AppNotification } from "../../domain/notification.types";
import {
  categoryLabels,
  formatRelativeTime,
  getNotificationPresentation,
  groupByDay,
} from "../../domain/notificationPresentation";
import { formatCalendarDaysInText, formatDateTime } from "../../lib/formatters";
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
} from "../../hooks/useNotifications";
import { NOTIFICATION_FEED_LIMIT } from "../../hooks/notificationQueries";

/**
 * Only these event types carry a raw target visit date. Every other message is
 * shown verbatim because some embed user-supplied text (for example an advisory
 * title) that must not be reinterpreted as a date.
 */
const visitDateEventTypes = [
  "field_validation_assigned",
  "field_validation_assignment_changed",
  "follow_up_due",
];

export const MARK_ALL_UNDO_MS = 5000;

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

function presentNotificationMessage(notification: AppNotification) {
  return visitDateEventTypes.includes(notification.eventType)
    ? formatCalendarDaysInText(notification.message)
    : notification.message;
}

function notificationLabel(notification: AppNotification) {
  const base = `${notification.title}: ${presentNotificationMessage(notification)}`;
  return notification.isRead ? base : `Unread. ${base}`;
}

function absoluteTime(timestamp: string | null) {
  if (!timestamp) return undefined;
  return Number.isNaN(new Date(timestamp).getTime()) ? undefined : formatDateTime(timestamp);
}

export function NotificationBell({ enabled = true }: { enabled?: boolean }) {
  const navigate = useNavigate();
  const rootRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [announcement, setAnnouncement] = useState("");
  const notificationsQuery = useNotifications({
    enabled,
    limit: NOTIFICATION_FEED_LIMIT,
  });
  const markRead = useMarkNotificationRead();
  const markAllRead = useMarkAllNotificationsRead();
  const rawNotifications = notificationsQuery.data?.notifications;
  const rawUnreadCount = notificationsQuery.data?.unreadCount ?? 0;

  // Optimistic "mark all as read": ids shown as read while the 5 s Undo window runs.
  const [pendingReadIds, setPendingReadIds] = useState<ReadonlySet<string> | null>(null);
  const [markAllFailed, setMarkAllFailed] = useState(false);
  const pendingRef = useRef<{ timer: number } | null>(null);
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
  const unreadCount = Math.max(0, rawUnreadCount - (pendingReadIds?.size ?? 0));

  const sendMarkAll = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    pendingRef.current = null;
    void markAllMutateRef.current().then(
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

  const toggleNotifications = () => {
    if (!isOpen) {
      setNow(new Date());
      if (enabled) void notificationsQuery.refetch();
    }
    setIsOpen(!isOpen);
  };

  const openNotification = (notification: AppNotification) => {
    setIsOpen(false);
    if (notification.caseUuid) {
      navigate(`/reports/${encodeURIComponent(notification.caseUuid)}`);
    }
    if (!notification.isRead) {
      void markRead.mutateAsync(notification.id).catch(() => {
        // Idempotent background acknowledgment, navigation never blocked
      });
    }
  };

  const actionUnread = notifications.filter(
    (item) =>
      !item.isRead && getNotificationPresentation(item.eventType).category === "action_needed",
  ).length;
  const reminderUnread = notifications.filter(
    (item) =>
      !item.isRead && getNotificationPresentation(item.eventType).category === "reminder",
  ).length;
  const filterCounts: Record<NotificationFilter, number> = {
    all: notifications.length,
    unread: unreadCount,
    action: actionUnread,
    reminders: reminderUnread,
  };

  const visible = notifications.filter((item) => {
    const { category } = getNotificationPresentation(item.eventType);
    if (filter === "unread") return !item.isRead;
    if (filter === "action") return category === "action_needed";
    if (filter === "reminders") return category === "reminder";
    return true;
  });
  const groups = groupByDay(visible, now);
  const activeId =
    visible.find((item) => item.id === activeRowId)?.id ?? visible[0]?.id ?? null;

  const focusRow = (id: string) => {
    setActiveRowId(id);
    panelRef.current
      ?.querySelector<HTMLElement>(`[data-notification-id="${CSS.escape(id)}"]`)
      ?.focus();
  };

  const handleRowKeyDown = (event: ReactKeyboardEvent, index: number) => {
    let next: number;
    if (event.key === "ArrowDown") next = Math.min(visible.length - 1, index + 1);
    else if (event.key === "ArrowUp") next = Math.max(0, index - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = visible.length - 1;
    else return;
    event.preventDefault();
    focusRow(visible[next].id);
  };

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
            <p className="notification-panel__state notification-panel__state--error" role="alert">
              Notifications are temporarily unavailable. Refresh to try again.
            </p>
          ) : null}
          {markRead.isError || markAllRead.isError || markAllFailed ? (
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
              <div className="notification-list">
                {groups.map((group) => (
                  <section key={group.label} aria-label={group.label}>
                    <h3 className="notification-group">{group.label}</h3>
                    <ul>
                      {group.items.map((notification) => {
                        const index = visible.indexOf(notification);
                        const { category, priority, icon: Icon } =
                          getNotificationPresentation(notification.eventType);
                        return (
                          <li key={notification.id}>
                            <button
                              className={`notification-item${notification.isRead ? "" : " is-unread"}${priority === "urgent" ? " is-urgent" : ""}`}
                              type="button"
                              data-notification-id={notification.id}
                              aria-label={notificationLabel(notification)}
                              tabIndex={notification.id === activeId ? 0 : -1}
                              onFocus={() => setActiveRowId(notification.id)}
                              onKeyDown={(event) => handleRowKeyDown(event, index)}
                              onClick={() => openNotification(notification)}
                            >
                              <span
                                className={`notification-item__icon notification-item__icon--${category}`}
                                title={categoryLabels[category]}
                                aria-hidden="true"
                              >
                                <Icon />
                              </span>
                              <span className="notification-item__content">
                                <strong>{notification.title}</strong>
                                <span>{presentNotificationMessage(notification)}</span>
                                <small>
                                  {notification.referenceCode ?? "Case activity"} ·{" "}
                                  <time
                                    dateTime={notification.createdAt ?? undefined}
                                    title={absoluteTime(notification.createdAt)}
                                  >
                                    {formatRelativeTime(notification.createdAt, now)}
                                  </time>
                                </small>
                              </span>
                              {!notification.isRead ? (
                                <span className="notification-item__dot" aria-hidden="true" />
                              ) : null}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
