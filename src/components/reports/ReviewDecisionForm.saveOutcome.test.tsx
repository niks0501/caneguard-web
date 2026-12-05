import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/ApiError";
import { mapReportDetail } from "../../data/api/mappers/report.mapper";
import { reportDetailResponseSchema } from "../../data/api/schemas/report.schema";
import { reportDetailDto } from "../../test/fixtures";
import { useAdvisories, useUpdateReportReview } from "../../hooks/useReports";
import { useFieldReporters } from "../../hooks/useFieldReporters";
import { reportsRepository } from "../../services/reports.service";
import { ReviewDecisionForm } from "./ReviewDecisionForm";
import { ReportTable } from "./ReportTable";

const createAdvisory = vi.fn();
const updateAdvisory = vi.fn();
const deleteAdvisory = vi.fn();
// The picker inside the form manages the library through these hooks; each is a controllable mutation here.
vi.mock("../../hooks/useReports", () => ({
  useAdvisories: vi.fn(),
  useUpdateReportReview: vi.fn(),
  useCreateAdvisory: () => ({ mutateAsync: createAdvisory }),
  useUpdateAdvisory: () => ({ mutateAsync: updateAdvisory }),
  useDeleteAdvisory: () => ({ mutateAsync: deleteAdvisory }),
}));
vi.mock("../../hooks/useFieldReporters", () => ({ useFieldReporters: vi.fn() }));
vi.mock("../../services/reports.service", () => ({ reportsRepository: { listReports: vi.fn() } }));
const base = mapReportDetail(reportDetailResponseSchema.parse({ data: reportDetailDto }).data);
const advisory = { uuid: "advisory-1", code: "ADV-1", title: "Validated guidance", content: "Guidance", status: "validated" as const };
const save = vi.fn();
const reset = vi.fn();
function mutation(error: ApiError | null = null, isPending = false) {
  return { mutateAsync: save, reset, error, isError: !!error, isPending } as unknown as ReturnType<typeof useUpdateReportReview>;
}
function renderForm(report = base, onRefresh = vi.fn()) {
  return render(<MemoryRouter><ReviewDecisionForm report={report} onRefresh={onRefresh} /></MemoryRouter>);
}
async function pickAdvisory(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Browse advisories" }));
  const library = screen.getByRole("dialog", { name: "Advisory library" });
  await user.click(within(library).getByRole("radio", { name: /Validated guidance/ }));
  await user.click(within(library).getByRole("button", { name: "Close" }));
}
async function technical(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("radio", { name: "Technical Assistance" }));
  await user.clear(screen.getByRole("textbox"));
  await user.click(screen.getByRole("textbox"));
  await user.paste("Delivered practical field assistance.");
}
function Destination() {
  const location = useLocation();
  return <><p>Next case</p><output data-testid="queue-context">{JSON.stringify(location.state)}</output></>;
}

beforeEach(() => {
  save.mockReset().mockResolvedValue({ ...base, reviewVersion: base.reviewVersion! + 1 });
  reset.mockClear();
  vi.mocked(useUpdateReportReview).mockReturnValue(mutation());
  vi.mocked(useAdvisories).mockReturnValue({ data: [advisory], isError: false } as unknown as ReturnType<typeof useAdvisories>);
  vi.mocked(useFieldReporters).mockReturnValue({ data: [{ uuid: "inspector-1", name: "Inspector" }], isError: false } as unknown as ReturnType<typeof useFieldReporters>);
  vi.mocked(reportsRepository.listReports).mockReset();
});

