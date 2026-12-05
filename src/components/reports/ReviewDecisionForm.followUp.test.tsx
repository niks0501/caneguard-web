import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/ApiError";
import { mapReportDetail } from "../../data/api/mappers/report.mapper";
import { reportDetailResponseSchema } from "../../data/api/schemas/report.schema";
import { manilaDatePlusDays } from "../../domain/followUp";
import type { DiseaseReport } from "../../domain/report.types";
import { useFieldReporters } from "../../hooks/useFieldReporters";
import { useAdvisories, useUpdateReportReview } from "../../hooks/useReports";
import { reportDetailDto } from "../../test/fixtures";
import { ReviewDecisionForm } from "./ReviewDecisionForm";

const noop = vi.fn();
vi.mock("../../hooks/useReports", () => ({
  useAdvisories: vi.fn(),
  useUpdateReportReview: vi.fn(),
  useCreateAdvisory: () => ({ mutateAsync: noop }),
  useUpdateAdvisory: () => ({ mutateAsync: noop }),
  useDeleteAdvisory: () => ({ mutateAsync: noop }),
}));
vi.mock("../../hooks/useFieldReporters", () => ({ useFieldReporters: vi.fn() }));
vi.mock("../../services/reports.service", () => ({ reportsRepository: { listReports: vi.fn() } }));

const base = mapReportDetail(reportDetailResponseSchema.parse({ data: reportDetailDto }).data);
const advisory = { uuid: "advisory-1", code: "ADV-1", title: "Validated guidance", content: "Guidance", status: "validated" as const };
const save = vi.fn();
const reporter = { uuid: base.submitterUuid ?? "reporter-1", name: "Original Reporter" };
const other = { uuid: "inspector-2", name: "C. Mendoza" };

function mutation(error: ApiError | null = null) {
  return { mutateAsync: save, reset: vi.fn(), error, isError: !!error, isPending: false } as unknown as ReturnType<typeof useUpdateReportReview>;
}
function renderForm(report: DiseaseReport = base, onRefresh = vi.fn()) {
  return render(<MemoryRouter><ReviewDecisionForm report={report} onRefresh={onRefresh} /></MemoryRouter>);
}
async function toDetails(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Browse advisories" }));
  const library = screen.getByRole("dialog", { name: "Advisory library" });
  await user.click(within(library).getByRole("radio", { name: /Validated guidance/ }));
  await user.click(within(library).getByRole("button", { name: "Close" }));
}

beforeEach(() => {
  save.mockReset().mockResolvedValue({ ...base, reviewVersion: base.reviewVersion! + 1 });
  vi.mocked(useUpdateReportReview).mockReturnValue(mutation());
  vi.mocked(useAdvisories).mockReturnValue({ data: [advisory], isError: false } as unknown as ReturnType<typeof useAdvisories>);
  vi.mocked(useFieldReporters).mockReturnValue({ data: [reporter, other], isError: false } as unknown as ReturnType<typeof useFieldReporters>);
});

