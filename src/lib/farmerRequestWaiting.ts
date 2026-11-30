/** A farmer request still open after this many days is marked Overdue (list toolkit X3). */
export const FARMER_REQUEST_OVERDUE_DAYS = 7;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export interface RequestWaiting {
  /** "Under 1 hr", "4 hrs", "3 days". */
  label: string;
  /** True once the wait is longer than FARMER_REQUEST_OVERDUE_DAYS. */
  overdue: boolean;
}

/**
 * How long an open request has waited since `createdAt`. Exactly seven days is
 * still on time; overdue starts the moment the wait passes it. Returns null for
 * a missing or unreadable timestamp.
 */
export function requestWaiting(createdAt: string | null, now: Date = new Date()): RequestWaiting | null {
  if (!createdAt) return null;
  const created = new Date(createdAt).getTime();
  if (Number.isNaN(created)) return null;
  const elapsed = Math.max(0, now.getTime() - created);
  const overdue = elapsed > FARMER_REQUEST_OVERDUE_DAYS * DAY_MS;
  if (elapsed < HOUR_MS) return { label: "Under 1 hr", overdue };
  if (elapsed < DAY_MS) {
    const hours = Math.floor(elapsed / HOUR_MS);
    return { label: hours === 1 ? "1 hr" : `${hours} hrs`, overdue };
  }
  const days = Math.floor(elapsed / DAY_MS);
  return { label: days === 1 ? "1 day" : `${days} days`, overdue };
}
