// Intent: a reviewer can deselect the chosen next action before submitting, and the dependent
// fields and validation stay consistent.
import { render, screen } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/ApiError";
import { mapReportDetail } from "../../data/api/mappers/report.mapper";
import { reportDetailResponseSchema } from "../../data/api/schemas/report.schema";
import type { DiseaseReport } from "../../domain/report.types";
import { useFieldReporters } from "../../hooks/useFieldReporters";
import { useAdvisories, useUpdateReportReview } from "../../hooks/useReports";
import { reportDetailDto } from "../../test/fixtures";
import { UnsavedWorkContext } from "../ui/unsavedWorkContext";
import { ReviewDecisionForm } from "./ReviewDecisionForm";

vi.mock("../../hooks/useReports", () => ({ useAdvisories: vi.fn(), useUpdateReportReview: vi.fn() }));
vi.mock("../../hooks/useFieldReporters", () => ({ useFieldReporters: vi.fn() }));

const base = mapReportDetail(reportDetailResponseSchema.parse({ data: reportDetailDto }).data);
const save = vi.fn();
let error: ApiError | null = null;
let isPending = false;
let unsavedDrafts = 0;
const registerDraft = () => {
  unsavedDrafts += 1;
  return () => { unsavedDrafts -= 1; };
};

function form(report: DiseaseReport, { locked = false, onRefresh = vi.fn() } = {}) {
  return <UnsavedWorkContext.Provider value={registerDraft}>
    <MemoryRouter><ReviewDecisionForm report={report} onRefresh={onRefresh} locked={locked} /></MemoryRouter>
  </UnsavedWorkContext.Provider>;
}

const radio = (name: string) => screen.getByRole("radio", { name });
const button = (name: string) => screen.getByRole("button", { name });
const clearLink = () => screen.queryByRole("button", { name: "Clear selection" });

async function press(user: UserEvent, ...names: string[]) {
  for (const name of names) await user.click(button(name));
}

beforeEach(() => {
  error = null;
  isPending = false;
  unsavedDrafts = 0;
  save.mockReset();
  vi.mocked(useUpdateReportReview).mockImplementation(() => ({
    mutateAsync: save, reset: () => { error = null; }, error, isError: !!error, isPending,
  }) as unknown as ReturnType<typeof useUpdateReportReview>);
  vi.mocked(useAdvisories).mockReturnValue({ data: [], isError: false } as unknown as ReturnType<typeof useAdvisories>);
  vi.mocked(useFieldReporters).mockReturnValue({ data: [{ uuid: "inspector-1", name: "Inspector" }], isError: false } as unknown as ReturnType<typeof useFieldReporters>);
});