describe("Schedule a follow-up visit", () => {
  it("stays hidden until toggled", async () => {
    const user = userEvent.setup({ delay: null });
    renderForm();
    await toDetails(user);
    expect(screen.getByRole("checkbox", { name: "Schedule a follow-up visit" })).not.toBeChecked();
    expect(screen.queryByLabelText("Follow-up inspector")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "+7 days" })).not.toBeInTheDocument();
  });

  it("pre-selects the original reporter and saves the follow-up with the advisory in one request", async () => {
    const user = userEvent.setup({ delay: null });
    renderForm();
    await toDetails(user);
    await user.click(screen.getByRole("checkbox", { name: "Schedule a follow-up visit" }));

    await user.click(screen.getByRole("button", { name: "Configure follow-up" }));
    expect(screen.getByLabelText("Follow-up inspector")).toHaveValue(reporter.uuid);
    await user.click(screen.getByRole("button", { name: "+14 days" }));
    expect(screen.getByRole("button", { name: "+14 days" })).toHaveAttribute("aria-pressed", "true");
    await user.click(within(screen.getByRole("dialog", { name: "Follow-up visit" })).getByRole("button", { name: "Close" }));

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("region", { name: "Review Summary" })).toHaveTextContent(/Round 1 · Original Reporter/);
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));

    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0]).toMatchObject({
      actionTaken: "advisory_provided",
      advisoryUuid: "advisory-1",
      followUp: { assigneeUuid: reporter.uuid, targetVisitDate: manilaDatePlusDays(14) },
    });
    expect(save.mock.calls[0][0]).not.toHaveProperty("fieldValidationState");
    expect(save.mock.calls[0][0]).not.toHaveProperty("fieldValidationAssigneeUuid");
  });

  it("lets the reviewer switch inspector and omits follow-up when untoggled", async () => {
    const user = userEvent.setup({ delay: null });
    renderForm();
    await toDetails(user);
    await user.click(screen.getByRole("checkbox", { name: "Schedule a follow-up visit" }));
    await user.click(screen.getByRole("button", { name: "Configure follow-up" }));
    await user.selectOptions(screen.getByLabelText("Follow-up inspector"), other.uuid);
    await user.click(within(screen.getByRole("dialog", { name: "Follow-up visit" })).getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("checkbox", { name: "Schedule a follow-up visit" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save.mock.calls[0][0]).not.toHaveProperty("followUp");
  });

  it("refuses a past custom date before saving", async () => {
    const user = userEvent.setup({ delay: null });
    renderForm();
    await toDetails(user);
    await user.click(screen.getByRole("checkbox", { name: "Schedule a follow-up visit" }));
    await user.click(screen.getByRole("button", { name: "Configure follow-up" }));
    const date = screen.getByLabelText("Custom date");
    await user.clear(date);
    await user.type(date, "2020-01-01");
    await user.click(within(screen.getByRole("dialog", { name: "Follow-up visit" })).getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.queryByRole("button", { name: "Confirm decision" })).not.toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent("cannot be in the past");
  });

  it("explains a locked claim and keeps the draft when the save is refused with 423", async () => {
    vi.mocked(useUpdateReportReview).mockReturnValue(mutation(new ApiError("Locked", { status: 423, code: "REVIEW_CLAIMED" })));
    const user = userEvent.setup({ delay: null });
    renderForm();
    await toDetails(user);
    await user.click(screen.getByRole("checkbox", { name: "Schedule a follow-up visit" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/Nothing was saved, including the follow-up visit/);
  });

  it("is replaced by a note while a round is already out", async () => {
    const user = userEvent.setup({ delay: null });
    renderForm({
      ...base,
      lifecycle: { ...base.lifecycle!, fieldValidationState: "assigned" },
      fieldValidationAssignment: {
        uuid: "r1", assignee: other, assignedBy: reporter, activatedAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z", roundNumber: 1, status: "active",
      },
      followUpCycle: { currentRound: 1, activeRoundUuid: "r1", canScheduleFollowUp: false, followUpReceived: false, followUpOutcome: null, followUpReceivedAt: null, reminderLeadHours: 24 },
    });
    await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.queryByRole("checkbox", { name: "Schedule a follow-up visit" })).not.toBeInTheDocument();
    expect(screen.getByTestId("follow-up-active-note")).toHaveTextContent("C. Mendoza");
  });
});

describe("Follow-up fields in a concurrent-edit conflict", () => {
  const latest = { ...base, reviewVersion: base.reviewVersion! + 2, reviewNotes: "Updated by the other reviewer." };

  /** Drafts an advisory with a follow-up to C. Mendoza in 14 days, then hits a 409. */
  async function draftFollowUpThenConflict(user: ReturnType<typeof userEvent.setup>, latestReport: DiseaseReport) {
    save.mockRejectedValueOnce(new ApiError("Conflict", { status: 409 }));
    renderForm(base, vi.fn().mockResolvedValue({ data: latestReport }));
    await toDetails(user);
    await user.click(screen.getByRole("checkbox", { name: "Schedule a follow-up visit" }));
    await user.click(screen.getByRole("button", { name: "Configure follow-up" }));
    await user.selectOptions(screen.getByLabelText("Follow-up inspector"), other.uuid);
    await user.click(screen.getByRole("button", { name: "+14 days" }));
    await user.click(within(screen.getByRole("dialog", { name: "Follow-up visit" })).getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    return screen.findByRole("table", { name: "Fields that changed on the server" });
  }
  const row = (table: HTMLElement, name: string) => within(table).getByRole("row", { name: new RegExp(name) });

  it("compares the follow-up toggle, inspector and date, and keeps them when the reviewer keeps mine", async () => {
    const user = userEvent.setup({ delay: null });
    const table = await draftFollowUpThenConflict(user, latest);

    expect(row(table, "Follow-up visit")).toHaveTextContent("None scheduled");
    expect(row(table, "Follow-up visit")).toHaveTextContent("Scheduled with this review");
    expect(row(table, "Follow-up inspector")).toHaveTextContent("C. Mendoza");
    expect(row(table, "Follow-up check-back date")).toHaveTextContent(/\d{4}/);

    // Follow-up rows default to the reviewer's own values; keep the action as well.
    expect(within(row(table, "Follow-up visit")).getByRole("radio", { name: "Mine" })).toBeChecked();
    await user.click(within(row(table, "Next action")).getByRole("radio", { name: "Mine" }));
    await user.click(screen.getByRole("button", { name: "Apply these choices" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));

    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][0]).toMatchObject({
      expectedVersion: base.reviewVersion! + 2,
      actionTaken: "advisory_provided",
      followUp: { assigneeUuid: other.uuid, targetVisitDate: manilaDatePlusDays(14) },
    });
  });

  it("drops the follow-up only when the reviewer takes the latest value for it", async () => {
    const user = userEvent.setup({ delay: null });
    const table = await draftFollowUpThenConflict(user, latest);
    await user.click(within(row(table, "Next action")).getByRole("radio", { name: "Mine" }));
    for (const name of ["Follow-up visit", "Follow-up inspector", "Follow-up check-back date"]) {
      await user.click(within(row(table, name)).getByRole("radio", { name: "Latest" }));
    }
    await user.click(screen.getByRole("button", { name: "Apply these choices" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));

    expect(save.mock.calls[1][0]).toMatchObject({ actionTaken: "advisory_provided" });
    expect(save.mock.calls[1][0]).not.toHaveProperty("followUp");
  });

  it("lists the follow-up before the draft is discarded and clears it afterwards", async () => {
    const user = userEvent.setup({ delay: null });
    const table = await draftFollowUpThenConflict(user, latest);
    expect(row(table, "Follow-up visit")).toHaveTextContent("Scheduled with this review");

    await user.click(screen.getByRole("button", { name: "Reload and discard my changes" }));
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("checkbox", { name: "Schedule a follow-up visit" })).not.toBeChecked();
  });

  it("shows a follow-up another reviewer already sent and cannot keep a second one on top", async () => {
    const user = userEvent.setup({ delay: null });
    const sent: DiseaseReport = {
      ...latest,
      lifecycle: { ...latest.lifecycle!, fieldValidationState: "assigned" },
      fieldValidationAssignment: {
        uuid: "r2", assignee: other, assignedBy: reporter, targetVisitDate: manilaDatePlusDays(7),
        activatedAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z", roundNumber: 2, purpose: "advisory_follow_up", status: "active",
      },
      followUpCycle: { currentRound: 2, activeRoundUuid: "r2", canScheduleFollowUp: false, followUpReceived: false, followUpOutcome: null, followUpReceivedAt: null, reminderLeadHours: 24 },
    };
    const table = await draftFollowUpThenConflict(user, sent);

    expect(row(table, "Follow-up visit")).toHaveTextContent("Already sent to an inspector");
    const mine = within(row(table, "Follow-up visit")).getByRole("radio", { name: "Mine" });
    expect(mine).toBeDisabled();
    expect(within(row(table, "Follow-up visit")).getByRole("radio", { name: "Latest" })).toBeChecked();

    await user.click(screen.getByRole("button", { name: "Apply these choices" }));
    expect(screen.queryByRole("table", { name: "Fields that changed on the server" })).not.toBeInTheDocument();
    expect(save).toHaveBeenCalledTimes(1);
  });
});

describe("Send someone after a completed visit", () => {
  const round = (roundNumber: number, status: "active" | "completed") => ({
    uuid: `r${roundNumber}`, assignee: other, assignedBy: reporter, targetVisitDate: "2026-10-01",
    activatedAt: "2026-09-01T00:00:00Z", updatedAt: "2026-10-02T00:00:00Z", roundNumber, status,
  });
  const cycle = (canScheduleFollowUp: boolean) => ({
    currentRound: 1, activeRoundUuid: null, canScheduleFollowUp, followUpReceived: true,
    followUpOutcome: "unchanged" as const, followUpReceivedAt: "2026-10-02T00:00:00Z", reminderLeadHours: 24,
  });
  const completed = (canSchedule: boolean): DiseaseReport => ({
    ...base,
    lifecycle: { ...base.lifecycle!, fieldValidationState: "completed" },
    fieldValidationAssignment: round(1, "completed"),
    followUpCycle: cycle(canSchedule),
  });

  it("dispatches the next round through the original assignment path", async () => {
    const user = userEvent.setup({ delay: null });
    renderForm(completed(true));
    const send = screen.getByRole("radio", { name: "Send someone" });
    expect(send).toBeEnabled();
    await user.click(send);
    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(screen.getByRole("status")).toHaveTextContent("Round 2 is a new visit.");
    // The previous round's date is history, not a default.
    expect(screen.getByLabelText("Target visit date (optional)")).toHaveValue("");
    await user.selectOptions(screen.getByLabelText("Field Inspector assignee"), reporter.uuid);
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("region", { name: "Review Summary" })).toHaveTextContent(/Original Reporter checks the field in Round 2/);
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));

    expect(save.mock.calls[0][0]).toMatchObject({
      caseState: "open",
      fieldValidationState: "assigned",
      fieldValidationAssigneeUuid: reporter.uuid,
      fieldValidationTargetDate: null,
    });
    expect(save.mock.calls[0][0]).not.toHaveProperty("followUp");
  });

  it("stays disabled while a round is active", () => {
    renderForm({
      ...base,
      lifecycle: { ...base.lifecycle!, fieldValidationState: "assigned" },
      fieldValidationAssignment: round(2, "active"),
      followUpCycle: { ...cycle(false), currentRound: 2, activeRoundUuid: "r2" },
    });
    expect(screen.getByRole("radio", { name: "Send someone" })).toBeDisabled();
  });

  it("stays disabled when the server does not allow another round", () => {
    renderForm(completed(false));
    expect(screen.getByRole("radio", { name: "Send someone" })).toBeDisabled();
  });
});
