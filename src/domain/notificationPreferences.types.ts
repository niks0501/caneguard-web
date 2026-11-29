import type { NotificationCategory } from "./notificationPresentation";

export interface NotificationPreferences {
  /** In-app delivery is always on; the server reports it as true. */
  categories: Record<NotificationCategory, { inApp: true; push: boolean }>;
  quietHours: { enabled: boolean; start: string; end: string; timezone: string };
}

/** Partial change: only what is sent is changed. */
export interface NotificationPreferencesPatch {
  categories?: Partial<Record<NotificationCategory, { push: boolean }>>;
  quietHours?: Partial<{ enabled: boolean; start: string; end: string }>;
}

export function applyPreferencesPatch(
  current: NotificationPreferences,
  patch: NotificationPreferencesPatch,
): NotificationPreferences {
  const categories = { ...current.categories };
  for (const [key, value] of Object.entries(patch.categories ?? {}) as [
    NotificationCategory,
    { push: boolean },
  ][]) {
    categories[key] = { ...categories[key], push: value.push };
  }
  return { categories, quietHours: { ...current.quietHours, ...patch.quietHours } };
}

/** "21:00" → "9:00 PM". Times shown in text are always 12-hour with a meridiem. */
export function to12Hour(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return value;
  return `${hours % 12 === 0 ? 12 : hours % 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}
