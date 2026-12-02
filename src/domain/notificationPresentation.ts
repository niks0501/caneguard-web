import {
  Bell,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Inbox,
  MapPin,
  MessageSquare,
  MessageSquareReply,
  Sprout,
  Undo2,
  UserMinus,
  type LucideIcon,
} from "lucide-react";
import { MANILA_TIME_ZONE } from "../lib/formatters";

export type NotificationCategory =
  | "action_needed"
  | "advisory"
  | "update"
  | "reminder";

export type NotificationPriority = "urgent" | "high" | "normal" | "low";

export interface NotificationPresentation {
  category: NotificationCategory;
  priority: NotificationPriority;
  icon: LucideIcon;
}

const presentations: Record<string, NotificationPresentation> = {
  follow_up_due: { category: "action_needed", priority: "urgent", icon: Clock },
  field_validation_assigned: { category: "action_needed", priority: "high", icon: MapPin },
  details_requested: { category: "action_needed", priority: "high", icon: MessageSquare },
  new_case_submitted: { category: "action_needed", priority: "high", icon: Inbox },
  field_validation_completed: { category: "action_needed", priority: "high", icon: CheckCircle2 },
  details_received: { category: "action_needed", priority: "normal", icon: MessageSquareReply },
  advisory_available: { category: "advisory", priority: "normal", icon: Sprout },
  office_review_completed: { category: "update", priority: "normal", icon: ClipboardCheck },
  field_validation_assignment_changed: { category: "update", priority: "normal", icon: CalendarClock },
  field_validation_assignment_reassigned: { category: "update", priority: "low", icon: UserMinus },
  details_request_withdrawn: { category: "update", priority: "low", icon: Undo2 },
  follow_up_reminder: { category: "reminder", priority: "normal", icon: CalendarClock },
  weekly_report_reminder: { category: "reminder", priority: "normal", icon: CalendarDays },
};

const fallbackPresentation: NotificationPresentation = {
  category: "update",
  priority: "normal",
  icon: Bell,
};

/**
 * Maps an event type to how it is presented. Server-sent category and priority
 * (planned for a later phase) win over the local table when supplied.
 */
export function getNotificationPresentation(
  eventType: string,
  overrides: { category?: NotificationCategory; priority?: NotificationPriority } = {},
): NotificationPresentation {
  const base = Object.hasOwn(presentations, eventType)
    ? presentations[eventType]
    : fallbackPresentation;

  return {
    category: overrides.category ?? base.category,
    priority: overrides.priority ?? base.priority,
    icon: base.icon,
  };
}

export const categoryLabels: Record<NotificationCategory, string> = {
  action_needed: "Action needed",
  advisory: "Advisory",
  update: "Update",
  reminder: "Reminder",
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const manilaDayFormat = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: MANILA_TIME_ZONE,
});

const shortDateFormat = new Intl.DateTimeFormat("en-PH", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: MANILA_TIME_ZONE,
});

/** Whole Asia/Manila calendar days from `date` to `now` (0 = same day). */
function manilaDayDiff(date: Date, now: Date) {
  const toDayNumber = (value: Date) => {
    const [year, month, day] = manilaDayFormat
      .format(value)
      .split("-")
      .map(Number);
    return Date.UTC(year, month - 1, day) / 86_400_000;
  };

  return toDayNumber(now) - toDayNumber(date);
}

/** "just now", "5m ago", "3h ago", "Yesterday", "2d ago", then a date. */
export function formatRelativeTime(timestamp: string | null, now: Date = new Date()) {
  if (!timestamp) return "Just now";

  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "Recently";

  const elapsed = now.getTime() - date.getTime();
  if (elapsed < MINUTE) return "Just now";
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m ago`;

  const dayDiff = manilaDayDiff(date, now);
  if (dayDiff <= 0) return `${Math.floor(elapsed / HOUR)}h ago`;
  if (dayDiff === 1) return "Yesterday";
  if (dayDiff < 7) return `${dayDiff}d ago`;

  return shortDateFormat.format(date);
}

/** "Updated just now", "Updated 2m ago", "Updated 3h ago", "Updated 2d ago". */
export function formatUpdatedAgo(updatedAt: number, now: Date = new Date()) {
  const elapsed = Math.max(0, now.getTime() - updatedAt);
  if (elapsed < MINUTE) return "Updated just now";
  if (elapsed < HOUR) return `Updated ${Math.floor(elapsed / MINUTE)}m ago`;
  if (elapsed < 24 * HOUR) return `Updated ${Math.floor(elapsed / HOUR)}h ago`;
  return `Updated ${Math.floor(elapsed / (24 * HOUR))}d ago`;
}

export type NotificationDayGroup =
  | "Today"
  | "Yesterday"
  | "Earlier this week"
  | "Older";

export const dayGroupOrder: NotificationDayGroup[] = [
  "Today",
  "Yesterday",
  "Earlier this week",
  "Older",
];

export function getDayGroup(
  timestamp: string | null,
  now: Date = new Date(),
): NotificationDayGroup {
  if (!timestamp) return "Today";

  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "Older";

  const dayDiff = manilaDayDiff(date, now);
  if (dayDiff <= 0) return "Today";
  if (dayDiff === 1) return "Yesterday";
  if (dayDiff < 7) return "Earlier this week";
  return "Older";
}

/** Groups items in feed order under day headers; empty groups are omitted. */
export function groupByDay<T extends { createdAt: string | null }>(
  items: T[],
  now: Date = new Date(),
): { label: NotificationDayGroup; items: T[] }[] {
  const buckets = new Map<NotificationDayGroup, T[]>();
  for (const item of items) {
    const label = getDayGroup(item.createdAt, now);
    buckets.set(label, [...(buckets.get(label) ?? []), item]);
  }

  return dayGroupOrder
    .filter((label) => buckets.has(label))
    .map((label) => ({ label, items: buckets.get(label) ?? [] }));
}
