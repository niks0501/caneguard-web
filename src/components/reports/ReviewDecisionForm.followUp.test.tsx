import { render, screen } from "@testing-library/react";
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
function renderForm(report: DiseaseReport = base) {
  return render(<MemoryRouter><ReviewDecisionForm report={report} onRefresh={vi.fn()} /></MemoryRouter>);
}
async function toDetails(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("radio", { name: /Validated guidance/ }));
}

beforeEach(() => {
  save.mockReset().mockResolvedValue({ ...base, reviewVersion: base.reviewVersion! + 1 });
  vi.mocked(useUpdateReportReview).mockReturnValue(mutation());
  vi.mocked(useAdvisories).mockReturnValue({ data: [advisory], isError: false } as unknown as ReturnType<typeof useAdvisories>);
  vi.mocked(useFieldReporters).mockReturnValue({ data: [reporter, other], isError: false } as unknown as ReturnType<typeof useFieldReporters>);
});

describe("Schedule a follow-up visit", () => {
  it("stays hidden until toggled", async () => {
    const user = userEvent.setup();
    renderForm();
    await toDetails(user);
    expect(screen.getByRole("checkbox", { name: "Schedule a follow-up visit" })).not.toBeChecked();
    expect(screen.queryByLabelText("Follow-up inspector")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "+7 days" })).not.toBeInTheDocument();
  });

  it("pre-selects the original reporter and saves the follow-up with the advisory in one request", async () => {
    const user = userEvent.setup();
    renderForm();
    await toDetails(user);
    await user.click(screen.getByRole("checkbox", { name: "Schedule a follow-up visit" }));

    expect(screen.getByLabelText("Follow-up inspector")).toHaveValue(reporter.uuid);
    await user.click(screen.getByRole("button", { name: "+14 days" }));
    expect(screen.getByRole("button", { name: "+14 days" })).toHaveAttribute("aria-pressed", "true");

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
    const user = userEvent.setup();
    renderForm();
    await toDetails(user);
    await user.click(screen.getByRole("checkbox", { name: "Schedule a follow-up visit" }));
    await user.selectOptions(screen.getByLabelText("Follow-up inspector"), other.uuid);
    await user.click(screen.getByRole("checkbox", { name: "Schedule a follow-up visit" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save.mock.calls[0][0]).not.toHaveProperty("followUp");
  });

  it("refuses a past custom date before saving", async () => {
    const user = userEvent.setup();
    renderForm();
    await toDetails(user);
    await user.click(screen.getByRole("checkbox", { name: "Schedule a follow-up visit" }));
    const date = screen.getByLabelText("Custom date");
    await user.clear(date);
    await user.type(date, "2020-01-01");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent("cannot be in the past");
  });

  it("explains a locked claim and keeps the draft when the save is refused with 423", async () => {
    vi.mocked(useUpdateReportReview).mockReturnValue(mutation(new ApiError("Locked", { status: 423, code: "REVIEW_CLAIMED" })));
    const user = userEvent.setup();
    renderForm();
    await toDetails(user);
    await user.click(screen.getByRole("checkbox", { name: "Schedule a follow-up visit" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/Nothing was saved, including the follow-up visit/);
  });

  it("is replaced by a note while a round is already out", async () => {
    const user = userEvent.setup();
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
