import { describe, expect, it } from "vitest";
import {
  deriveAwaitingDecision,
  deriveWorkflowStatus,
  deriveWorkflowTrackReached,
  type WorkflowStatusInput,
} from "./workflowStatus";

const completedFieldCheck: WorkflowStatusInput = {
  lifecycle: {
    caseState: "open",
    verificationOutcome: "not_determined",
    fieldValidationState: "completed",
    referralState: "not_referred",
  },
};

describe("deriveWorkflowTrackReached", () => {
  it.each([
    ["needs_review", completedFieldCheck],
    ["under_review", { ...completedFieldCheck, firstReviewedAt: "2026-11-11" }],
    ["follow_up", { ...completedFieldCheck, scheduledRevisit: true }],
  ] as const)("retains the completed field-check milestone for %s", (status, input) => {
    expect(deriveWorkflowStatus(input)).toBe(status);
    expect(deriveWorkflowTrackReached(input, status)).toBe(2);
  });

  it("maps historical referralState records to under_review or needs_review", () => {
    const referredUnreviewed: WorkflowStatusInput = {
      lifecycle: { ...completedFieldCheck.lifecycle!, referralState: "referred" },
    };
    const expertResponseReviewed: WorkflowStatusInput = {
      ...referredUnreviewed,
      firstReviewedAt: "2026-11-11",
      lifecycle: { ...completedFieldCheck.lifecycle!, referralState: "expert_response_received" },
    };

    expect(deriveWorkflowStatus(referredUnreviewed)).toBe("needs_review");
    expect(deriveWorkflowStatus(expertResponseReviewed)).toBe("under_review");
  });

  it("preserves the field-check milestone from legacy latest-validation evidence", () => {
    const legacyVisit: WorkflowStatusInput = {
      latestValidation: {
        visitedAt: "2026-11-11T00:00:00.000Z",
        fieldObservation: "Wilting leaves",
        finding: "Needs follow-up",
        actionTaken: "Recorded observations",
      },
    };

    expect(deriveWorkflowStatus(legacyVisit)).toBe("needs_review");
    expect(deriveWorkflowTrackReached(legacyVisit)).toBe(2);
  });

  it.each([
    [{}, 0],
    [{ firstReviewedAt: "2026-11-11" }, 1],
    [{ lifecycle: { ...completedFieldCheck.lifecycle!, fieldValidationState: "assigned" } }, 2],
    [{ lifecycle: { ...completedFieldCheck.lifecycle!, caseState: "closed" } }, 3],
  ] as const)("uses the status milestone when no later completion evidence exists", (input, reached) => {
    expect(deriveWorkflowTrackReached(input)).toBe(reached);
  });
});

describe("deriveAwaitingDecision with follow-up rounds", () => {
  const open = (state: "assigned" | "completed") => ({
    lifecycle: { ...completedFieldCheck.lifecycle!, fieldValidationState: state },
    firstReviewedAt: "2026-11-11",
  });

  it("is not the reviewer's turn while a round is out with an inspector", () => {
    // A scheduled follow-up also holds an assigned visit; it outranks the generic visit state (BUG-03).
    const input = { ...open("assigned"), scheduledRevisit: true };
    expect(deriveWorkflowStatus(input)).toBe("follow_up");
    expect(deriveWorkflowStatus({ ...open("assigned"), scheduledRevisit: false })).toBe("field_validation");
    expect(deriveAwaitingDecision(input)).toBe(false);
  });

  it("is the reviewer's turn once the round returns and the revisit flag is cleared", () => {
    const input = { ...open("completed"), scheduledRevisit: false, followUpCycle: { followUpReceived: true } };
    expect(deriveWorkflowStatus(input)).toBe("under_review");
    expect(deriveAwaitingDecision(input)).toBe(true);
  });

  it("stays the reviewer's turn when a stale revisit flag survives a returned visit", () => {
    const input = { ...open("completed"), scheduledRevisit: true, followUp: { received: true } };
    expect(deriveWorkflowStatus(input)).toBe("under_review");
    expect(deriveAwaitingDecision(input)).toBe(true);
  });

  it("keeps Follow-Up planned when a revisit is flagged and nothing has returned", () => {
    const input = { ...open("completed"), scheduledRevisit: true };
    expect(deriveWorkflowStatus(input)).toBe("follow_up");
    expect(deriveAwaitingDecision(input)).toBe(false);
  });

  it("is never awaiting once the case is closed", () => {
    const input = { ...open("completed"), lifecycle: { ...completedFieldCheck.lifecycle!, caseState: "closed" as const }, followUpCycle: { followUpReceived: true } };
    expect(deriveAwaitingDecision(input)).toBe(false);
  });
});
