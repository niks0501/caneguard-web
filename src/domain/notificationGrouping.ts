import type { AppNotification } from "./notification.types";

export interface NotificationCaseGroup {
  key: string;
  /** The newest item, shown as the row. */
  head: AppNotification;
  /** Older items for the same case, newest first. */
  rest: AppNotification[];
  /** True when any item of the group is unread. */
  unread: boolean;
  createdAt: string | null;
}

/** Items without a case (`event:` keys) are never collapsed together. */
function caseKey(item: AppNotification) {
  const key = item.groupKey ?? (item.caseUuid ? `case:${item.caseUuid}` : null);
  return key?.startsWith("case:") ? key : null;
}

/**
 * Collapses items that share a case into one group, keeping feed order: a group
 * sits where its newest item is. Expects items newest first.
 */
export function groupByCase(items: AppNotification[]): NotificationCaseGroup[] {
  const groups: NotificationCaseGroup[] = [];
  const byKey = new Map<string, NotificationCaseGroup>();

  for (const item of items) {
    const key = caseKey(item);
    const existing = key ? byKey.get(key) : undefined;
    if (existing) {
      existing.rest.push(item);
      existing.unread = existing.unread || !item.isRead;
      continue;
    }
    const group: NotificationCaseGroup = {
      key: key ?? `item:${item.id}`,
      head: item,
      rest: [],
      unread: !item.isRead,
      createdAt: item.createdAt,
    };
    groups.push(group);
    if (key) byKey.set(key, group);
  }

  return groups;
}
