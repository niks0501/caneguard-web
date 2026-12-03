import { z } from "zod";

/**
 * Per-viewer memory of when this reviewer last looked at To do. Cases
 * submitted after that moment carry a "new" dot. Browser storage only: there
 * is no server record, so a different browser starts with no dots.
 */

export const TODO_LAST_LOOK_STORAGE_KEY = "caneguard.todo.lastLook";
export const TODO_LAST_LOOK_VERSION = 1;

const storedSchema = z.object({
  version: z.literal(TODO_LAST_LOOK_VERSION),
  viewers: z.record(z.string(), z.number().finite().nonnegative()),
});

type Viewers = Record<string, number>;

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readViewers(storage: Storage | null): Viewers {
  if (!storage) return {};
  try {
    const raw = storage.getItem(TODO_LAST_LOOK_STORAGE_KEY);
    if (!raw) return {};
    const parsed = storedSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data.viewers : {};
  } catch {
    // Corrupt or unreadable memory means "no previous look", never a failure.
    return {};
  }
}

/** Epoch ms of this viewer's previous look, or null on a first visit. */
export function readTodoLastLook(
  viewerId: string,
  storage: Storage | null = browserStorage(),
): number | null {
  return readViewers(storage)[viewerId] ?? null;
}

export function saveTodoLastLook(
  viewerId: string,
  at: number = Date.now(),
  storage: Storage | null = browserStorage(),
) {
  if (!storage) return;
  try {
    storage.setItem(
      TODO_LAST_LOOK_STORAGE_KEY,
      JSON.stringify({
        version: TODO_LAST_LOOK_VERSION,
        viewers: { ...readViewers(storage), [viewerId]: at },
      }),
    );
  } catch {
    // A full or blocked store leaves To do usable without the dots.
  }
}

/**
 * When a case last gained something to act on: the later of the farmer's
 * submission and the inspector's visit. A visit on an old report is new work.
 */
export function latestActivityAt(report: { submittedAt: string; latestValidation?: { visitedAt?: string | null } | null }) {
  const submitted = Date.parse(report.submittedAt);
  const visited = Date.parse(report.latestValidation?.visitedAt ?? "");
  if (!Number.isFinite(visited)) return report.submittedAt;
  if (!Number.isFinite(submitted)) return report.latestValidation!.visitedAt!;
  return visited > submitted ? report.latestValidation!.visitedAt! : report.submittedAt;
}

/**
 * Completed visits first, newest visit on top; everything else keeps the
 * server's oldest-first order so long-waiting reports are not buried.
 */
export function visitsFirstNewest<T extends { latestValidation?: { visitedAt?: string | null } | null }>(reports: T[]): T[] {
  const time = (report: T) => Date.parse(report.latestValidation?.visitedAt ?? "");
  const visited = reports.filter((report) => Number.isFinite(time(report))).sort((a, b) => time(b) - time(a));
  return [...visited, ...reports.filter((report) => !Number.isFinite(time(report)))];
}

/** A first visit has nothing to compare against, so no case is marked new. */
export function isNewSinceLastLook(submittedAt: string, lastLook: number | null) {
  if (lastLook === null) return false;
  const submitted = Date.parse(submittedAt);
  return Number.isFinite(submitted) && submitted > lastLook;
}

/** Whole days since submission. */
export function waitingLabel(submittedAt: string, now: Date = new Date()) {
  const submitted = Date.parse(submittedAt);
  if (!Number.isFinite(submitted)) return null;
  const days = Math.max(0, Math.floor((now.getTime() - submitted) / 86_400_000));
  if (days === 0) return "Waiting today";
  return days === 1 ? "Waiting 1 day" : "Waiting " + days + " days";
}
