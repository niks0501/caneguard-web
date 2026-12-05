import { z } from "zod";

export const CASE_REVIEW_TOUR_STORAGE_KEY = "caneguard.caseReview.tour";

const storedTourSchema = z.object({
  version: z.literal(1),
  viewers: z.record(z.string(), z.literal(true)),
});

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readViewers(storage: Storage | null): Record<string, true> {
  try {
    const raw = storage?.getItem(CASE_REVIEW_TOUR_STORAGE_KEY);
    if (!raw) return {};
    const parsed = storedTourSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data.viewers : {};
  } catch {
    return {};
  }
}

export function hasSeenCaseReviewTour(viewerId: string, storage: Storage | null = browserStorage()): boolean {
  return readViewers(storage)[viewerId] === true;
}

export function markCaseReviewTourSeen(viewerId: string, storage: Storage | null = browserStorage()): void {
  try {
    storage?.setItem(CASE_REVIEW_TOUR_STORAGE_KEY, JSON.stringify({
      version: 1,
      viewers: { ...readViewers(storage), [viewerId]: true },
    }));
  } catch {
    // Blocked storage must not prevent a reviewer from using the case.
  }
}