describe("Clearing the chosen case review action", () => {
  it("returns step 1 to nothing chosen, and Next asks for an action again", async () => {
    const user = userEvent.setup({ delay: null });
    render(form(base));
    expect(clearLink()).not.toBeInTheDocument();

    await user.click(radio("No Further Action"));
    await press(user, "Clear selection");

    for (const name of ["Send someone", "Provide Advisory or Assistance", "No Further Action"]) expect(radio(name)).not.toBeChecked();
    expect(clearLink()).not.toBeInTheDocument();
    expect(screen.queryByText(/You chose/)).not.toBeInTheDocument();
    expect(screen.getByTestId("case-state-line")).toHaveTextContent("Choose what happens next.");
    await press(user, "Next");
    expect(screen.getByRole("alert")).toHaveTextContent("Choose what should happen next.");
  });

  it("works from the keyboard and moves focus to the first action", async () => {
    const user = userEvent.setup({ delay: null });
    render(form(base));
    await user.click(radio("No Further Action"));

    button("Clear selection").focus();
    await user.keyboard("{Enter}");

    expect(radio("Send someone")).toHaveFocus();
    expect(radio("Send someone")).not.toBeChecked();
  });

  it("clears a picked action that another reviewer's save has since disabled", async () => {
    const user = userEvent.setup({ delay: null });
    const { rerender } = render(form(base));
    await user.click(radio("Send someone"));
    rerender(form({ ...base, reviewVersion: base.reviewVersion! + 1, lifecycle: { ...base.lifecycle!, fieldValidationState: "assigned" } }));
    expect(radio("Send someone")).toBeDisabled();

    await press(user, "Clear selection");

    expect(radio("Send someone")).not.toBeChecked();
    expect(radio("Provide Advisory or Assistance")).toHaveFocus();
  });

  it("is unavailable while the decision is saving", async () => {
    const user = userEvent.setup({ delay: null });
    const { rerender } = render(form(base));
    await user.click(radio("No Further Action"));

    isPending = true;
    rerender(form(base));

    expect(button("Clear selection")).toBeDisabled();
  });

  it("is inert while another reviewer holds the case", async () => {
    const user = userEvent.setup({ delay: null });
    const { rerender } = render(form(base));
    await user.click(radio("No Further Action"));

    rerender(form(base, { locked: true }));

    expect(button("Clear selection").closest("[inert]")).not.toBeNull();
  });

  it("unticks the close confirmation", async () => {
    const user = userEvent.setup({ delay: null });
    render(form(base));
    await user.click(radio("No Further Action"));
    await press(user, "Next", "Next");
    await user.click(screen.getByRole("checkbox", { name: /Close this case/ }));
    await press(user, "Back", "Back", "Clear selection");

    await user.click(radio("No Further Action"));
    await press(user, "Next", "Next");

    expect(screen.getByRole("checkbox", { name: /Close this case/ })).not.toBeChecked();
  });

  it("unticks the reopen confirmation", async () => {
    const user = userEvent.setup({ delay: null });
    render(form({ ...base, lifecycle: { ...base.lifecycle!, caseState: "closed" } }));
    await user.click(radio("Send someone"));
    await press(user, "Next");
    await user.click(screen.getByRole("checkbox", { name: "Reopen this case" }));
    await press(user, "Back", "Clear selection");

    await user.click(radio("Send someone"));
    await press(user, "Next");

    expect(screen.getByRole("checkbox", { name: "Reopen this case" })).not.toBeChecked();
  });

  it("drops the error from an earlier failed save", async () => {
    const user = userEvent.setup({ delay: null });
    save.mockImplementation(async () => {
      error = new ApiError("Slow down", { status: 429 });
      throw error;
    });
    render(form(base));
    await user.click(radio("No Further Action"));
    await press(user, "Next", "Next");
    await user.click(screen.getByRole("checkbox", { name: /Close this case/ }));
    await press(user, "Confirm decision", "Back", "Back", "Clear selection");

    await user.click(radio("No Further Action"));
    await press(user, "Next", "Next");

    expect(screen.queryByText(/Too many review attempts/)).not.toBeInTheDocument();
  });

  it("brings back the Verification Outcome that Send someone had replaced", async () => {
    const user = userEvent.setup({ delay: null });
    render(form({ ...base, authorityClassifiedCondition: "rust", lifecycle: { ...base.lifecycle!, verificationOutcome: "verified" } }));
    const outcome = () => screen.getByRole("combobox", { name: "Verification Outcome" });
    await user.click(radio("Send someone"));
    await press(user, "Next");
    expect(outcome()).toHaveValue("not_determined");
    await press(user, "Back", "Clear selection");

    await user.click(radio("No Further Action"));
    await press(user, "Next");

    expect(outcome()).toHaveValue("verified");
  });

  it("keeps the answers given under the cleared action", async () => {
    const user = userEvent.setup({ delay: null });
    render(form(base));
    await user.click(radio("Send someone"));
    await press(user, "Next");
    await user.selectOptions(screen.getByRole("combobox", { name: "Field Inspector assignee" }), "inspector-1");
    await press(user, "Back", "Clear selection");
    expect(unsavedDrafts).toBe(1);

    await user.click(radio("Send someone"));
    await press(user, "Next");

    expect(screen.getByRole("combobox", { name: "Field Inspector assignee" })).toHaveValue("inspector-1");
  });

  it("raises no unsaved-work warning once nothing differs from how the form opened", async () => {
    const user = userEvent.setup({ delay: null });
    render(form(base));
    await user.click(radio("No Further Action"));
    expect(unsavedDrafts).toBe(1);

    await press(user, "Clear selection");

    expect(unsavedDrafts).toBe(0);
  });

  it("keeps the draft held while a save conflict is unresolved", async () => {
    const user = userEvent.setup({ delay: null });
    save.mockRejectedValue(new ApiError("Conflict", { status: 409 }));
    const latest = { ...base, reviewVersion: base.reviewVersion! + 1 };
    render(form(base, { onRefresh: vi.fn().mockResolvedValue({ data: latest }) }));
    await user.click(radio("No Further Action"));
    await press(user, "Next", "Next");
    await user.click(screen.getByRole("checkbox", { name: /Close this case/ }));
    await press(user, "Confirm decision", "Back", "Back");

    await press(user, "Clear selection");

    expect(unsavedDrafts).toBe(1);
  });
});
