import { act, render, screen, within } from "@testing-library/react";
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
  it("holds the draft's expectedVersion across background refreshes", async () => {
    const user = userEvent.setup({ delay: null });
    const { rerender } = renderForm();
    await technical(user);
    rerender(<MemoryRouter><ReviewDecisionForm report={{ ...base, reviewVersion: base.reviewVersion! + 7 }} onRefresh={vi.fn()} /></MemoryRouter>);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: base.reviewVersion }));
  });

  it("follows a sibling save when the decision draft is still clean", async () => {
    const user = userEvent.setup({ delay: null });
    const { rerender } = renderForm();
    rerender(<MemoryRouter><ReviewDecisionForm report={{ ...base, reviewVersion: base.reviewVersion! + 1 }} onRefresh={vi.fn()} /></MemoryRouter>);
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: base.reviewVersion! + 1 }));
  });

  it("reconciles a stale draft field by field and never refreshes only the version", async () => {
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    await user.click(screen.getByRole("button", { name: "View previous note" }));
    expect(within(screen.getByRole("note", { name: "Previous review note" })).getByText("Version three notes.")).toBeVisible();
    await user.click(within(screen.getByRole("dialog", { name: "Previous review note" })).getByRole("button", { name: "Close" }));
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
    const user = userEvent.setup({ delay: null });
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
    await user.click(screen.getByRole("button", { name: "View previous note" }));
    expect(within(screen.getByRole("note", { name: "Previous review note" })).getByText("Version three notes.")).toBeVisible();
    await user.click(within(screen.getByRole("dialog", { name: "Previous review note" })).getByRole("button", { name: "Close" }));
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("reloads every field when the reviewer discards the draft after a conflict", async () => {
    const user = userEvent.setup({ delay: null });
    const latest = { ...base, reviewVersion: base.reviewVersion! + 3, reviewNotes: "Updated by the other reviewer." };
    const onRefresh = vi.fn().mockResolvedValue({ data: latest });
    save.mockRejectedValueOnce(new ApiError("Conflict", { status: 409 }));
    renderForm(base, onRefresh);
    await technical(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));

    await user.click(await screen.findByRole("button", { name: "Reload and discard my changes" }));
    await user.click(screen.getByRole("button", { name: "Back" }));

    await user.click(screen.getByRole("button", { name: "View previous note" }));
    expect(within(screen.getByRole("note", { name: "Previous review note" })).getByText("Updated by the other reviewer.")).toBeVisible();
    await user.click(within(screen.getByRole("dialog", { name: "Previous review note" })).getByRole("button", { name: "Close" }));
    expect(screen.getByRole("textbox")).toHaveValue("");
    expect(screen.queryByRole("radio", { name: "Technical Assistance" })).not.toBeInTheDocument();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("discards the draft support sub-type and advisory when reloading the latest record", async () => {
    const user = userEvent.setup({ delay: null });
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
    await user.click(screen.getByRole("button", { name: "View previous note" }));
    expect(within(screen.getByRole("note", { name: "Previous review note" })).getByText("Theirs")).toBeVisible();
    await user.click(within(screen.getByRole("dialog", { name: "Previous review note" })).getByRole("button", { name: "Close" }));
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

  // Which side keeps each field must survive a trip back to the draft.
  it("keeps the reconciliation choices across step navigation", async () => {
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
});
