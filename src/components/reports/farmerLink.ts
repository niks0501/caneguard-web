import { REVIEW_LOCKED_MESSAGE, isReviewLockedError } from "./reviewLock";
import { ApiError } from "../../api/ApiError";
import type { FarmerCandidate, LinkedFarmer } from "../../domain/report.types";

export const UNLINK_REASON_MAX = 200;
export const FARMER_SEARCH_MIN = 3;
/** How long the Undo toast stays after an unlink. */
export const UNDO_WINDOW_MS = 10_000;

export function farmerLinkErrorMessage(error: unknown, fallback: string): string {
  if (isReviewLockedError(error)) return REVIEW_LOCKED_MESSAGE;
  return error instanceof ApiError && error.message ? error.message : fallback;
}

export function farmerAreaLine(farmer: Pick<LinkedFarmer | FarmerCandidate, "barangay" | "maskedEmail">): string {
  return [farmer.barangay ?? "No home barangay set", farmer.maskedEmail].filter(Boolean).join(" · ");
}

/** The message shown on the confirm step when the farmer's home barangay is not the case's. */
export function barangayMismatchMessage(farmer: Pick<FarmerCandidate, "name" | "barangay">, caseBarangay: string): string {
  return farmer.barangay
    ? `${farmer.name}'s home barangay is ${farmer.barangay}, not ${caseBarangay}. This is fine if they farm here. Check it is the right person.`
    : `${farmer.name} has not set a home barangay. Check it is the right person.`;
}
