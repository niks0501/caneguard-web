import { z } from "zod";

const actionSchema = z.object({
  id: z.string(),
  primary: z.boolean().optional().default(false),
  target: z.object({ type: z.string(), uuid: z.string().nullable() }),
});

export const notificationSchema = z.object({
  id: z.string(),
  event_type: z.string(),
  title: z.string(),
  message: z.string(),
  case: z.object({
    uuid: z.string().nullable(),
    reference_code: z.string().nullable(),
  }),
  assignment_uuid: z.string().nullable().optional(),
  is_read: z.boolean(),
  read_at: z.string().nullable(),
  created_at: z.string().nullable(),
  category: z.string().optional(),
  priority: z.string().optional(),
  actions: z.array(actionSchema).optional(),
  group_key: z.string().nullable().optional(),
  archived_at: z.string().nullable().optional(),
});

const unreadCountsSchema = z.object({
  total: z.number().int().nonnegative(),
  action_needed: z.number().int().nonnegative(),
  advisory: z.number().int().nonnegative(),
  update: z.number().int().nonnegative(),
  reminder: z.number().int().nonnegative(),
});

export const notificationsResponseSchema = z.object({
  data: z.array(notificationSchema),
  links: z.object({ next: z.string().nullable().optional() }).partial().optional(),
  meta: z.object({
    unread_count: z.number().int().nonnegative(),
    returned_count: z.number().int().nonnegative(),
    unread_counts: unreadCountsSchema.optional(),
    generated_at: z.string().optional(),
    next_cursor: z.string().nullable().optional(),
  }),
});

export const notificationResponseSchema = z.object({
  data: notificationSchema,
});

export const markAllNotificationsReadResponseSchema = z.object({
  data: z.array(z.unknown()),
  meta: z.object({
    marked_count: z.number().int().nonnegative(),
    unread_count: z.number().int().nonnegative(),
  }),
});

export const bulkNotificationsResponseSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      status: z.enum(["ok", "failed"]),
      reason: z.string().optional(),
      changed: z.boolean().optional(),
    }),
  ),
});

export type NotificationDto = z.infer<typeof notificationSchema>;
export type NotificationsResponseDto = z.infer<
  typeof notificationsResponseSchema
>;
