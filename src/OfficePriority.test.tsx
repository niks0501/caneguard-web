import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { queryClient } from "./app/queryClient";
import { mockReportStore } from "./data/mock/mockReportStore";

vi.stubEnv("VITE_DATA_SOURCE", "mock");
const [{ AppProviders }, { default: App }] = await Promise.all([
  import("./app/AppProviders"), import("./App"), import("./pages/CaseReviewPage"),
]);
const original = { ...mockReportStore[0] };
afterEach(() => {
  queryClient.clear();
  mockReportStore[0] = { ...original };
});
afterAll(() => { vi.unstubAllEnvs(); });

async function openCase() {
  const user = userEvent.setup({ delay: null });
  window.history.pushState({}, "", `/reports/${original.uuid}`);
  render(<AppProviders><App /></AppProviders>);
  await screen.findByRole("heading", { name: "CG-2026-0718" });
  const guide = screen.queryByRole("dialog", { name: "Start with the photo and symptoms" });
  if (guide) await user.click(within(guide).getByRole("button", { name: "Skip" }));
  return user;
}

// Office priority must be a separate keyboard action, not a review save or a new queue.
it("marks and clears with reasons without leaving the case, and shows both history events", async () => {
  const user = await openCase();
  for (const [name, reason] of [["Mark priority", "Check access before harvest."], ["Clear priority", "Access confirmed."]]) {
    const button = await screen.findByRole("button", { name });
    button.focus();
    await user.keyboard("{Enter}");
    const dialog = within(await screen.findByRole("dialog", { name }));
    const field = dialog.getByRole("textbox", { name: "Reason for this change" });
    expect(field).toHaveFocus();
    await user.paste("   ");
    expect(dialog.getByRole("button", { name: "Confirm change" })).toBeDisabled();
    await user.paste(reason);
    await user.keyboard("{Tab}{Enter}");
    expect(await screen.findByText(name === "Mark priority" ? "Priority marked." : "Priority cleared.")).toBeInTheDocument();
  }
  await user.click(screen.getByRole("tab", { name: /History/ }));
  await user.click(screen.getByRole("button", { name: "Priority (2)" }));
  expect(screen.getAllByRole("button", { name: /View Priority details/ })).toHaveLength(2);
  expect(window.location.pathname).toBe(`/reports/${original.uuid}`);
});

const note = "Showed the inspector where to check the affected plants.";
async function draftAndMark() {
  const user = await openCase();
  await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("radio", { name: "Technical Assistance" }));
  await user.click(screen.getByRole("textbox", { name: /Technical Assistance details/ }));
  await user.paste(note);
  await user.click(screen.getByRole("button", { name: "Mark priority" }));
  await user.paste("Inspect before harvest.");
  return user;
}

it("saves a dirty review after its own priority change without a false version conflict", async () => {
  const user = await draftAndMark();
  await user.click(screen.getByRole("button", { name: "Confirm change" }));
  await screen.findByRole("button", { name: "Clear priority" });
  expect(screen.getByDisplayValue(note)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Confirm decision" }));
  expect(await screen.findByText(/Review confirmed\./)).toBeInTheDocument();
  expect(mockReportStore[0]).toMatchObject({ priority: true, reviewNotes: note });
});

it.each([409, 423])("keeps the review draft and refreshes after priority conflict %i", async (status) => {
  const user = await draftAndMark();
  const current = mockReportStore[0];
  // A second reviewer saves or claims the case while the reason dialog is open.
  mockReportStore[0] = status === 409
    ? { ...current, reviewVersion: (current.reviewVersion ?? 0) + 1, priority: true }
    : { ...current, reviewClaim: {
      heldByMe: false, claimedBy: { uuid: "other", name: "Ana Reyes" },
      claimedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60000).toISOString(),
    } };
  await user.click(screen.getByRole("button", { name: "Confirm change" }));
  const dialog = within(screen.getByRole("dialog", { name: "Mark priority" }));
  expect(await dialog.findByRole("alert")).toHaveTextContent(status === 409 ? /case changed/i : /another reviewer holds/i);
  expect(dialog.getByRole("textbox")).toHaveValue("Inspect before harvest.");
  await user.click(dialog.getByRole("button", { name: "Return to case" }));
  expect(screen.getByDisplayValue(note)).toBeInTheDocument();
  if (status === 409) expect(screen.getByRole("button", { name: "Clear priority" })).toBeEnabled();
  else expect(screen.getByRole("button", { name: "Mark priority" })).toBeDisabled();
});
