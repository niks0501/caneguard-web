import type { AppNotification } from "../../../domain/notification.types";
import type {
  NotificationCategory,
  NotificationPriority,
} from "../../../domain/notificationPresentation";
import type { NotificationDto } from "../schemas/notification.schema";

const categories: readonly string[] = ["action_needed", "advisory", "update", "reminder"];
const priorities: readonly string[] = ["urgent", "high", "normal", "low"];

export function mapNotification(dto: NotificationDto): AppNotification {
  return {
    id: dto.id,
    eventType: dto.event_type,
    title: dto.title,
    message: dto.message,
    caseUuid: dto.case.uuid,
    referenceCode: dto.case.reference_code,
    isRead: dto.is_read,
    readAt: dto.read_at,
    createdAt: dto.created_at,
    // An unrecognised value falls back to the client map rather than failing.
    category:
      dto.category && categories.includes(dto.category)
        ? (dto.category as NotificationCategory)
        : undefined,
    priority:
      dto.priority && priorities.includes(dto.priority)
        ? (dto.priority as NotificationPriority)
        : undefined,
    actions: dto.actions ?? [],
    groupKey: dto.group_key ?? null,
    archivedAt: dto.archived_at ?? null,
  };
}
