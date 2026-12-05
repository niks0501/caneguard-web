import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/ApiError";
import type { DiseaseReport, FieldValidationAssignment } from "../../domain/report.types";
import { FollowUpRoundsHistory } from "./FollowUpRoundsHistory";
import { roundErrorMessage } from "./followUpRounds";

const update = vi.fn();
const withdraw = vi.fn();
vi.mock("../../hooks/useReports", () => ({
  useUpdateValidationRound: () => ({ mutate: update, isPending: false, error: null }),
  useWithdrawValidationRound: () => ({ mutate: withdraw, isPending: false, error: null }),
}));
vi.mock("../../hooks/useFieldReporters", () => ({
  useFieldReporters: () => ({ data: [{ uuid: "u1", name: "L. Bautista" }, { uuid: "u2", name: "C. Mendoza" }] }),
}));

const person = (uuid: string, name: string) => ({ uuid, name });
function round(n: number, extra: Partial<FieldValidationAssignment> = {}): FieldValidationAssignment {
  return {
    uuid: `round-${n}`, assignee: person("u1", "L. Bautista"), assignedBy: person("r1", "M. Santos"),
    activatedAt: "2026-11-12T01:00:00Z", updatedAt: "2026-11-12T01:00:00Z", roundNumber: n,
    purpose: "advisory_follow_up", status: "completed", targetVisitDate: "2026-11-26",
    advisory: { actionTaken: "advisory_provided", title: `Advice ${n}`, content: `Content ${n}`, reviewerNotes: "Check borders", sentAt: "2026-11-12T01:00:00Z" },
    completion: {
      fieldObservation: "Rows cleared", fieldFinding: "Whips returned", actionTaken: "Revisited", followUpOutcome: "unchanged",
      visitedAt: "2026-11-27T01:00:00Z", freshPhoto: { available: true, url: "/latest", roundUrl: `/round-${n}.jpg` },
    },
    ...extra,
  };
}
function report(rounds: FieldValidationAssignment[], extra: Partial<DiseaseReport> = {}): DiseaseReport {
  return {
    uuid: "case-1", referenceCode: "CG-0418", reviewVersion: 7, fieldValidationRounds: rounds,
    submittedByName: "A. Farmer", capturedAt: "2026-11-10T01:00:00Z", imageStatus: "unavailable", predictedDisease: "rust",
    lifecycle: { caseState: "open", verificationOutcome: "not_determined", fieldValidationState: "completed", referralState: "not_referred" },
    followUpCycle: { currentRound: rounds.length, activeRoundUuid: null, canScheduleFollowUp: true, followUpReceived: false, followUpOutcome: null, followUpReceivedAt: null, reminderLeadHours: 24 },
    ...extra,
  } as DiseaseReport;
}

beforeEach(() => { update.mockReset(); withdraw.mockReset(); });

