import { fireEvent, render, screen, within } from "@testing-library/react";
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

describe("Progressive review resilience", () => {
  it("starts a new review with blank notes while showing previous notes read-only and never auto-submitting them", async () => {
    const user = userEvent.setup({ delay: null });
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

    await user.click(screen.getByRole("button", { name: "View previous note" }));
    const previousBox = screen.getByRole("note", { name: "Previous review note" });
    expect(within(previousBox).getByText("Updated note from another reviewer.")).toBeVisible();
    await user.click(within(screen.getByRole("dialog", { name: "Previous review note" })).getByRole("button", { name: "Close" }));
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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

  it("preserves Closed for both support types and does not offer a silent reopen", async () => {
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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

  it("shows one decision sentence and keeps review notes verbatim in a separate quote", async () => {
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
});
