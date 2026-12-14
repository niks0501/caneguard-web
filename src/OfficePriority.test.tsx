import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, expect, it, vi } from "vitest";

vi.stubEnv("VITE_DATA_SOURCE", "mock");
const [{ AppProviders }, { default: App }] = await Promise.all([
  import("./app/AppProviders"), import("./App"), import("./pages/CaseReviewPage"),
]);
afterAll(() => { vi.unstubAllEnvs(); });

// Office priority must be a separate keyboard action, not a review save or a new queue.
it("marks and clears with reasons without leaving the case, and shows both history events", async () => {
  const user = userEvent.setup({ delay: null });
  window.history.pushState({}, "", "/reports/00000000-0000-4000-8000-000000000001");
  render(<AppProviders><App /></AppProviders>);
  await screen.findByRole("heading", { name: "CG-2026-0718" });
  const guide = screen.queryByRole("dialog", { name: "Start with the photo and symptoms" });
  if (guide) await user.click(within(guide).getByRole("button", { name: "Skip" }));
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
  expect(window.location.pathname).toBe("/reports/00000000-0000-4000-8000-000000000001");
});