describe("FollowUpRoundsHistory", () => {
  it("renders nothing for a case without the multi-round payload", () => {
    const { container } = render(<FollowUpRoundsHistory report={{ ...report([round(1)]), fieldValidationRounds: undefined }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows advice, assignment and returned outcome, with older rounds selectable", async () => {
    const user = userEvent.setup({ delay: null });
    const r = report([round(1), round(2, { completion: { ...round(2).completion!, followUpOutcome: "worsened" } })], {
      followUpCycle: { currentRound: 2, activeRoundUuid: null, canScheduleFollowUp: true, followUpReceived: true, followUpOutcome: "worsened", followUpReceivedAt: "x", reminderLeadHours: 24 },
    });
    render(<FollowUpRoundsHistory report={r} />);

    expect(screen.getByTestId("follow-up-received-chip")).toHaveTextContent("Follow-up received");
    expect(screen.getByTestId("ball-in-court")).toHaveTextContent("Round 2 · Returned: Worsened — your decision");
    const latest = screen.getByRole("heading", { name: /Round 2 · Visit returned · Worsened/ });
    expect(latest).toBeInTheDocument();
    expect(screen.getByText("Advice 2")).toBeVisible();
    expect(screen.getByAltText("Round 2 visit photo for CG-0418")).toHaveAttribute("src", "/round-2.jpg");
    await user.click(screen.getByRole("button", { name: "Round 1" }));
    expect(screen.getByRole("heading", { name: /Round 1 · Visit returned · Unchanged/ })).toBeVisible();
    expect(screen.getByText("Advice 1")).toBeVisible();
  });

  it("keeps Reported vs Visited and the inspector's action taken visible on every round", async () => {
    const user = userEvent.setup({ delay: null });
    const r = report([round(1), round(2, { completion: { ...round(2).completion!, actionTaken: "Pruned and re-sprayed" } })]);
    render(<FollowUpRoundsHistory report={r} />);
    expect(screen.getByRole("heading", { name: "Reported", level: 3 })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Visited", level: 3 })).toBeVisible();
    expect(screen.getByText("Pruned and re-sprayed")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Round 1" }));
    expect(screen.getByRole("heading", { name: "Reported", level: 3 })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Visited", level: 3 })).toBeVisible();
    expect(screen.getByAltText("Round 1 visit photo for CG-0418")).toHaveAttribute("src", "/round-1.jpg");
    expect(screen.getByText("Revisited")).toBeVisible();
  });

  it("says whose turn it is while a round is active and offers reschedule and withdraw", async () => {
    const user = userEvent.setup();
    const active = round(2, { status: "active", completion: undefined, assignee: person("u2", "C. Mendoza"), targetVisitDate: "2026-12-11" });
    render(<FollowUpRoundsHistory report={report([round(1), active], {
      lifecycle: { caseState: "open", verificationOutcome: "not_determined", fieldValidationState: "assigned", referralState: "not_referred" },
      followUpCycle: { currentRound: 2, activeRoundUuid: "round-2", canScheduleFollowUp: false, followUpReceived: false, followUpOutcome: null, followUpReceivedAt: null, reminderLeadHours: 24 },
    })} />);

    expect(screen.getByTestId("ball-in-court")).toHaveTextContent("Waiting on C. Mendoza, due Dec 11, 2026");
    expect(screen.queryByTestId("follow-up-received-chip")).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Inspector"), "u1");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(update.mock.calls[0][0]).toEqual({ roundUuid: "round-2", expectedVersion: 7, assigneeUuid: "u1" });

    await user.click(screen.getByRole("button", { name: "Withdraw visit" }));
    await user.click(screen.getByRole("button", { name: "Yes, withdraw" }));
    expect(withdraw.mock.calls[0][0]).toEqual({ roundUuid: "round-2", expectedVersion: 7 });
  });

  it("disables round changes while another reviewer holds the claim", () => {
    const active = round(1, { status: "active", completion: undefined });
    render(<FollowUpRoundsHistory locked report={report([active])} />);
    expect(screen.getByRole("button", { name: "Withdraw visit" })).toBeDisabled();
    expect(screen.getByText(/Another reviewer is reviewing this case/)).toBeInTheDocument();
  });
});

describe("roundErrorMessage", () => {
  it.each([
    ["ROUND_COMPLETED", 409, /already submitted/],
    ["ROUND_CLOSED", 409, /already withdrawn/],
    ["VERSION_CONFLICT", 409, /changed since you opened/],
    ["ROUND_IMMUTABLE", 422, /permanent evidence/],
    ["REVIEW_CLAIMED", 423, /Another reviewer/],
  ])("explains %s", (code, status, pattern) => {
    expect(roundErrorMessage(new ApiError("x", { status, code }))).toMatch(pattern);
  });
  it("shows no empty advice section for a visit sent without advice", () => {
    // The API sends an all-null advisory object for a round dispatched through "Send someone".
    const plain = round(2, { purpose: "field_check", advisory: { actionTaken: null, title: null, content: null, reviewerNotes: null, sentAt: "2026-11-12T01:00:00Z" } });
    render(<FollowUpRoundsHistory report={report([round(1), plain])} />);
    const latest = screen.getByRole("heading", { name: /Round 2 · Visit returned/ }).closest("details, div, section") as HTMLElement;
    expect(latest).toBeInTheDocument();
    expect(screen.getAllByText("Visit assigned").length).toBeGreaterThan(0);
    expect(screen.queryByText(/^Advice sent · /, { selector: "h4" })).toBeInTheDocument(); // round 1 keeps its advice
    expect(screen.queryAllByText(/^Advice sent/, { selector: "h4" })).toHaveLength(1);
  });

  it("falls back on status", () => {
    expect(roundErrorMessage(new ApiError("x", { status: 423 }))).toMatch(/Another reviewer/);
    expect(roundErrorMessage(new ApiError("x", { status: 500 }))).toMatch(/could not be saved/);
  });
});
