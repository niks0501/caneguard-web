import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../app/queryClient";
import { useReport } from "../../hooks/useReports";
import { FarmerOnCasePanel } from "./FarmerOnCasePanel";

vi.mock("../../services/reports.service", async () => {
  const { MockReportsRepository } = await import("../../data/mock/MockReportsRepository");
  return { reportsRepository: new MockReportsRepository() };
});

// 000...01: Balaytigui, typed "Roberto Mendoza". 000...03 gets a different farmer per test.
const CASE_ID = "00000000-0000-4000-8000-000000000001";

function Harness({ id = CASE_ID }: { id?: string }) {
  const report = useReport(id);
  return report.data ? <FarmerOnCasePanel report={report.data} /> : <p>Loading</p>;
}

function renderPanel(id?: string) {
  const client = createQueryClient();
  return render(
    <QueryClientProvider client={client}>
      <Harness id={id} />
    </QueryClientProvider>,
  );
}

async function openLinkDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: /link (a|another) Farmer account/i }));
  return screen.findByRole("dialog", { name: "Link a Farmer account" });
}

describe("FarmerOnCasePanel", () => {
  beforeEach(() => vi.useRealTimers());
  afterEach(() => vi.useRealTimers());

  it("shows the typed name and an explicit empty state", async () => {
    renderPanel();

    expect(await screen.findByRole("heading", { name: "Planter & Farmer account" })).toBeInTheDocument();
    expect(screen.getByText("Roberto Mendoza")).toBeInTheDocument();
    expect(screen.getByText("No Farmer account linked")).toBeInTheDocument();
  });

  it("ranks suggestions, requires a confirm step, warns on a barangay mismatch and then links", async () => {
    const user = userEvent.setup();
    renderPanel();
    const dialog = await openLinkDialog(user);

    const suggestions = await within(dialog).findByRole("list", { name: "Possible matches" });
    const names = within(suggestions).getAllByRole("button").map((button) => button.textContent);
    expect(names[0]).toContain("Roberto Mendoza");
    expect(names[0]).toContain("Same barangay");
    expect(names.join(" ")).not.toContain("Disabled");

    await user.click(within(suggestions).getAllByRole("button")[1]);

    const confirm = await screen.findByRole("dialog", { name: "Confirm link" });
    expect(confirm).toHaveTextContent("They will receive advisory and review notifications for this case.");
    expect(within(confirm).getByRole("status")).toHaveTextContent(/home barangay is Bucana, not Balaytigui/);
    expect(screen.queryByRole("list", { name: "Linked Farmer accounts" })).not.toBeInTheDocument();

    await user.click(within(confirm).getByRole("button", { name: "Back" }));
    await user.click(within(await screen.findByRole("list", { name: "Possible matches" })).getAllByRole("button")[0]);
    await user.click(within(await screen.findByRole("dialog", { name: "Confirm link" })).getByRole("button", { name: "Link Farmer account" }));

    const list = await screen.findByRole("list", { name: "Linked Farmer accounts" });
    expect(within(list).getByText("Roberto Mendoza")).toBeInTheDocument();
    expect(within(list).getByText("Balaytigui · r***@example.test")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Roberto Mendoza was linked.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Link another Farmer account" })).toHaveFocus();
  });

  it("asks for three letters before searching and never offers a linked farmer again", async () => {
    const user = userEvent.setup();
    renderPanel();
    const dialog = await openLinkDialog(user);

    await user.type(within(dialog).getByRole("searchbox"), "ro");
    expect(within(dialog).getByText("Type at least 3 letters to search.")).toBeInTheDocument();

    await user.type(within(dialog).getByRole("searchbox"), "b");
    const results = await within(dialog).findByRole("list", { name: "Search results" });
    const linked = within(results).getByRole("button", { name: /Roberto Mendoza.*Already linked/ });
    expect(linked).toBeDisabled();
  });

  it("returns focus to the Link button after Escape closes the dialog", async () => {
    const user = userEvent.setup();
    renderPanel();
    const trigger = await screen.findByRole("button", { name: "Link another Farmer account" });
    await user.click(trigger);
    await screen.findByRole("dialog", { name: "Link a Farmer account" });

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it("needs a reason to unlink, then offers Undo that restores the same link", async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.click(await screen.findByRole("button", { name: "Unlink Roberto Mendoza" }));
    const dialog = await screen.findByRole("dialog", { name: "Unlink Roberto Mendoza?" });
    const submit = within(dialog).getByRole("button", { name: "Unlink Farmer account" });
    expect(submit).toBeDisabled();
    expect(within(dialog).getByRole("textbox", { name: /Reason/ })).toHaveFocus();

    await user.type(within(dialog).getByRole("textbox", { name: /Reason/ }), "Wrong person");
    await user.click(submit);

    await waitFor(() => expect(screen.getByText("No Farmer account linked")).toBeInTheDocument());
    const toast = screen.getByRole("status");
    expect(toast).toHaveTextContent("Roberto Mendoza was unlinked.");
    expect(screen.getByRole("button", { name: "Link a Farmer account" })).toHaveFocus();

    await user.click(within(toast).getByRole("button", { name: "Undo" }));

    expect(await screen.findByRole("list", { name: "Linked Farmer accounts" })).toHaveTextContent("Roberto Mendoza");
    expect(await screen.findByText("Roberto Mendoza is linked again.")).toBeInTheDocument();
  });

  it("clears the Undo toast after ten seconds", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderPanel();
    await user.click(await screen.findByRole("button", { name: "Unlink Roberto Mendoza" }));
    await user.type(await screen.findByRole("textbox", { name: /Reason/ }), "Mistake");
    await user.click(screen.getByRole("button", { name: "Unlink Farmer account" }));
    expect(await screen.findByRole("button", { name: "Undo" })).toBeInTheDocument();

    await act(async () => { await vi.advanceTimersByTimeAsync(9_000); });
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(1_500); });

    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });
});
