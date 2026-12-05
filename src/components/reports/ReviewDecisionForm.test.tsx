import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/ApiError";
import { mapReportDetail } from "../../data/api/mappers/report.mapper";
import { reportDetailResponseSchema } from "../../data/api/schemas/report.schema";
import { reportDetailDto } from "../../test/fixtures";
import { useAdvisories, useUpdateReportReview } from "../../hooks/useReports";
import { useFieldReporters } from "../../hooks/useFieldReporters";
import { reportsRepository } from "../../services/reports.service";
import { ReviewDecisionForm } from "./ReviewDecisionForm";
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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

  it("guards a second immediate submit even before mutation state rerenders", async () => {
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
});

describe("online-only review writes", () => {
  it("refuses to confirm an offline review and never claims a saved draft", async () => {
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
    renderForm();
    const line = screen.getByTestId("case-state-line");
    expect(line).toHaveTextContent("This case is Open. Choose what happens next.");
    await user.click(screen.getByRole("radio", { name: "No Further Action" }));
    expect(line).toHaveTextContent("This case is Open. After you save it will be Closed.");
  });
});
