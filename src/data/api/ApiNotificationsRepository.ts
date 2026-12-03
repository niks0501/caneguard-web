import type { AxiosInstance } from "axios";
import { axiosClient } from "../../api/axiosClient";
import type {
  AppNotification,
  NotificationBulkAction,
  NotificationBulkResult,
  NotificationUpdate,
  NotificationsFeed,
  NotificationsQuery,
} from "../../domain/notification.types";
import type { NotificationCategory } from "../../domain/notificationPresentation";
import type { NotificationsRepository } from "../contracts/NotificationsRepository";
import {
  bulkNotificationsResponseSchema,
  markAllNotificationsReadResponseSchema,
  notificationResponseSchema,
  notificationsResponseSchema,
} from "./schemas/notification.schema";
import { mapNotification } from "./mappers/notification.mapper";

function cursorFromLink(link: string | null | undefined) {
  if (!link) return null;
  try {
    return new URL(link, "http://localhost").searchParams.get("cursor");
  } catch {
    return null;
  }
}

export class ApiNotificationsRepository implements NotificationsRepository {
  private readonly client: AxiosInstance;

  constructor(client: AxiosInstance = axiosClient) {
    this.client = client;
  }

  async listNotifications(limit = 20): Promise<NotificationsFeed> {
    return this.listNotificationsPage({ limit });
  }

  async listNotificationsPage(query: NotificationsQuery): Promise<NotificationsFeed> {
    const response = await this.client.get("/api/v1/notifications", {
      params: {
        limit: query.limit,
        per_page: query.perPage,
        cursor: query.cursor ?? undefined,
        category: query.category,
        unread: query.unread ? 1 : undefined,
        archived: query.archived ? 1 : undefined,
        case: query.caseQuery || undefined,
      },
    });
    const dto = notificationsResponseSchema.parse(response.data);

    return {
      notifications: dto.data.map(mapNotification),
      unreadCount: dto.meta.unread_count,
      unreadCounts: dto.meta.unread_counts,
      generatedAt: dto.meta.generated_at ?? null,
      nextCursor: cursorFromLink(dto.links?.next) ?? dto.meta.next_cursor ?? null,
    };
  }

  async markNotificationRead(
    notificationId: string,
  ): Promise<AppNotification> {
    const response = await this.client.patch(
      `/api/v1/notifications/${encodeURIComponent(notificationId)}/read`,
    );

    return mapNotification(
      notificationResponseSchema.parse(response.data).data,
    );
  }

  async updateNotification(
    notificationId: string,
    update: NotificationUpdate,
  ): Promise<AppNotification> {
    const response = await this.client.patch(
      `/api/v1/notifications/${encodeURIComponent(notificationId)}`,
      {
        ...(update.isRead === undefined ? {} : { is_read: update.isRead }),
        ...(update.archived === undefined ? {} : { archived: update.archived }),
      },
    );

    return mapNotification(
      notificationResponseSchema.parse(response.data).data,
    );
  }

  async bulkUpdateNotifications(
    ids: string[],
    action: NotificationBulkAction,
  ): Promise<NotificationBulkResult[]> {
    const response = await this.client.patch("/api/v1/notifications", { action, ids });
    return bulkNotificationsResponseSchema.parse(response.data).data.map((entry) => ({
      id: entry.id,
      ok: entry.status === "ok",
      ...(entry.changed !== undefined ? { changed: entry.changed } : {}),
      ...(entry.reason ? { reason: entry.reason } : {}),
    }));
  }

  async markAllNotificationsRead(
    options: { before?: string | null; category?: NotificationCategory } = {},
  ): Promise<void> {
    const response = await this.client.post("/api/v1/notifications/read-all", {
      ...(options.before ? { before: options.before } : {}),
      ...(options.category ? { category: options.category } : {}),
    });
    markAllNotificationsReadResponseSchema.parse(response.data);
  }
}
