import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { mapReportDetail } from "../../data/api/mappers/report.mapper";
import { reportDetailResponseSchema } from "../../data/api/schemas/report.schema";
import { reportDetailDto } from "../../test/fixtures";
import { ResolvedCaseSummary } from "./ResolvedCaseSummary";

const base = mapReportDetail(reportDetailResponseSchema.parse({ data: reportDetailDto }).data);

describe("ResolvedCaseSummary", () => {
  // Proves: outcome banner with who and when in 12-hour Manila time, 4-line timeline.
  it("shows who and when in 12-hour Manila time and a four-line timeline", () => {
    const report = { ...base, reviewedBy: "Ana Reyes", reviewedAt: "2026-11-16T05:30:00Z", actionTaken: "no_further_action_required" as const };
    render(<ResolvedCaseSummary report={report} onReopen={vi.fn()} />);
    expect(screen.getByText(/Ana Reyes · .*1:30 PM/)).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Case timeline" })).getAllByRole("listitem")).toHaveLength(4);
  });

  // Proves: Reopen is the single action and Print is offered; no state change here.
  it("offers Print and Reopen, and Reopen only calls the handler", async () => {
    const onReopen = vi.fn();
    render(<ResolvedCaseSummary report={base} onReopen={onReopen} />);
    await userEvent.click(screen.getByRole("button", { name: /Reopen/ }));
    expect(onReopen).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: /Print/ })).toBeInTheDocument();
  });

  // Proves: a case whose Round 1 visit returned and whose Round 2 closed with the case still shows the field check.
  it("does not say no visit was needed when an earlier round's visit came back", () => {
    const completion = { fieldObservation: "Rows cleared", fieldFinding: "Improving", actionTaken: "Pruned", followUpOutcome: "improved" as const, visitedAt: "2026-11-10T01:00:00Z" };
    const round = (n: number, extra: object) => ({
      uuid: `r${n}`, assignee: { uuid: "u1", name: "L. Bautista" }, assignedBy: { uuid: "m", name: "M" },
      activatedAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z", roundNumber: n, ...extra,
    });
    const report = {
      ...base,
      reviewedBy: "Ana Reyes", reviewedAt: "2026-11-16T05:30:00Z",
      fieldValidationAssignment: round(2, { status: "closed_with_case" }),
      fieldValidationRounds: [round(1, { status: "completed", completion }), round(2, { status: "closed_with_case" })],
    } as never;
    render(<ResolvedCaseSummary report={report} onReopen={vi.fn()} />);
    const timeline = within(screen.getByRole("list", { name: "Case timeline" }));
    expect(timeline.queryByText("No visit needed")).not.toBeInTheDocument();
    expect(timeline.getByText("L. Bautista")).toBeInTheDocument();
    expect(timeline.getByText(/Nov 10, 2026/)).toBeInTheDocument();
  });
});
