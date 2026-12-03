import type {
  NotificationCategory,
  NotificationPriority,
} from "./notificationPresentation";

export interface NotificationAction {
  id: string;
  primary: boolean;
  target: { type: string; uuid: string | null };
}

export interface AppNotification {
  id: string;
  eventType: string;
  title: string;
  message: string;
  caseUuid: string | null;
  referenceCode: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string | null;
  /** Server taxonomy; absent on older servers, where the client map applies. */
  category?: NotificationCategory;
  priority?: NotificationPriority;
  actions?: NotificationAction[];
  groupKey?: string | null;
  archivedAt?: string | null;
}

export interface NotificationUnreadCounts {
  total: number;
  action_needed: number;
  advisory: number;
  update: number;
  reminder: number;
}

/** `unread` and `unarchive` are the Undo inverses of `read` and `archive`. */
export type NotificationBulkAction = "read" | "unread" | "archive" | "unarchive";

export interface NotificationBulkResult {
  id: string;
  ok: boolean;
  /** The call really changed this row; absent on older servers. */
  changed?: boolean;
  reason?: string;
}

export interface NotificationsFeed {
  notifications: AppNotification[];
  /** Unread, non-archived items. */
  unreadCount: number;
  unreadCounts?: NotificationUnreadCounts;
  /** Server time of this feed; the `before` watermark for "mark all read". */
  generatedAt?: string | null;
  nextCursor?: string | null;
}

export interface NotificationsQuery {
  limit?: number;
  perPage?: number;
  cursor?: string | null;
  category?: NotificationCategory;
  unread?: boolean;
  archived?: boolean;
  caseQuery?: string;
}

export interface NotificationUpdate {
  isRead?: boolean;
  archived?: boolean;
}
