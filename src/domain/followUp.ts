import { manilaDateAt } from "./reportingTime";

export const followUpDatePresets = [
  { days: 7, label: "+7 days" },
  { days: 14, label: "+14 days" },
  { days: 30, label: "+30 days" },
] as const;

/** Calendar date `days` after today in Asia/Manila, as YYYY-MM-DD. */
export function manilaDatePlusDays(days: number, now: Date = new Date()): string {
  const date = new Date(`${manilaDateAt(now)}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The visit date must not be before today in Asia/Manila; empty is allowed. */
export function followUpDateError(value: string, now: Date = new Date()): string | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "Enter the check-back date as a valid date.";
  return value < manilaDateAt(now) ? "The check-back date cannot be in the past." : null;
}

export const followUpReminderBounds = { minHours: 1, maxHours: 168, defaultHours: 24 } as const;

export type FollowUpReminderUnit = "hours" | "days";

/** Canonical hours for an entered amount, or null when it is not a whole number. */
export function reminderLeadHours(value: number, unit: FollowUpReminderUnit): number | null {
  if (!Number.isInteger(value)) return null;
  return unit === "days" ? value * 24 : value;
}

export function reminderLeadError(value: number, unit: FollowUpReminderUnit): string | null {
  const hours = reminderLeadHours(value, unit);
  if (hours === null || Number.isNaN(value)) return "Enter a whole number.";
  if (hours < followUpReminderBounds.minHours || hours > followUpReminderBounds.maxHours) {
    return unit === "days" ? "Enter 1 to 7 days." : "Enter 1 to 168 hours.";
  }
  return null;
}

/** Plain wording for a lead time, e.g. "1 day", "36 hours", "2 days". */
export function describeLeadHours(hours: number): string {
  if (hours % 24 === 0) {
    const days = hours / 24;
    return `${days} ${days === 1 ? "day" : "days"}`;
  }
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}

/** 12-hour Asia/Manila wording for when the reminder fires: 8:00 AM on the target date, minus the lead. */
export function reminderSendTime(targetDate: string, leadHours: number): string {
  const send = new Date(new Date(`${targetDate}T08:00:00+08:00`).getTime() - leadHours * 3_600_000);
  const date = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" }).format(send);
  const time = new Intl.DateTimeFormat("en-PH", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Manila" }).format(send)
    .replace(/\s?([ap])\.?m\.?/i, (_, m: string) => ` ${m.toUpperCase()}M`);
  return `${date} at ${time}`;
}
