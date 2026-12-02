import { toApiError } from "../../api/ApiError";
import type { DiseaseReport, FieldValidationAssignment, ValidationRoundStatus } from "../../domain/report.types";

export const roundStatusLabels: Record<ValidationRoundStatus, string> = {
  active: "Waiting for visit",
  completed: "Visit returned",
  withdrawn: "Withdrawn",
  closed_with_case: "Closed with the case",
};

/** Rounds oldest first; a case without the multi-round payload falls back to its single visit. */
export function roundsOf(report: DiseaseReport): FieldValidationAssignment[] {
  if (report.fieldValidationRounds) return report.fieldValidationRounds;
  return report.fieldValidationAssignment ? [report.fieldValidationAssignment] : [];
}

export function roundStatus(round: FieldValidationAssignment): ValidationRoundStatus {
  if (round.status) return round.status;
  return round.completion ? "completed" : "active";
}

export type BallInCourt =
  | { kind: "inspector"; round: FieldValidationAssignment }
  | { kind: "reviewer"; round: FieldValidationAssignment }
  | { kind: "closed" }
  | { kind: "none" };

/** Whose turn it is: the inspector while a round is active, the reviewer once a visit has returned. */
export function ballInCourt(report: DiseaseReport): BallInCourt {
  if (report.lifecycle?.caseState === "closed") return { kind: "closed" };
  const rounds = roundsOf(report);
  const active = rounds.find((round) => roundStatus(round) === "active");
  if (active) return { kind: "inspector", round: active };
  if (report.followUpCycle?.followUpReceived) {
    const returned = [...rounds].reverse().find((round) => roundStatus(round) === "completed");
    if (returned) return { kind: "reviewer", round: returned };
  }
  return { kind: "none" };
}

/** Plain, recoverable wording for every refusal the round sub-resource can give. */
export function roundErrorMessage(error: unknown): string {
  const api = toApiError(error);
  switch (api.code) {
    case "ROUND_COMPLETED": return "The inspector already submitted this visit, so it can no longer be changed. The case has been refreshed.";
    case "ROUND_CLOSED": return "This visit was already withdrawn or closed with the case. The case has been refreshed.";
    case "ROUND_IMMUTABLE": return "A completed visit is permanent evidence and cannot be changed.";
    case "REVIEW_CLAIMED": return "Another reviewer is reviewing this case right now. Nothing was changed. Try again when they finish.";
    case "VERSION_CONFLICT": return "The case changed since you opened it. It has been refreshed; check the latest details and try again.";
    default:
  }
  if (api.status === 423) return "Another reviewer is reviewing this case right now. Nothing was changed. Try again when they finish.";
  if (api.status === 409) return "The case changed since you opened it. It has been refreshed; check the latest details and try again.";
  if (api.status === 403) return "Your account cannot change this visit.";
  if (api.status === 422) return Object.values(api.errors ?? {}).flat().join(" ") || "The server rejected this change. Check the details and try again.";
  return "The change could not be saved. Check the connection and try again.";
}
