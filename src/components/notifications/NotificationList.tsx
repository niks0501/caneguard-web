import { ChevronDown, ChevronRight } from "lucide-react";
import { use, useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { AuthContext } from "../../auth/auth.context";
import type { AppNotification } from "../../domain/notification.types";
import { resolvePrimaryAction } from "../../domain/notificationActions";
import { groupByCase } from "../../domain/notificationGrouping";
import type { NotificationCaseGroup } from "../../domain/notificationGrouping";
import {
  categoryLabels,
  formatRelativeTime,
  getNotificationPresentation,
  groupByDay,
} from "../../domain/notificationPresentation";
import { getNotificationReason } from "../../domain/notificationReason";
import type { NotificationCategory } from "../../domain/notificationPresentation";
import { formatCalendarDaysInText, formatDateTime } from "../../lib/formatters";
import { NotificationMenu } from "./NotificationMenu";
import type { NotificationRowActions } from "./useNotificationRowActions";

/**
 * Only these event types carry a raw target visit date. Every other message is
 * shown verbatim because some embed user-supplied text (for example an advisory
 * title) that must not be reinterpreted as a date.
 */
const visitDateEventTypes = [
  "field_validation_assigned",
  "field_validation_assignment_changed",
  "follow_up_due",
  "follow_up_reminder",
];

function presentNotificationMessage(notification: AppNotification) {
  return visitDateEventTypes.includes(notification.eventType)
    ? formatCalendarDaysInText(notification.message)
    : notification.message;
}

function notificationLabel(notification: AppNotification, unread: boolean) {
  const base = `${notification.title}: ${presentNotificationMessage(notification)}`;
  return unread ? `Unread. ${base}` : base;
}

function absoluteTime(timestamp: string | null) {
  if (!timestamp) return undefined;
  return Number.isNaN(new Date(timestamp).getTime()) ? undefined : formatDateTime(timestamp);
}

/** Optional row selection for bulk actions; the bell never passes it. */
export interface NotificationSelection {
  selectedIds: ReadonlySet<string>;
  /** Most rows that can be selected at once (the API accepts 50). */
  limit: number;
  onToggle: (id: string) => void;
  /** Replaces the selection with these ids. */
  onSelectMany: (ids: string[]) => void;
}

export const SELECT_ALL_ID = "notification-select-all";

interface RowProps {
  selection?: NotificationSelection;
  notification: AppNotification;
  now: Date;
  active: boolean;
  /** Dot and emphasis; for a collapsed case group this is the OR of the group. */
  unread: boolean;
  nested?: boolean;
  moreCount?: number;
  /** Every row a collapsed case group stands for, head first. */
  groupItems?: AppNotification[];
  expanded?: boolean;
  onToggleGroup?: () => void;
  actions: NotificationRowActions;
  onArchive: (notification: AppNotification) => void;
  onFocusRow: (id: string) => void;
  onRowKeyDown: (event: ReactKeyboardEvent, id: string) => void;
  /** Opens the notification settings dialog focused on a category. */
  onOpenSettings?: (category: NotificationCategory) => void;
  viewerRole?: string | null;
}

export function NotificationRow({
  selection,
  notification,
  now,
  active,
  unread,
  nested = false,
  moreCount = 0,
  groupItems,
  expanded = false,
  onToggleGroup,
  actions,
  onArchive,
  onFocusRow,
  onRowKeyDown,
  onOpenSettings,
  viewerRole,
}: RowProps) {
  const [showReason, setShowReason] = useState(false);
  const reasonId = useId();
  const { category, priority, icon: Icon } = getNotificationPresentation(
    notification.eventType,
    { category: notification.category, priority: notification.priority },
  );
  const primary = resolvePrimaryAction(notification);
  const archived = Boolean(notification.archivedAt);
  const tabIndex = active ? 0 : -1;
  const target = `${notification.title}${notification.referenceCode ? `, ${notification.referenceCode}` : ""}`;

  const selected = selection?.selectedIds.has(notification.id) ?? false;
  const selectionFull = (selection?.selectedIds.size ?? 0) >= (selection?.limit ?? 0);

  return (
    <div
      className={`notification-row${selection ? " notification-row--selectable" : ""}${nested ? " notification-row--nested" : ""}${unread ? " is-unread" : ""}${priority === "urgent" ? " is-urgent" : ""}`}
    >
      {selection ? (
        <input
          type="checkbox"
          className="notification-row__select"
          aria-label={`Select ${target}`}
          checked={selected}
          disabled={!selected && selectionFull}
          onChange={() => selection.onToggle(notification.id)}
        />
      ) : null}
      <button
        className="notification-item"
        type="button"
        data-notification-id={notification.id}
        aria-label={notificationLabel(notification, unread)}
        tabIndex={tabIndex}
        onFocus={() => onFocusRow(notification.id)}
        onKeyDown={(event) => onRowKeyDown(event, notification.id)}
        onClick={() => actions.open(notification)}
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
        {unread ? <span className="notification-item__dot" aria-hidden="true" /> : null}
      </button>
      <NotificationMenu
        label={`More actions for ${target}`}
        tabIndex={tabIndex}
        items={[
          {
            key: "read",
            // Polarity follows what the row shows (`unread`), so a collapsed
            // group with any unread member offers "Mark as read" and acts on
            // every member of the group.
            label: unread ? "Mark as read" : "Mark as unread",
            onSelect: () =>
              groupItems && groupItems.length > 1
                ? actions.setRead(groupItems, !unread)
                : actions.toggleRead(notification),
          },
          {
            key: "archive",
            label: archived ? "Unarchive" : "Archive",
            onSelect: () => onArchive(notification),
          },
          {
            key: "why",
            label: "Why am I seeing this?",
            onSelect: () => setShowReason((current) => !current),
          },
          ...(onOpenSettings
            ? [
                {
                  key: "settings",
                  label: `Settings for ${categoryLabels[category]}`,
                  onSelect: () => onOpenSettings(category),
                },
              ]
            : []),
        ]}
      />
      {showReason ? (
        <div className="notification-row__reason" id={reasonId} role="note">
          <p>{getNotificationReason(notification, viewerRole)}</p>
          {onOpenSettings ? (
            <button type="button" className="pref-link" onClick={() => onOpenSettings(category)}>
              Notification settings
            </button>
          ) : null}
        </div>
      ) : null}
      {primary || moreCount > 0 ? (
        <div className="notification-row__footer">
          {primary ? (
            <button
              className="notification-row__action"
              type="button"
              tabIndex={tabIndex}
              aria-label={`${primary.label}: ${target}`}
              onClick={() => actions.runAction(notification, primary)}
            >
              {primary.label}
            </button>
          ) : null}
          {moreCount > 0 ? (
            <button
              className="notification-row__more"
              type="button"
              tabIndex={tabIndex}
              aria-expanded={expanded}
              onClick={onToggleGroup}
            >
              {expanded ? (
                <ChevronDown aria-hidden="true" />
              ) : (
                <ChevronRight aria-hidden="true" />
              )}
              {expanded ? "Show less" : `+${moreCount} more`}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The inbox list: day headers, items collapsed per case, a roving tabindex and
 * focus handed to the next row when one is archived. Shared by the bell and the
 * /notifications page.
 */
export function NotificationList({
  items,
  now,
  actions,
  emptyFocusLabel = "Notifications",
  onOpenSettings,
  selection,
}: {
  items: AppNotification[];
  now: Date;
  actions: NotificationRowActions;
  emptyFocusLabel?: string;
  onOpenSettings?: (category: NotificationCategory) => void;
  selection?: NotificationSelection;
}) {
  const viewerRole = use(AuthContext)?.user?.role ?? null;
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const pendingFocus = useRef<{ id: string | null } | null>(null);

  const caseGroups = useMemo(() => groupByCase(items), [items]);
  const dayGroups = useMemo(() => groupByDay(caseGroups, now), [caseGroups, now]);

  // Rows in render order: a head, then its older items when expanded.
  const rowIds = useMemo(
    () =>
      dayGroups.flatMap((day) =>
        day.items.flatMap((group) => [
          group.head.id,
          ...(expanded.has(group.key) ? group.rest.map((item) => item.id) : []),
        ]),
      ),
    [dayGroups, expanded],
  );
  const activeId = rowIds.includes(activeRowId ?? "") ? activeRowId : (rowIds[0] ?? null);

  const focusRow = (id: string) => {
    setActiveRowId(id);
    containerRef.current
      ?.querySelector<HTMLElement>(`[data-notification-id="${CSS.escape(id)}"]`)
      ?.focus();
  };

  // After an archive removes a row, focus moves to the row that took its place.
  useEffect(() => {
    const pending = pendingFocus.current;
    if (!pending) return;
    if (pending.id === null) {
      pendingFocus.current = null;
      containerRef.current?.focus();
      return;
    }
    const element = containerRef.current?.querySelector<HTMLElement>(
      `[data-notification-id="${CSS.escape(pending.id)}"]`,
    );
    if (element) {
      pendingFocus.current = null;
      setActiveRowId(pending.id);
      element.focus();
    }
  }, [items, rowIds]);

  const archive = (notification: AppNotification) => {
    const index = rowIds.indexOf(notification.id);
    // Unarchiving also removes the row from the archived view.
    const next = rowIds[index + 1] ?? rowIds[index - 1] ?? null;
    pendingFocus.current = { id: next };
    actions.toggleArchive(notification);
  };

  const onRowKeyDown = (event: ReactKeyboardEvent, id: string) => {
    const index = rowIds.indexOf(id);
    let next: number;
    if (event.key === "ArrowDown") next = Math.min(rowIds.length - 1, index + 1);
    else if (event.key === "ArrowUp") next = Math.max(0, index - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = rowIds.length - 1;
    else return;
    event.preventDefault();
    focusRow(rowIds[next]);
  };

  const toggleGroup = (group: NotificationCaseGroup) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(group.key)) next.delete(group.key);
      else next.add(group.key);
      return next;
    });

  const selectable = selection ? rowIds.slice(0, selection.limit) : [];
  const allSelected =
    selectable.length > 0 && selectable.every((id) => selection?.selectedIds.has(id));
  const someSelected = selectable.some((id) => selection?.selectedIds.has(id));
  const selectAllRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = someSelected && !allSelected;
  }, [someSelected, allSelected]);

  const rowProps = {
    selection,
    now,
    actions,
    onArchive: archive,
    onFocusRow: setActiveRowId,
    onRowKeyDown,
    onOpenSettings,
    viewerRole,
  };

  return (
    <div
      className="notification-list"
      ref={containerRef}
      tabIndex={-1}
      aria-label={emptyFocusLabel}
    >
      {selection ? (
        <label className="notification-list__select-all">
          <input
            ref={selectAllRef}
            id={SELECT_ALL_ID}
            type="checkbox"
            checked={allSelected}
            onChange={() => selection.onSelectMany(allSelected ? [] : selectable)}
          />
          <span>
            {rowIds.length > selection.limit
              ? `Select the first ${selection.limit} shown`
              : `Select all ${rowIds.length} shown`}
          </span>
        </label>
      ) : null}
      {dayGroups.map((day) => (
        <section key={day.label} aria-label={day.label}>
          <h3 className="notification-group">{day.label}</h3>
          <ul>
            {day.items.map((group) => {
              const isOpen = expanded.has(group.key);
              return (
                <li key={group.key}>
                  <NotificationRow
                    {...rowProps}
                    notification={group.head}
                    active={group.head.id === activeId}
                    unread={isOpen ? !group.head.isRead : group.unread}
                    moreCount={group.rest.length}
                    groupItems={isOpen ? undefined : [group.head, ...group.rest]}
                    expanded={isOpen}
                    onToggleGroup={() => toggleGroup(group)}
                  />
                  {isOpen
                    ? group.rest.map((item) => (
                        <NotificationRow
                          {...rowProps}
                          key={item.id}
                          notification={item}
                          nested
                          active={item.id === activeId}
                          unread={!item.isRead}
                        />
                      ))
                    : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
