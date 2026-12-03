import type {
  AppNotification,
  NotificationBulkAction,
  NotificationBulkResult,
  NotificationUpdate,
  NotificationsFeed,
  NotificationsQuery,
} from "../../domain/notification.types";
import { getNotificationPresentation } from "../../domain/notificationPresentation";
import type { NotificationCategory } from "../../domain/notificationPresentation";
import type { NotificationsRepository } from "../contracts/NotificationsRepository";

const cloneNotification = (notification: AppNotification): AppNotification => ({
  ...notification,
});

const categoryOf = (notification: AppNotification) =>
  notification.category ?? getNotificationPresentation(notification.eventType).category;

export class MockNotificationsRepository implements NotificationsRepository {
  private notifications: AppNotification[];

  constructor(initialNotifications: AppNotification[] = []) {
    this.notifications = initialNotifications.map(cloneNotification);
  }

  async listNotifications(limit = 20): Promise<NotificationsFeed> {
    return this.listNotificationsPage({ limit });
  }

  async listNotificationsPage(query: NotificationsQuery): Promise<NotificationsFeed> {
    const size = query.perPage ?? query.limit ?? 20;
    const offset = query.cursor ? Number(query.cursor) || 0 : 0;
    const matching = this.notifications.filter(
      (item) =>
        Boolean(item.archivedAt) === Boolean(query.archived) &&
        (!query.category || categoryOf(item) === query.category) &&
        (!query.unread || !item.isRead) &&
        (!query.caseQuery ||
          (item.referenceCode ?? "").toLowerCase().startsWith(query.caseQuery.toLowerCase())),
    );
    const active = this.notifications.filter((item) => !item.isRead && !item.archivedAt);
    const unreadCounts = {
      total: active.length,
      action_needed: active.filter((item) => categoryOf(item) === "action_needed").length,
      advisory: active.filter((item) => categoryOf(item) === "advisory").length,
      update: active.filter((item) => categoryOf(item) === "update").length,
      reminder: active.filter((item) => categoryOf(item) === "reminder").length,
    };

    return {
      notifications: matching.slice(offset, offset + size).map(cloneNotification),
      unreadCount: unreadCounts.total,
      unreadCounts,
      generatedAt: new Date().toISOString(),
      nextCursor: offset + size < matching.length ? String(offset + size) : null,
    };
  }

  async markNotificationRead(notificationId: string): Promise<AppNotification> {
    return this.updateNotification(notificationId, { isRead: true });
  }

  async updateNotification(
    notificationId: string,
    update: NotificationUpdate,
  ): Promise<AppNotification> {
    const notification = this.notifications.find(
      (item) => item.id === notificationId,
    );

    if (!notification) {
      throw new Error(`Notification ${notificationId} was not found.`);
    }

    const now = new Date().toISOString();
    if (update.isRead === true) {
      notification.isRead = true;
      notification.readAt = notification.readAt ?? now;
    } else if (update.isRead === false) {
      notification.isRead = false;
      notification.readAt = null;
    }
    if (update.archived === true) notification.archivedAt = notification.archivedAt ?? now;
    else if (update.archived === false) notification.archivedAt = null;

    return cloneNotification(notification);
  }

  async bulkUpdateNotifications(
    ids: string[],
    action: NotificationBulkAction,
  ): Promise<NotificationBulkResult[]> {
    const update: NotificationUpdate =
      action === "read" ? { isRead: true }
      : action === "unread" ? { isRead: false }
      : { archived: action === "archive" };
    const results: NotificationBulkResult[] = [];
    for (const id of ids) {
      if (!this.notifications.some((item) => item.id === id)) {
        results.push({ id, ok: false, reason: "not_found" });
        continue;
      }
      const before = this.notifications.find((item) => item.id === id);
      const wasRead = before?.isRead === true;
      const wasArchived = Boolean(before?.archivedAt);
      await this.updateNotification(id, update);
      const after = this.notifications.find((item) => item.id === id);
      results.push({
        id,
        ok: true,
        changed: (after?.isRead === true) !== wasRead || Boolean(after?.archivedAt) !== wasArchived,
      });
    }
    return results;
  }

  async markAllNotificationsRead(
    options: { before?: string | null; category?: NotificationCategory } = {},
  ): Promise<void> {
    const readAt = new Date().toISOString();
    this.notifications.forEach((notification) => {
      if (notification.archivedAt) return;
      if (options.category && categoryOf(notification) !== options.category) return;
      if (options.before && notification.createdAt && notification.createdAt > options.before) return;
      notification.isRead = true;
      notification.readAt = notification.readAt ?? readAt;
    });
  }
}
