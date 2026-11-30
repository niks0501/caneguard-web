import type {
  AppNotification,
  NotificationBulkAction,
  NotificationBulkResult,
  NotificationUpdate,
  NotificationsFeed,
  NotificationsQuery,
} from "../../domain/notification.types";
import type { NotificationCategory } from "../../domain/notificationPresentation";

export interface NotificationsRepository {
  listNotifications(limit?: number): Promise<NotificationsFeed>;
  listNotificationsPage(query: NotificationsQuery): Promise<NotificationsFeed>;
  markNotificationRead(notificationId: string): Promise<AppNotification>;
  updateNotification(
    notificationId: string,
    update: NotificationUpdate,
  ): Promise<AppNotification>;
  /** One call for up to 50 ids; every id gets its own result. */
  bulkUpdateNotifications(
    ids: string[],
    action: NotificationBulkAction,
  ): Promise<NotificationBulkResult[]>;
  markAllNotificationsRead(options?: {
    before?: string | null;
    category?: NotificationCategory;
  }): Promise<void>;
}
