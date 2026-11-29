import type {
  AppNotification,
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
  markAllNotificationsRead(options?: {
    before?: string | null;
    category?: NotificationCategory;
  }): Promise<void>;
}