describe("Progressive review resilience", () => {
  it("retains classification, notes and action after a recoverable failure, without false success", async () => {
    const user = userEvent.setup({ delay: null });
    save.mockRejectedValueOnce(new Error("Service unavailable"));
    renderForm();
    await technical(user);
    await user.selectOptions(screen.getByLabelText("Staff-Classified Condition"), "rust");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("textbox")).toHaveValue("Delivered practical field assistance.");
    expect(screen.getByLabelText("Staff-Classified Condition")).toHaveValue("rust");
    expect(screen.getByRole("radio", { name: "Technical Assistance" })).toBeChecked();
    expect(screen.queryByText(/Review confirmed/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1][0]).toEqual(save.mock.calls[0][0]);
  });

  // Every error from the failed save stays visible on its step until that error itself is resolved.
  it("keeps each failed-save error until the error itself is resolved", async () => {
    const user = userEvent.setup({ delay: null });
    renderForm();
    await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.selectOptions(screen.getByLabelText("Verification Outcome"), "verified");
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Pick an advisory to send.")).toBeInTheDocument();
    expect(screen.getByText("Staff-Classified Condition is required for Verified.")).toBeInTheDocument();

    await pickAdvisory(user);
    expect(screen.queryByText("Pick an advisory to send.")).not.toBeInTheDocument();
    expect(screen.getByText("Staff-Classified Condition is required for Verified.")).toBeInTheDocument();
  });

  // A resolved failed-save error must not come back until the draft is saved again.
  it("does not re-show a resolved failed-save error before the next save", async () => {
    const user = userEvent.setup({ delay: null });
    renderForm();
    await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.selectOptions(screen.getByLabelText("Verification Outcome"), "verified");
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Staff-Classified Condition is required for Verified.")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Staff-Classified Condition"), "smut");
    await user.selectOptions(screen.getByLabelText("Staff-Classified Condition"), "");
    expect(screen.queryByText("Staff-Classified Condition is required for Verified.")).not.toBeInTheDocument();
    expect(screen.getByText("Pick an advisory to send.")).toBeInTheDocument();
  });

  // The success and server-error outcomes live on the confirmation step, so pending keeps it.
  it("keeps the confirmation step and its outcome visible while the save is in flight", async () => {
    const user = userEvent.setup({ delay: null });
    const { rerender } = renderForm();
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));

    vi.mocked(useUpdateReportReview).mockReturnValue(mutation(null, true));
    rerender(<MemoryRouter><ReviewDecisionForm report={base} onRefresh={vi.fn()} /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Saving decision..." })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("region", { name: "Review Summary" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Saving decision..." })).toBeInTheDocument();
  });

  it("keeps successful confirmation visible instead of navigating back to the draft", async () => {
    const user = userEvent.setup({ delay: null });
    renderForm();
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));

    const success = await screen.findByText(`${base.referenceCode} — Review confirmed.`);
    const back = screen.getByRole("button", { name: "Back" });
    expect(back).toBeDisabled();
    await user.click(back);
    expect(screen.getByRole("heading", { name: "Review Summary" })).toBeInTheDocument();
    expect(success).toBeInTheDocument();
  });

  it("does not present completed field validation as a future visit after conflict resolution", async () => {
    const user = userEvent.setup({ delay: null });
    const latest = {
      ...base,
      reviewVersion: base.reviewVersion! + 7,
      actionTaken: "referred_for_expert_validation" as const,
      lifecycle: { ...base.lifecycle!, fieldValidationState: "completed" as const },
      fieldValidationAssignment: {
        uuid: "assignment-1",
        assignee: { uuid: "inspector-2", name: "Past Inspector" },
        assignedBy: { uuid: "reviewer-1", name: "Reviewer" },
        targetVisitDate: "2026-10-01",
        activatedAt: "2026-09-01T00:00:00.000Z",
        updatedAt: "2026-10-02T00:00:00.000Z",
      },
    };
    const onRefresh = vi.fn().mockResolvedValue({ data: latest });
    save.mockRejectedValueOnce(new ApiError("Conflict", { status: 409 }));
    renderForm(base, onRefresh);
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    await user.click(await screen.findByRole("button", { name: "Reload and discard my changes" }));

    const summary = screen.getByRole("region", { name: "Review Summary" });
    expect(summary).toHaveTextContent(/field validation is already complete, so no new visit will be assigned/i);
    expect(summary).not.toHaveTextContent("Past Inspector");
    expect(summary).not.toHaveTextContent("2026-10-01");
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("status")).toHaveTextContent("Field validation is already complete; no new visit will be assigned.");
    expect(screen.queryByLabelText("Field Inspector assignee")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Target visit date (optional)")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save.mock.calls[1][0]).not.toHaveProperty("fieldValidationAssigneeUuid");
    expect(save.mock.calls[1][0]).not.toHaveProperty("fieldValidationTargetDate");
  });

  // An active assignment survives confirmation, so the consequence must name it, not the draft.
  it("names the assignment the confirmation preserves", async () => {
    const user = userEvent.setup({ delay: null });
    const assigned = {
      ...base,
      reviewVersion: base.reviewVersion! + 6,
      lifecycle: { ...base.lifecycle!, fieldValidationState: "assigned" as const },
      fieldValidationAssignment: {
        uuid: "assignment-1",
        assignee: { uuid: "inspector-2", name: "Assigned Inspector" },
        assignedBy: { uuid: "reviewer-1", name: "Reviewer" },
        targetVisitDate: "2026-12-01",
        activatedAt: "2026-11-01T00:00:00.000Z",
        updatedAt: "2026-11-01T00:00:00.000Z",
      },
    };
    const { rerender } = renderForm();
    await user.click(screen.getByRole("radio", { name: "Send someone" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.selectOptions(screen.getByLabelText("Field Inspector assignee"), "inspector-1");
    rerender(<MemoryRouter><ReviewDecisionForm report={assigned} onRefresh={vi.fn()} /></MemoryRouter>);

    await user.click(screen.getByRole("button", { name: "Next" }));
    const summary = screen.getByRole("region", { name: "Review Summary" });
    expect(summary).toHaveTextContent(/Assigned Inspector/);
    expect(summary).toHaveTextContent(/on 2026-12-01/);

    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save.mock.calls[0][0]).toMatchObject({ caseState: "open" });
    expect(save.mock.calls[0][0]).not.toHaveProperty("fieldValidationAssigneeUuid");
  });

  it("does not offer conflicting draft assignment values over an active assignment", async () => {
    const user = userEvent.setup({ delay: null });
    const assigned = {
      ...base,
      reviewVersion: base.reviewVersion! + 4,
      reviewNotes: "Updated by the other reviewer.",
      lifecycle: { ...base.lifecycle!, fieldValidationState: "assigned" as const },
      fieldValidationAssignment: {
        uuid: "assignment-1",
        assignee: { uuid: "inspector-2", name: "Assigned Inspector" },
        assignedBy: { uuid: "reviewer-1", name: "Reviewer" },
        targetVisitDate: "2026-12-01",
        activatedAt: "2026-11-01T00:00:00.000Z",
        updatedAt: "2026-11-01T00:00:00.000Z",
      },
    };
    const onRefresh = vi.fn().mockResolvedValue({ data: assigned });
    save.mockRejectedValueOnce(new ApiError("Conflict", { status: 409 }));
    const { rerender } = renderForm(base, onRefresh);
    await user.click(screen.getByRole("radio", { name: "Send someone" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.selectOptions(screen.getByLabelText("Field Inspector assignee"), "inspector-1");
    fireEvent.change(screen.getByLabelText("Target visit date (optional)"), { target: { value: "2026-11-20" } });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));

    await screen.findByRole("table", { name: "Fields that changed on the server" });
    rerender(<MemoryRouter><ReviewDecisionForm report={assigned} onRefresh={onRefresh} /></MemoryRouter>);
    const table = screen.getByRole("table", { name: "Fields that changed on the server" });
    expect(within(table).queryByRole("row", { name: /Field Inspector/i })).not.toBeInTheDocument();
    expect(within(table).queryByRole("row", { name: /Visit by/i })).not.toBeInTheDocument();
    const actionRow = within(table).getByRole("row", { name: /Next action/i });
    await user.click(within(actionRow).getByRole("radio", { name: "Mine" }));
    const notesRow = within(table).getByRole("row", { name: /Review notes/i });
    await user.click(within(notesRow).getByRole("radio", { name: "Mine" }));
    await user.click(screen.getByRole("button", { name: "Apply these choices" }));
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("region", { name: "Review Summary" })).toHaveTextContent(/Assigned Inspector/);
    expect(screen.getByRole("region", { name: "Review Summary" })).toHaveTextContent(/2026-12-01/);

    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save.mock.calls[1][0]).not.toHaveProperty("fieldValidationAssigneeUuid");
    expect(save.mock.calls[1][0]).not.toHaveProperty("fieldValidationTargetDate");
  });

  // Conflict resolution can land the saved closure choice on the review screen with
  // its confirmation unticked; a failed confirmation must expose that field.
  it("routes a failed confirmation back to the step that holds the invalid choice", async () => {
    const user = userEvent.setup({ delay: null });
    const latest = {
      ...base,
      reviewVersion: base.reviewVersion! + 4,
      actionTaken: "no_further_action_required" as const,
    };
    const onRefresh = vi.fn().mockResolvedValue({ data: latest });
    save.mockRejectedValueOnce(new ApiError("Conflict", { status: 409 }));
    renderForm(base, onRefresh);
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    await user.click(await screen.findByRole("button", { name: "Reload and discard my changes" }));

    expect(save).toHaveBeenCalledTimes(1);
    const closeConfirmation = screen.getByRole("checkbox", { name: /Close this case/ });
    expect(closeConfirmation).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Confirm decision" })).toBeDisabled();

    await user.click(closeConfirmation);
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save.mock.calls[1][0]).toMatchObject({
      expectedVersion: latest.reviewVersion,
      actionTaken: "no_further_action_required",
      caseState: "closed",
    });
  });

  it("takes the next case in the original filtered/sorted queue snapshot and returns to the exact URL", async () => {
    const user = userEvent.setup({ delay: null });
    const queue = "/reports?queue=needs_review&barangay=Balaytigui&sort=oldest&page=2";
    const next = { ...base, uuid: "next-case", referenceCode: "CG-NEXT" };
    render(<MemoryRouter initialEntries={[queue]}><Routes>
      <Route path="/reports" element={<ReportTable reports={[base, next]} />} />
      <Route path={`/reports/${base.uuid}`} element={<ReviewDecisionForm report={base} onRefresh={vi.fn()} />} />
      <Route path="/reports/next-case" element={<Destination />} />
    </Routes></MemoryRouter>);
    await user.click(screen.getByRole("link", { name: `Open ${base.referenceCode}` }));
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(await screen.findByRole("link", { name: "Back to Cases" })).toHaveAttribute("href", queue);
    await user.click(screen.getByRole("button", { name: "Review Next Case" }));
    expect(await screen.findByText("Next case")).toBeInTheDocument();
    expect(screen.getByTestId("queue-context")).toHaveTextContent('"queue":"needs_review"');
    expect(screen.getByTestId("queue-context")).toHaveTextContent('"sort":"oldest"');
    expect(reportsRepository.listReports).not.toHaveBeenCalled();
  });

  it("does not escape a calendar or assessment snapshot into an unrelated report queue", async () => {
    const user = userEvent.setup({ delay: null });
    render(<MemoryRouter initialEntries={[{ pathname: `/reports/${base.uuid}`, state: { reviewQueue: {
      returnTo: "/todo", filters: {}, remainingIds: [], reviewedIds: [], snapshotOnly: true,
    } } }]}><ReviewDecisionForm report={base} onRefresh={vi.fn()} /></MemoryRouter>);
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    await user.click(await screen.findByRole("button", { name: "Review Next Case" }));
    expect(await screen.findByText("No more cases in this queue.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to To do" })).toHaveAttribute("href", "/todo");
    expect(reportsRepository.listReports).not.toHaveBeenCalled();
  });

  it("keeps stating the snapshot boundary after Review Next moves to the next loaded case", async () => {
    const user = userEvent.setup({ delay: null });
    const next = { ...base, uuid: "next-case", referenceCode: "CG-NEXT" };
    render(<MemoryRouter initialEntries={[{ pathname: `/reports/${base.uuid}`, state: { reviewQueue: {
      returnTo: "/todo", filters: {}, remainingIds: [next.uuid], reviewedIds: [],
      snapshotOnly: true, snapshotTruncated: true,
    } } }]}><Routes>
      <Route path={`/reports/${base.uuid}`} element={<ReviewDecisionForm key={base.uuid} report={base} onRefresh={vi.fn()} />} />
      <Route path={`/reports/${next.uuid}`} element={<ReviewDecisionForm key={next.uuid} report={next} onRefresh={vi.fn()} />} />
    </Routes></MemoryRouter>);
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    await user.click(await screen.findByRole("button", { name: "Review Next Case" }));

    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    await user.click(await screen.findByRole("button", { name: "Review Next Case" }));
    expect(await screen.findByText(/Review Next covers this section's loaded cases only/)).toBeInTheDocument();
    expect(screen.queryByText("No more cases in this queue.")).not.toBeInTheDocument();
    expect(reportsRepository.listReports).not.toHaveBeenCalled();
  });

  it("rescans only the same context at a page boundary, skipping already reviewed cases", async () => {
    const user = userEvent.setup({ delay: null });
    const context = { returnTo: "/monitoring?queue=upcoming&sort=due_soonest", filters: { queue: "upcoming", sort: "due_soonest" }, remainingIds: [], reviewedIds: [] };
    vi.mocked(reportsRepository.listReports).mockResolvedValue({ reports: [base, { ...base, uuid: "next-case" }], meta: { currentPage: 1, lastPage: 1, perPage: 15, total: 2, from: 1, to: 2 } });
    render(<MemoryRouter initialEntries={[{ pathname: `/reports/${base.uuid}`, state: { reviewQueue: context } }]}><Routes>
      <Route path={`/reports/${base.uuid}`} element={<ReviewDecisionForm report={base} onRefresh={vi.fn()} />} />
      <Route path="/reports/next-case" element={<Destination />} />
    </Routes></MemoryRouter>);
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    await user.click(await screen.findByRole("button", { name: "Review Next Case" }));
    expect(reportsRepository.listReports).toHaveBeenCalledWith({ ...context.filters, page: 1 });
    expect(await screen.findByText("Next case")).toBeInTheDocument();
  });
});
