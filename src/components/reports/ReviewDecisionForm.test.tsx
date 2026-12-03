import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
import type { DiseaseReport } from "../../domain/report.types";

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
  await user.click(screen.getByRole("radio", { name: /Validated guidance/ }));
}
async function technical(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("radio", { name: "Technical Assistance" }));
  await user.clear(screen.getByRole("textbox"));
  await user.type(screen.getByRole("textbox"), "Delivered practical field assistance.");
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

describe("Close with an open details request", () => {
  const openRequest = {
    uuid: "request-1", fields: ["crop_age" as const], message: null, status: "open" as const, answers: {},
    ignoredFields: [], requestedBy: null, answeredBy: null,
    requestedAt: "2026-11-28T06:00:00Z", answeredAt: null, closedAt: null,
  };

  async function toSummary(report: DiseaseReport) {
    const user = userEvent.setup();
    renderForm(report);
    await user.click(screen.getByRole("radio", { name: /No Further Action/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
  }

  it("adds one line to the summary and does not block the close", async () => {
    await toSummary({ ...base, detailRequests: [openRequest] });
    expect(screen.getByText("This also closes the open details request.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: /Close this case/ }));
    expect(screen.getByRole("button", { name: "Confirm decision" })).toBeEnabled();
  });

  it("stays silent when no request is open", async () => {
    await toSummary({ ...base, detailRequests: [{ ...openRequest, status: "withdrawn" }] });
    expect(screen.queryByText("This also closes the open details request.")).not.toBeInTheDocument();
  });
});

describe("Mark as duplicate card", () => {
  it("is absent unless the page wires the duplicate comparison", () => {
    renderForm();
    expect(screen.queryByRole("button", { name: /Mark as duplicate of an existing case/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole("radio")).toHaveLength(3);
  });

  it("opens the comparison without selecting or saving a review action", async () => {
    const user = userEvent.setup();
    const onMarkDuplicate = vi.fn();
    render(<MemoryRouter><ReviewDecisionForm report={base} onRefresh={vi.fn()} onMarkDuplicate={onMarkDuplicate} duplicateMatchCount={2} /></MemoryRouter>);

    const card = screen.getByRole("button", { name: /Mark as duplicate of an existing case/ });
    expect(card).toHaveTextContent("2 nearby matches");
    expect(card).toHaveAccessibleDescription(/without deleting or merging submitted evidence/);
    await user.click(card);

    expect(onMarkDuplicate).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("radio").every((radio) => !(radio as HTMLInputElement).checked)).toBe(true);
    expect(screen.getByRole("button", { name: "Next" })).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it("is disabled with the reason when linking is unavailable", async () => {
    const user = userEvent.setup();
    const onMarkDuplicate = vi.fn();
    render(<MemoryRouter><ReviewDecisionForm report={base} onRefresh={vi.fn()} onMarkDuplicate={onMarkDuplicate} duplicateBlockedMessage="This case is closed. Reopen it to change duplicate links." /></MemoryRouter>);

    const card = screen.getByRole("button", { name: /Mark as duplicate of an existing case/ });
    expect(card).toBeDisabled();
    expect(card).toHaveAccessibleDescription("This case is closed. Reopen it to change duplicate links.");
    await user.click(card);
    expect(onMarkDuplicate).not.toHaveBeenCalled();
  });
});

describe("Progressive review resilience", () => {
  it.each([
    [[], false],
    [["next-case"], true],
  ])("describes only loaded cases in the saved receipt", async (remainingIds, hasLoadedCase) => {
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={[{ pathname: `/reports/${base.uuid}`, state: { reviewQueue: {
      returnTo: "/reports", filters: {}, remainingIds, reviewedIds: [], snapshotTruncated: true,
    } } }]}><ReviewDecisionForm report={base} onRefresh={vi.fn()} /></MemoryRouter>);
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    const receipt = await screen.findByText(/Saved:.*The case is now/);
    expect(receipt).not.toHaveTextContent(/left in Review/);
    if (hasLoadedCase) expect(receipt).toHaveTextContent("1 more loaded");
    else expect(receipt).not.toHaveTextContent(/more loaded/);
  });

  // Proves a "Send someone" entry from To do lands straight on Action details with the visit chosen, and a plain entry opens on Choose Action.
  it("preselects Send someone and opens its details only when the entry asks for it", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<MemoryRouter initialEntries={[{ pathname: "/reports/x", state: { preselectAction: "field" } }]}><ReviewDecisionForm report={base} onRefresh={vi.fn()} /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Action details" })).toBeInTheDocument();
    expect(screen.getByLabelText("Field Inspector assignee")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("radio", { name: "Send someone" })).toBeChecked();
    unmount();
    renderForm();
    expect(screen.getByRole("radio", { name: "Send someone" })).not.toBeChecked();
  });

  it("scrolls to the decision form for its fragment without preselecting an action", () => {
    const scrollIntoView = vi.fn();
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
    const view = render(<MemoryRouter initialEntries={[`/reports/${base.uuid}#review-decision`]}><ReviewDecisionForm report={base} onRefresh={vi.fn()} /></MemoryRouter>);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
    expect(screen.getByRole("radio", { name: "Send someone" })).not.toBeChecked();
    view.unmount();
    if (original) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", original);
    else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
  });

  it("holds the draft's expectedVersion across background refreshes", async () => {
    const user = userEvent.setup();
    const { rerender } = renderForm();
    await technical(user);
    rerender(<MemoryRouter><ReviewDecisionForm report={{ ...base, reviewVersion: base.reviewVersion! + 7 }} onRefresh={vi.fn()} /></MemoryRouter>);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: base.reviewVersion }));
  });

  it("follows a sibling save when the decision draft is still clean", async () => {
    const user = userEvent.setup();
    const { rerender } = renderForm();
    rerender(<MemoryRouter><ReviewDecisionForm report={{ ...base, reviewVersion: base.reviewVersion! + 1 }} onRefresh={vi.fn()} /></MemoryRouter>);
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: base.reviewVersion! + 1 }));
  });

  it("guards a second immediate submit even before mutation state rerenders", async () => {
    const user = userEvent.setup();
    let resolve!: (report: DiseaseReport) => void;
    save.mockReturnValue(new Promise<DiseaseReport>((done) => { resolve = done; }));
    renderForm();
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.submit(screen.getByRole("form"));
    fireEvent.submit(screen.getByRole("form"));
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => resolve({ ...base, reviewVersion: base.reviewVersion! + 1 }));
    expect(await screen.findByText(/Review confirmed/)).toBeInTheDocument();
  });

  it("keeps a successful write visible when a stale sibling refresh arrives", async () => {
    const user = userEvent.setup();
    const { rerender } = renderForm();
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0]).toMatchObject({ expectedVersion: base.reviewVersion });
    expect(await screen.findByText(/Review confirmed/)).toBeInTheDocument();

    rerender(<MemoryRouter><ReviewDecisionForm report={base} onRefresh={vi.fn()} /></MemoryRouter>);
    expect(screen.getByText(/Review confirmed/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("retains classification, notes and action after a recoverable failure, without false success", async () => {
    const user = userEvent.setup();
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

  it("reconciles a stale draft field by field and never refreshes only the version", async () => {
    const user = userEvent.setup();
    const latest = { ...base, reviewVersion: base.reviewVersion! + 2, reviewNotes: "Updated by the other reviewer." };
    const onRefresh = vi.fn().mockResolvedValue({ data: latest });
    save.mockRejectedValueOnce(new ApiError("Conflict", { status: 409 }));
    renderForm(base, onRefresh);
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));

    // The second save is refused, and the draft itself is preserved.
    expect(await screen.findByText(/Another reviewer saved this report/)).toBeInTheDocument();
    expect(await screen.findByRole("table", { name: "Fields that changed on the server" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm decision" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("textbox")).toHaveValue("Delivered practical field assistance.");
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(save).toHaveBeenCalledTimes(1);

    // Latest saved and local values are distinguishable before reconciliation.
    const conflictTable = screen.getByRole("table", { name: "Fields that changed on the server" });
    expect(within(conflictTable).getByText("Updated by the other reviewer.")).toBeInTheDocument();
    expect(within(conflictTable).getByText("Delivered practical field assistance.")).toBeInTheDocument();
    expect(within(conflictTable).getByText("No action selected")).toBeInTheDocument();

    // Keep the reviewer's notes and action; take nothing else from the server.
    await user.click(within(conflictTable).getAllByRole("radio", { name: "Mine" })[0]);
    await user.click(within(conflictTable).getAllByRole("radio", { name: "Mine" })[1]);
    await user.click(screen.getByRole("button", { name: "Apply these choices" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));

    // The retained changes submit against the latest version, not the old one.
    expect(save.mock.calls[1][0]).toMatchObject({
      expectedVersion: base.reviewVersion! + 2,
      notes: "Delivered practical field assistance.",
      actionTaken: "technical_assistance_provided",
    });
  });

  it("refreshes a conflict comparison when the parent report advances", async () => {
    const user = userEvent.setup();
    const versionTwo = {
      ...base,
      reviewVersion: base.reviewVersion! + 2,
      reviewNotes: "Version two notes.",
    };
    const versionThree = {
      ...base,
      reviewVersion: base.reviewVersion! + 3,
      reviewNotes: "Version three notes.",
    };
    const onRefresh = vi.fn().mockResolvedValue({ data: versionTwo });
    save.mockRejectedValueOnce(new ApiError("Conflict", { status: 409 }));
    const { rerender } = renderForm(base, onRefresh);
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    await screen.findByText("Version two notes.");

    await user.click(screen.getByRole("button", { name: "Reload and discard my changes" }));
    rerender(<MemoryRouter><ReviewDecisionForm report={versionThree} onRefresh={onRefresh} /></MemoryRouter>);
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(within(screen.getByRole("note", { name: "Previous review note" })).getByText("Version three notes.")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("");

    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await pickAdvisory(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    // Blank notes are not sent, so the saved note stays.
    expect(save.mock.calls[1][0]).toMatchObject({ expectedVersion: versionThree.reviewVersion });
    expect(save.mock.calls[1][0]).not.toHaveProperty("notes");
    expect(save.mock.calls[1][0]).not.toHaveProperty("clearNotes");
  });

  it("shows a failed comparison refresh and retries with an existing snapshot", async () => {
    const user = userEvent.setup();
    const versionTwo = { ...base, reviewVersion: base.reviewVersion! + 2, reviewNotes: "Version two notes." };
    const versionThree = { ...base, reviewVersion: base.reviewVersion! + 3, reviewNotes: "Version three notes." };
    let rejectRefresh!: (error: Error) => void;
    const onRefresh = vi.fn()
      .mockResolvedValueOnce({ data: versionTwo })
      .mockReturnValueOnce(new Promise((_resolve, reject) => { rejectRefresh = reject; }))
      .mockResolvedValueOnce({ data: versionThree });
    save.mockRejectedValueOnce(new ApiError("Conflict", { status: 409 }));
    const { rerender } = renderForm(base, onRefresh);
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    await screen.findByText("Version two notes.");

    rerender(<MemoryRouter><ReviewDecisionForm report={versionThree} onRefresh={onRefresh} /></MemoryRouter>);
    expect(await screen.findByText("Loading the latest version...")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply these choices" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reload and discard my changes" })).toBeDisabled();
    await act(async () => rejectRefresh(new Error("Offline")));
    expect(await screen.findByText(/The latest saved version could not be loaded/)).toBeInTheDocument();
    expect(screen.getByText("Version two notes.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply these choices" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reload and discard my changes" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Try loading the latest version again" }));
    expect(await screen.findByText("Version three notes.")).toBeInTheDocument();
    expect(screen.queryByText(/The latest saved version could not be loaded/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reload and discard my changes" }));
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(within(screen.getByRole("note", { name: "Previous review note" })).getByText("Version three notes.")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("reloads every field when the reviewer discards the draft after a conflict", async () => {
    const user = userEvent.setup();
    const latest = { ...base, reviewVersion: base.reviewVersion! + 3, reviewNotes: "Updated by the other reviewer." };
    const onRefresh = vi.fn().mockResolvedValue({ data: latest });
    save.mockRejectedValueOnce(new ApiError("Conflict", { status: 409 }));
    renderForm(base, onRefresh);
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));

    await user.click(await screen.findByRole("button", { name: "Reload and discard my changes" }));
    await user.click(screen.getByRole("button", { name: "Back" }));

    expect(within(screen.getByRole("note", { name: "Previous review note" })).getByText("Updated by the other reviewer.")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("");
    expect(screen.queryByRole("radio", { name: "Technical Assistance" })).not.toBeInTheDocument();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("discards the draft support sub-type and advisory when reloading the latest record", async () => {
    const user = userEvent.setup();
    const latest = {
      ...base,
      reviewVersion: base.reviewVersion! + 2,
      actionTaken: "technical_assistance_provided" as const,
      reviewNotes: "Theirs",
    };
    const onRefresh = vi.fn().mockResolvedValue({ data: latest });
    save.mockRejectedValueOnce(new ApiError("Conflict", { status: 409 }));
    renderForm(base, onRefresh);
    await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await pickAdvisory(user);
    await user.type(screen.getByRole("textbox"), "Mine");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));

    // The support sub-type is part of the action, so it is a visible difference.
    const conflictTable = await screen.findByRole("table", { name: "Fields that changed on the server" });
    expect(within(conflictTable).getByRole("rowheader", { name: "Next action" })).toBeInTheDocument();
    expect(within(conflictTable).getAllByText(/Technical Assistance/).length).toBeGreaterThan(0);
    expect(within(conflictTable).getAllByText(/Validated guidance/).length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "Reload and discard my changes" }));
    await user.click(screen.getByRole("button", { name: "Back" }));

    expect(screen.getByRole("radio", { name: "Technical Assistance" })).toBeChecked();
    expect(screen.queryByRole("radiogroup", { name: "Advisory to send" })).not.toBeInTheDocument();
    expect(within(screen.getByRole("note", { name: "Previous review note" })).getByText("Theirs")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("");

    await user.type(screen.getByRole("textbox"), "Follow-up technical guidance.");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save.mock.calls[1][0]).toMatchObject({
      expectedVersion: latest.reviewVersion,
      actionTaken: "technical_assistance_provided",
      notes: "Follow-up technical guidance.",
    });
    expect(save.mock.calls[1][0]).not.toHaveProperty("advisoryUuid");
  });

  it("starts a new review with blank notes while showing previous notes read-only and never auto-submitting them", async () => {
    const user = userEvent.setup();
    const previouslyReviewed = {
      ...base,
      reviewNotes: "Previous inspection note from last week.",
    };
    const { rerender } = renderForm(previouslyReviewed);

    // Background clean sibling update must not copy the server note into the editable draft.
    rerender(
      <MemoryRouter>
        <ReviewDecisionForm
          report={{
            ...previouslyReviewed,
            reviewVersion: previouslyReviewed.reviewVersion! + 1,
            reviewNotes: "Updated note from another reviewer.",
          }}
          onRefresh={vi.fn()}
        />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
    await user.click(screen.getByRole("button", { name: "Next" }));

    const previousBox = screen.getByRole("note", { name: "Previous review note" });
    expect(within(previousBox).getByText("Updated note from another reviewer.")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("");

    // Switching to Technical Assistance must NOT pass validation using the old note.
    await user.click(screen.getByRole("radio", { name: "Technical Assistance" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.queryByRole("button", { name: "Confirm decision" })).not.toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText("Meaningful Technical Assistance details are required.")).toBeInTheDocument();

    // Switching back to Advisory Guidance and confirming with blank notes keeps the prior note.
    await user.click(screen.getByRole("radio", { name: "Advisory Guidance" }));
    await pickAdvisory(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ actionTaken: "advisory_provided" }));
    expect(save.mock.calls[0][0]).not.toHaveProperty("notes");
  });

  // TD-1: clearing a saved note is its own explicit opt-in.
  it("sends clearNotes only when the reviewer ticks Clear note with the textarea blank", async () => {
    const user = userEvent.setup();
    renderForm({ ...base, reviewNotes: "Previous inspection note." });
    await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await pickAdvisory(user);
    await user.click(screen.getByRole("checkbox", { name: "Clear note" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Review notes: none (clears previous note)")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save.mock.calls[0][0]).toMatchObject({ clearNotes: true });
    expect(save.mock.calls[0][0]).not.toHaveProperty("notes");
  });

  it("hides Clear note once a new note is typed and sends the new note instead", async () => {
    const user = userEvent.setup();
    renderForm({ ...base, reviewNotes: "Previous inspection note." });
    await technical(user);
    expect(screen.queryByRole("checkbox", { name: "Clear note" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save.mock.calls[0][0]).toMatchObject({ notes: "Delivered practical field assistance." });
    expect(save.mock.calls[0][0]).not.toHaveProperty("clearNotes");
  });

  // INV-09: a closed case with a finished visit can still be reopened, with no inspector.
  it("reopens a closed case with a completed visit without assigning anyone or touching notes", async () => {
    const user = userEvent.setup();
    const closed = {
      ...base,
      reviewNotes: "Keep me.",
      lifecycle: { ...base.lifecycle!, caseState: "closed" as const, fieldValidationState: "completed" as const },
    };
    renderForm(closed);
    await user.click(screen.getByRole("button", { name: "Reopen case" }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0]).toEqual({ caseState: "open", expectedVersion: closed.reviewVersion });
  });

  it("does not offer Reopen case on an open case", () => {
    renderForm(base);
    expect(screen.queryByRole("button", { name: "Reopen case" })).not.toBeInTheDocument();
  });

  // Which side keeps each field must survive a trip back to the draft.
  it("keeps the reconciliation choices across step navigation", async () => {
    const user = userEvent.setup();
    const latest = { ...base, reviewVersion: base.reviewVersion! + 2, reviewNotes: "Updated by the other reviewer." };
    const onRefresh = vi.fn().mockResolvedValue({ data: latest });
    save.mockRejectedValueOnce(new ApiError("Conflict", { status: 409 }));
    renderForm(base, onRefresh);
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));

    const table = await screen.findByRole("table", { name: "Fields that changed on the server" });
    const notesRow = within(table).getByRole("row", { name: /Review notes/i });
    await user.click(within(notesRow).getByRole("radio", { name: "Mine" }));
    expect(within(notesRow).getByRole("radio", { name: "Mine" })).toBeChecked();

    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Next" }));

    const restored = within(await screen.findByRole("table", { name: "Fields that changed on the server" }))
      .getByRole("row", { name: /Review notes/i });
    expect(within(restored).getByRole("radio", { name: "Mine" })).toBeChecked();
  });

  it("treats a failed comparison read as a failed read, never as the latest saved record", async () => {
    const user = userEvent.setup();
    // TanStack refetch() resolves with the cached record when the read fails.
    const onRefresh = vi.fn().mockResolvedValue({ data: base, isError: true });
    save.mockRejectedValueOnce(new ApiError("Conflict", { status: 409 }));
    renderForm(base, onRefresh);
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));

    expect(await screen.findByText(/The latest saved version could not be loaded/)).toBeInTheDocument();
    expect(screen.queryByText(/already matches the latest saved values/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm decision" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Try loading the latest version again" }));
    expect(onRefresh).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("keeps a stale draft blocked even when its notes are edited", async () => {
    const user = userEvent.setup();
    save.mockRejectedValueOnce(new ApiError("Conflict", { status: 409 }));
    renderForm();
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(await screen.findByText(/Another reviewer saved this report/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.type(screen.getByRole("textbox"), " More context.");
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("button", { name: "Confirm decision" })).toBeDisabled();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("preserves Closed for both support types and does not offer a silent reopen", async () => {
    const user = userEvent.setup();
    const closed = { ...base, lifecycle: { ...base.lifecycle!, caseState: "closed" as const } };
    const { unmount } = renderForm(closed);
    await technical(user);
    expect(screen.queryByRole("checkbox", { name: "Reopen this case" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(within(screen.getByRole("region", { name: "Review Summary" })).getByText(/the case stays closed/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save.mock.calls[0][0]).not.toHaveProperty("caseState");
    unmount();
    renderForm(closed);
    await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await pickAdvisory(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save.mock.calls[1][0]).not.toHaveProperty("caseState");
    expect(save.mock.calls[1][0]).toMatchObject({ actionTaken: "advisory_provided", advisoryUuid: advisory.uuid });
  });

  it("rejects whitespace-only assistance and unable-to-verify notes", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("radio", { name: "Technical Assistance" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "   \n\t" } });
    expect(screen.queryByText("Meaningful Technical Assistance details are required.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.queryByRole("button", { name: "Confirm decision" })).not.toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText("Meaningful Technical Assistance details are required.")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Verification Outcome"), "unable_to_verify");
    expect(screen.getByText("Meaningful Technical Assistance details are required.")).toBeInTheDocument();
    expect(screen.queryByText(/Add a note explaining why/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText(/Add a note explaining why/)).toBeInTheDocument();
  });

  // Every error from the failed save stays visible on its step until that error itself is resolved.
  it("keeps each failed-save error until the error itself is resolved", async () => {
    const user = userEvent.setup();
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
    const user = userEvent.setup();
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
    const user = userEvent.setup();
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
    const user = userEvent.setup();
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
    const user = userEvent.setup();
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
    const user = userEvent.setup();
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
    const user = userEvent.setup();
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

  it("shows one decision sentence and keeps review notes verbatim in a separate quote", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await pickAdvisory(user);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "First line.\n  Indented second line." },
    });
    await user.click(screen.getByRole("button", { name: "Next" }));

    const summary = screen.getByRole("region", { name: "Review Summary" });
    const sentence = summary.querySelector("p.review-consequence");
    expect(sentence).toHaveTextContent(/Provide Advisory or Assistance.*Validated guidance.*Staff finding:.*AI Possible Condition/);
    expect(sentence?.textContent?.match(/[.!?]/g)).toEqual(["."]);
    expect(within(summary).getByText("Review notes")).toBeInTheDocument();
    expect(within(summary).getByRole("blockquote").textContent).toBe("First line.\n  Indented second line.");
  });

  // Next flags only the step in front of the reviewer; moving on must not reveal other steps' errors.
  it("holds validation feedback to the step that blocked Next", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Choose what should happen next.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Choose Action" })).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();

    await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.queryByText("Choose what should happen next.")).not.toBeInTheDocument();
    expect(screen.queryByText("Pick an advisory to send.")).not.toBeInTheDocument();
  });

  // A field-validation action always saves Not Determined, so the summary must say so too.
  it("states the verification outcome that confirmation will send", async () => {
    const user = userEvent.setup();
    const latest = {
      ...base,
      reviewVersion: base.reviewVersion! + 5,
      actionTaken: "referred_for_expert_validation" as const,
      lifecycle: { ...base.lifecycle!, verificationOutcome: "verified" as const },
    };
    const onRefresh = vi.fn().mockResolvedValue({ data: latest });
    save.mockRejectedValueOnce(new ApiError("Conflict", { status: 409 }));
    renderForm(base, onRefresh);
    await user.click(screen.getByRole("radio", { name: "Send someone" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.selectOptions(screen.getByLabelText("Field Inspector assignee"), "inspector-1");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    await user.click(await screen.findByRole("button", { name: "Reload and discard my changes" }));

    const summary = screen.getByRole("region", { name: "Review Summary" });
    expect(summary).toHaveTextContent(/not determined/i);
    expect(summary).not.toHaveTextContent(/verified/i);

    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByLabelText("Verification Outcome")).toHaveValue("not_determined");
    await user.selectOptions(screen.getByLabelText("Field Inspector assignee"), "inspector-1");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save.mock.calls[1][0]).toMatchObject({
      expectedVersion: latest.reviewVersion,
      verificationOutcome: "not_determined",
      caseState: "open",
      fieldValidationState: "assigned",
      fieldValidationAssigneeUuid: "inspector-1",
    });
  });

  it("keeps conflict verification aligned with the effective field-validation outcome", async () => {
    const user = userEvent.setup();
    const firstLatest = {
      ...base,
      reviewVersion: base.reviewVersion! + 5,
      actionTaken: "advisory_provided" as const,
      lifecycle: { ...base.lifecycle!, verificationOutcome: "verified" as const },
    };
    const secondLatest = {
      ...base,
      reviewVersion: base.reviewVersion! + 6,
      actionTaken: "referred_for_expert_validation" as const,
      reviewNotes: "Updated again by another reviewer.",
      lifecycle: { ...base.lifecycle!, verificationOutcome: "not_determined" as const },
    };
    const onRefresh = vi.fn()
      .mockResolvedValueOnce({ data: firstLatest })
      .mockResolvedValueOnce({ data: secondLatest });
    save.mockRejectedValueOnce(new ApiError("Conflict", { status: 409 }))
      .mockRejectedValueOnce(new ApiError("Conflict", { status: 409 }));
    renderForm(base, onRefresh);
    await user.click(screen.getByRole("radio", { name: "Send someone" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.selectOptions(screen.getByLabelText("Field Inspector assignee"), "inspector-1");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));

    const firstTable = await screen.findByRole("table", { name: "Fields that changed on the server" });
    await user.click(within(within(firstTable).getByRole("row", { name: /Next action/i })).getByRole("radio", { name: "Mine" }));
    await user.click(within(within(firstTable).getByRole("row", { name: /Verification Outcome/i })).getByRole("radio", { name: "Latest" }));
    await user.click(within(within(firstTable).getByRole("row", { name: /Field Inspector/i })).getByRole("radio", { name: "Mine" }));
    await user.click(screen.getByRole("button", { name: "Apply these choices" }));
    expect(screen.getByRole("region", { name: "Review Summary" })).toHaveTextContent(/not determined/i);

    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    const secondTable = await screen.findByRole("table", { name: "Fields that changed on the server" });
    expect(within(secondTable).queryByRole("row", { name: /Verification Outcome/i })).not.toBeInTheDocument();
    expect(within(secondTable).getByRole("row", { name: /Review notes/i })).toBeInTheDocument();
  });

  // Conflict resolution can land the saved closure choice on the review screen with
  // its confirmation unticked; a failed confirmation must expose that field.
  it("routes a failed confirmation back to the step that holds the invalid choice", async () => {
    const user = userEvent.setup();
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
    const user = userEvent.setup();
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
    const user = userEvent.setup();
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
    const user = userEvent.setup();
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
    const user = userEvent.setup();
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

describe("online-only review writes", () => {
  it("refuses to confirm an offline review and never claims a saved draft", async () => {
    const user = userEvent.setup();
    const online = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    renderForm();

    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(screen.getByText(/CaneGuard is offline/)).toBeInTheDocument();
    expect(screen.getByText(/not queued to send later/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm decision" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.queryByText(/Review confirmed/)).not.toBeInTheDocument();
    online.mockRestore();
  });

  it("asks the reviewer to check the latest evidence after reconnecting", async () => {
    const online = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
    const user = userEvent.setup();
    renderForm();

    await technical(user);
    online.mockReturnValue(false);
    act(() => { window.dispatchEvent(new Event("offline")); });
    online.mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event("online")); });
    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(screen.getByText(/You are back online/)).toBeInTheDocument();
    expect(screen.getByText(/nothing was sent while you were offline/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm decision" })).toBeEnabled();
    online.mockRestore();
  });
});

describe("Confirmation before saving", () => {
  // Proposal (CR1): proves a confirmation always precedes a saved decision; steps 1-2 cannot save, even by form submission.
  it("never saves from the Choose or Details step, even when the form is submitted directly", async () => {
    const user = userEvent.setup();
    renderForm();
    const form = screen.getByRole("form", { name: "Report Evidence Review" });
    expect(screen.getByRole("listitem", { current: "step" })).toHaveTextContent("Choose");
    expect(screen.queryByRole("button", { name: "Confirm decision" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
    fireEvent.submit(form);
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("listitem", { current: "step" })).toHaveTextContent("Details");
    expect(screen.queryByRole("button", { name: "Confirm decision" })).not.toBeInTheDocument();
    await pickAdvisory(user);
    await user.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.submit(form);
    expect(save).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.submit(form);
    expect(save).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("listitem", { current: "step" })).toHaveTextContent("Confirm");
    expect(save).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save).toHaveBeenCalledTimes(1);
  });

  // Proposal (CR3): proves a finalizing decision is never saved without the evidence tick, even by form submission.
  it("keeps a closing decision unsaved until the evidence tick is ticked", async () => {
    const user = userEvent.setup();
    renderForm();
    const form = screen.getByRole("form", { name: "Report Evidence Review" });
    await user.click(screen.getByRole("radio", { name: "No Further Action" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("button", { name: "Confirm decision" })).toBeDisabled();
    fireEvent.submit(form);
    expect(save).not.toHaveBeenCalled();
    await user.click(screen.getByRole("checkbox", { name: "I've checked the evidence. Close this case." }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0]).toMatchObject({ actionTaken: "no_further_action_required", caseState: "closed" });
  });

  // Proposal (CR2): proves the confirmation step shows the answers and lets the reviewer change each one before anything is saved.
  it("lists the answers on the Confirm step with a Change link that returns to the right step", async () => {
    const user = userEvent.setup();
    renderForm();
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    const list = screen.getByRole("list", { name: "Check your answers" });
    expect(within(list).getByText("Provide Advisory or Assistance")).toBeInTheDocument();
    expect(within(list).getByText("Technical Assistance")).toBeInTheDocument();
    expect(within(list).getByText("Delivered practical field assistance.")).toBeInTheDocument();
    await user.click(within(list).getByRole("button", { name: "Change action" }));
    expect(screen.getByRole("radio", { name: "Provide Advisory or Assistance" })).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(within(screen.getByRole("list", { name: "Check your answers" })).getByRole("button", { name: "Change review notes" }));
    expect(screen.getByRole("textbox", { name: /Review notes|Technical Assistance details/ })).toHaveValue("Delivered practical field assistance.");
    expect(save).not.toHaveBeenCalled();
  });

  // Proposal (CR4): proves the receipt after a confirmed save names the case and the result, and leaves moving on to the reviewer.
  it("names the case and the result after saving and does not move on by itself", async () => {
    const user = userEvent.setup();
    renderForm();
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    const receipt = await screen.findByText(`${base.referenceCode} — Review confirmed.`);
    expect(receipt.parentElement).toHaveTextContent(/Saved: Provide Advisory or Assistance\. The case is now/);
    expect(screen.getByRole("button", { name: "Review Next Case" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Cases" })).toBeInTheDocument();
  });
});

describe("Open and Close state", () => {
  it("states whether the case is open or closed now and what saving will make it", async () => {
    const user = userEvent.setup();
    renderForm();
    const line = screen.getByTestId("case-state-line");
    expect(line).toHaveTextContent("This case is Open. Choose what happens next.");
    await user.click(screen.getByRole("radio", { name: "No Further Action" }));
    expect(line).toHaveTextContent("This case is Open. After you save it will be Closed.");
  });
});
