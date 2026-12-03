import { ApiError } from "../../api/ApiError";

/** Copy for HTTP 423: another reviewer holds the case, so nothing was saved. */
export const REVIEW_LOCKED_MESSAGE =
  "Another reviewer is reviewing this case right now. Nothing was changed. Try again when they finish.";

export function isReviewLockedError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 423;
}
