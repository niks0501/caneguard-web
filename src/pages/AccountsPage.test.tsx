// @vitest-environment jsdom
// jsdom fallback (D1): happy-dom matches both the field and its show/hide toggle for a wrapping label (getByLabelText finds two elements).
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, MemoryRouter, Outlet, RouterProvider, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/ApiError";
import { useAuth } from "../auth/useAuth";
import * as api from "../services/accountsAdmin.api";
import { adminAccount, webAccount } from "../test/accountFixtures";
import { ToastProvider } from "../components/ui/ToastRegion";
import { UnsavedWorkProvider } from "../components/ui/UnsavedWorkGuard";
import { LIST_PREFERENCES_STORAGE_KEY } from "../components/ui/listPreferences";
import { AccountsPage } from "./AccountsPage";
import { resolveAccountTab } from "./accountsUrlState";

vi.mock("../auth/useAuth", () => ({ useAuth: vi.fn() }));
vi.mock("../services/accountsAdmin.api", async original => ({ ...await original<typeof api>(), listAccounts: vi.fn(), changeAccount: vi.fn(), createAccount: vi.fn(), listFieldAccounts: vi.fn(), listFarmerAccounts: vi.fn(), changeFieldAccess: vi.fn() }));
function Location() { return <output aria-label="Location">{useLocation().search}</output>; }
function renderPage(route = "/accounts") {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[route]}><ToastProvider><AccountsPage /></ToastProvider><Location /></MemoryRouter></QueryClientProvider>);
}
describe("User Management", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    vi.mocked(useAuth).mockReturnValue({ user: adminAccount, status: "authenticated", reason: null, restoreSession: vi.fn(), login: vi.fn(), logout: vi.fn() });
    vi.mocked(api.listFieldAccounts).mockResolvedValue({ data: [], meta: { page: 1, per_page: 25, total: 0 } });
    vi.mocked(api.listFarmerAccounts).mockResolvedValue({ data: [], meta: { page: 1, per_page: 25, total: 0 } });
    vi.mocked(api.listAccounts).mockResolvedValue({ data: [adminAccount, webAccount], meta: { page: 1, per_page: 25, total: 2 } });
  });
  it("shows identity, role and status as text with one primary action per row; own row cannot be edited", async () => {
    renderPage();
    await screen.findByRole("link", { name: "Alex Sample" });
    expect(screen.getByRole("heading", { name: "User Management" })).toBeInTheDocument();
    // The only select is the list-wide "Sort by"; no row carries an inline role or status select.
    expect(screen.getAllByRole("combobox").map(node => node.closest("label")?.textContent)).toEqual(["Sort byName A–ZNewest firstStatus"]);
    expect(screen.getByRole("button", { name: "Edit access for Office Sample" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Edit access for Alex Sample" })).not.toBeDisabled();
    expect(screen.queryByText("District access")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getAllByRole("columnheader").map(node => node.textContent)).toEqual(["Name", "Email", "Role", "Status", "Action"]);
  });
  it("keeps History in the row's more-actions menu", async () => {
    const user = userEvent.setup({ delay: null });
    renderPage();
    await screen.findByRole("link", { name: "Alex Sample" });
    expect(screen.queryByRole("button", { name: "History" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "More actions for Alex Sample" }));
    await user.click(within(screen.getByRole("list", { name: "Actions for Alex Sample" })).getByRole("button", { name: "History" }));
    // The page renders no history route here; the click must not throw or open a dialog.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("offers Add account, submits once with step-up, and Cancel sends nothing", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(api.createAccount).mockResolvedValue({ data: { uuid: webAccount.uuid, name: "New Person", email: "new@example.test", role: "field_reporter" }, invite_sent: true });
    renderPage();
    await screen.findByRole("link", { name: "Alex Sample" });
    expect(screen.queryByText(/does not\s+create accounts/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add account" });
    expect(within(dialog).getAllByRole("option").map(node => node.textContent)).toEqual(["Farmer", "Field reporter", "Reviewer", "Admin"]);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(api.createAccount).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Add account" }));
    const open = await screen.findByRole("dialog", { name: "Add account" });
    await user.type(within(open).getByLabelText("Full name"), "New Person");
    await user.type(within(open).getByLabelText("Work email"), "new@example.test");
    await user.selectOptions(within(open).getByLabelText("Role"), "field_reporter");
    await user.type(within(open).getByLabelText("Your current password"), "synthetic");
    await user.dblClick(within(open).getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(api.createAccount).toHaveBeenCalledTimes(1));
    expect(api.createAccount).toHaveBeenCalledWith({ name: "New Person", email: "new@example.test", role: "field_reporter" }, "synthetic");
    expect(await screen.findByText(/set-password link was emailed\./)).toBeInTheDocument();
    expect(screen.getByText(/Next steps: 1\. They set a password from their set-password link\. 2\. They sign in on the phone/)).toBeInTheDocument();
  });

  it("directs web-role users to the web sign-in and workspace", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(api.createAccount).mockResolvedValue({ data: { uuid: webAccount.uuid, name: "Web Person", email: "web@example.test", role: "reviewer" }, invite_sent: true });
    renderPage();
    await screen.findByRole("link", { name: "Alex Sample" });
    await user.click(screen.getByRole("button", { name: "Add account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add account" });
    await user.type(within(dialog).getByLabelText("Full name"), "Web Person");
    await user.type(within(dialog).getByLabelText("Work email"), "web@example.test");
    await user.selectOptions(within(dialog).getByLabelText("Role"), "reviewer");
    await user.type(within(dialog).getByLabelText("Your current password"), "synthetic");
    await user.click(within(dialog).getByRole("button", { name: "Create account" }));

    expect(await screen.findByText(/Next step: Tell them to sign in at the web sign-in page, then use the web workspace/)).toBeInTheDocument();
  });

  it.each([true, false])("tells the office a Farmer signs in on mobile and keeps scans on their phone (invite sent: %s)", async inviteSent => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(api.createAccount).mockResolvedValue({ data: { uuid: webAccount.uuid, name: "Farm Person", email: "farm@example.test", role: "farmer" }, invite_sent: inviteSent });
    renderPage();
    await screen.findByRole("link", { name: "Alex Sample" });
    await user.click(screen.getByRole("button", { name: "Add account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add account" });
    await user.type(within(dialog).getByLabelText("Full name"), "Farm Person");
    await user.type(within(dialog).getByLabelText("Work email"), "farm@example.test");
    await user.selectOptions(within(dialog).getByLabelText("Role"), "farmer");
    await user.type(within(dialog).getByLabelText("Your current password"), "synthetic");
    await user.click(within(dialog).getByRole("button", { name: "Create account" }));

    const notice = await screen.findByText(/Account created for Farm Person/);
    expect(notice).toHaveTextContent("They sign in on CaneGuard Mobile to scan sugarcane");
    expect(notice).toHaveTextContent("They cannot use the web workspace or file official reports");
    expect(notice).not.toHaveTextContent("currently limited");
    if (!inviteSent) expect(notice).toHaveTextContent("an operator can issue a set-password link");
  });

  it("keeps the invite fallback and mobile direction when delivery fails", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(api.createAccount).mockResolvedValue({ data: { uuid: webAccount.uuid, name: "Field Person", email: "field@example.test", role: "field_reporter" }, invite_sent: false });
    renderPage();
    await screen.findByRole("link", { name: "Alex Sample" });
    await user.click(screen.getByRole("button", { name: "Add account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add account" });
    await user.type(within(dialog).getByLabelText("Full name"), "Field Person");
    await user.type(within(dialog).getByLabelText("Work email"), "field@example.test");
    await user.selectOptions(within(dialog).getByLabelText("Role"), "field_reporter");
    await user.type(within(dialog).getByLabelText("Your current password"), "synthetic");
    await user.click(within(dialog).getByRole("button", { name: "Create account" }));

    const notice = await screen.findByText(/Account created for Field Person/);
    expect(notice).toHaveTextContent("the set-password email could not be sent");
    expect(notice).toHaveTextContent("an operator can issue a set-password link");
    expect(notice).toHaveTextContent("Next steps: 1. They set a password from their set-password link. 2. They sign in on the phone.");
  });

  it("shows server validation errors in the dialog and keeps it open", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(api.createAccount).mockRejectedValue(new ApiError("Invalid", { status: 422, errors: { email: ["The email has already been taken."] } }));
    renderPage();
    await screen.findByRole("link", { name: "Alex Sample" });
    await user.click(screen.getByRole("button", { name: "Add account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add account" });
    await user.type(within(dialog).getByLabelText("Full name"), "Dup");
    await user.type(within(dialog).getByLabelText("Work email"), "dup@example.test");
    await user.type(within(dialog).getByLabelText("Your current password"), "synthetic");
    await user.click(within(dialog).getByRole("button", { name: "Create account" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The email has already been taken.");
    expect(within(dialog).getByLabelText("Your current password")).toHaveValue("");
  });

  it("debounces search into the URL, resets to page one and highlights the match", async () => {
    const user = userEvent.setup({ delay: null });
    renderPage("/accounts?page=3&grants=anything");
    await screen.findByRole("link", { name: "Alex Sample" });
    expect(api.listAccounts).toHaveBeenCalledWith({ page: 3, search: "", sort: "name" }, expect.any(AbortSignal));
    await user.type(screen.getByLabelText("Search name or email"), "alex");
    await waitFor(() => expect(api.listAccounts).toHaveBeenLastCalledWith({ page: 1, search: "alex", sort: "name" }, expect.any(AbortSignal)));
    expect(screen.getByLabelText("Location")).toHaveTextContent("q=alex");
    expect(screen.getByLabelText("Location")).not.toHaveTextContent("page=");
    expect(screen.getAllByText(/^alex$/i, { selector: "mark" })).toHaveLength(2);
  });
  it("offers Clear filters when a search matches nobody", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(api.listAccounts).mockResolvedValue({ data: [], meta: { page: 1, per_page: 25, total: 0 } });
    renderPage("/accounts?q=zzz");
    await user.click(await screen.findByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(screen.getByLabelText("Location")).toHaveTextContent(/^$/));
  });
  it("keeps the rows on screen with an Updating marker while the next page loads", async () => {
    const user = userEvent.setup({ delay: null });
    renderPage();
    await screen.findByRole("link", { name: "Alex Sample" });
    vi.mocked(api.listAccounts).mockReturnValue(new Promise(() => {}));
    await user.type(screen.getByLabelText("Search name or email"), "x");
    expect(await screen.findByText("Updating…")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Alex Sample" })).toBeInTheDocument();
  });
  it("distinguishes errors from empty results", async () => {
    vi.mocked(api.listAccounts).mockRejectedValue(new Error("offline"));
    renderPage();
    expect(await screen.findByText("Web users could not be loaded.")).toBeInTheDocument();
    expect(screen.queryByText("No web users")).not.toBeInTheDocument();
  });
  it("says there are no web users when the list is empty and unfiltered", async () => {
    vi.mocked(api.listAccounts).mockResolvedValue({ data: [], meta: { page: 1, per_page: 25, total: 0 } });
    renderPage();
    expect(await screen.findByText("No web users")).toBeInTheDocument();
  });

  describe("tabs", () => {
    it("resolves the tab: the URL wins, a missing or invalid tab means Web users, and only a bare URL uses the remembered tab", () => {
      expect(resolveAccountTab(new URLSearchParams("tab=field"))).toBe("field");
      expect(resolveAccountTab(new URLSearchParams("tab=farmers&page=2"), "field")).toBe("farmers");
      expect(resolveAccountTab(new URLSearchParams(""))).toBe("web");
      expect(resolveAccountTab(new URLSearchParams("tab=nope"), "field")).toBe("web");
      expect(resolveAccountTab(new URLSearchParams("tab="), "field")).toBe("web");
      expect(resolveAccountTab(new URLSearchParams("page=2"), "farmers")).toBe("web");
      expect(resolveAccountTab(new URLSearchParams(), "farmers")).toBe("farmers");
      expect(resolveAccountTab(new URLSearchParams(), "junk")).toBe("web");
    });
    it("opens an old /accounts?page=N link on Web users", async () => {
      window.localStorage.setItem(LIST_PREFERENCES_STORAGE_KEY, JSON.stringify({ version: 1, lists: { accounts: { tab: "farmers" } } }));
      renderPage("/accounts?page=2");
      await screen.findByRole("link", { name: "Alex Sample" });
      expect(screen.getByRole("tab", { name: "Web users" })).toHaveAttribute("aria-selected", "true");
      expect(api.listAccounts).toHaveBeenCalledWith(expect.objectContaining({ page: 2 }), expect.anything());
      expect(api.listFarmerAccounts).not.toHaveBeenCalled();
    });
    it("shows one list and one search per tab, and writes the tab to the URL", async () => {
      const user = userEvent.setup({ delay: null });
      renderPage("/accounts?q=old");
      await screen.findByRole("link", { name: "Alex Sample" });
      expect(screen.getAllByRole("searchbox")).toHaveLength(1);
      await user.click(screen.getByRole("tab", { name: "Farmers" }));
      await waitFor(() => expect(api.listFarmerAccounts).toHaveBeenCalledWith({ page: 1, search: "", barangay: "", status: "", sort: "name" }, expect.anything()));
      expect(screen.getByLabelText("Location")).toHaveTextContent("?tab=farmers");
      expect(screen.getByLabelText("Location")).not.toHaveTextContent("q=old");
      expect(screen.getAllByRole("searchbox")).toHaveLength(1);
      expect(screen.getByLabelText("Search farmer accounts")).toBeInTheDocument();
      await user.click(screen.getByRole("tab", { name: "Field" }));
      await waitFor(() => expect(api.listFieldAccounts).toHaveBeenCalledWith({ page: 1, search: "", sort: "name" }, expect.anything()));
      expect(screen.getByLabelText("Location")).toHaveTextContent("?tab=field");
    });
    it("remembers the last tab for a bare /accounts and never lets it override the URL", async () => {
      const user = userEvent.setup({ delay: null });
      const first = renderPage();
      await screen.findByRole("link", { name: "Alex Sample" });
      await user.click(screen.getByRole("tab", { name: "Field" }));
      first.unmount();
      renderPage();
      expect(await screen.findByRole("tab", { name: "Field", selected: true })).toBeInTheDocument();
      await waitFor(() => expect(api.listFieldAccounts).toHaveBeenCalled());
      cleanup();
      renderPage("/accounts?tab=web");
      expect(await screen.findByRole("tab", { name: "Web users", selected: true })).toBeInTheDocument();
    });
    it("applies a remembered sort to its own tab only and still lets the URL win", async () => {
      window.localStorage.setItem(LIST_PREFERENCES_STORAGE_KEY, JSON.stringify({ version: 1, lists: { "accounts-web": { sort: "-created_at" } } }));
      renderPage();
      await screen.findByRole("link", { name: "Alex Sample" });
      expect(api.listAccounts).toHaveBeenLastCalledWith({ page: 1, search: "", sort: "-created_at" }, expect.anything());
      cleanup();
      renderPage("/accounts?sort=status");
      await waitFor(() => expect(api.listAccounts).toHaveBeenLastCalledWith({ page: 1, search: "", sort: "status" }, expect.anything()));
    });
    it("falls back to the default sort when the URL carries an unknown one", async () => {
      renderPage("/accounts?sort=password");
      await screen.findByRole("link", { name: "Alex Sample" });
      expect(api.listAccounts).toHaveBeenLastCalledWith({ page: 1, search: "", sort: "name" }, expect.anything());
    });
  });

  describe("Edit access dialog", () => {
    async function openEditor(name = "Alex Sample") {
      const user = userEvent.setup({ delay: null });
      renderPage();
      await screen.findByRole("link", { name: "Alex Sample" });
      await user.click(screen.getByRole("button", { name: `Edit access for ${name}` }));
      return { user, dialog: await screen.findByRole("dialog", { name: "Edit access" }) };
    }
    it("saves a role change with the password and reports it in a toast", async () => {
      vi.mocked(api.changeAccount).mockResolvedValue({ data: { ...webAccount, role: "admin", access_version: 2 } });
      const { user, dialog } = await openEditor();
      expect(within(dialog).getByRole("button", { name: "Save access" })).toBeDisabled();
      await user.selectOptions(within(dialog).getByLabelText("Role"), "admin");
      expect(within(dialog).getByText(/Reviewer → Admin/)).toBeInTheDocument();
      await user.type(within(dialog).getByLabelText("Your current password"), "synthetic");
      await user.click(within(dialog).getByRole("button", { name: "Save access" }));
      await waitFor(() => expect(api.changeAccount).toHaveBeenCalledWith(webAccount.uuid, { role: "admin", is_active: true, expected_access_version: 1 }, "synthetic"));
      expect(await screen.findByText("Changes saved for Alex Sample.")).toBeInTheDocument();
      expect(screen.queryByRole("dialog", { name: "Edit access" })).not.toBeInTheDocument();
      expect(api.listAccounts).toHaveBeenCalledTimes(2);
    });
    it("shows a rejected password inline and keeps the dialog open", async () => {
      vi.mocked(api.changeAccount).mockRejectedValue(new ApiError("invalid", { status: 422, errors: { current_password: ["The current password is incorrect."] } }));
      const { user, dialog } = await openEditor();
      await user.selectOptions(within(dialog).getByLabelText("Status"), "disabled");
      await user.type(within(dialog).getByLabelText("Your current password"), "wrong");
      await user.click(within(dialog).getByRole("button", { name: "Save access" }));
      expect(await within(dialog).findByRole("alert")).toHaveTextContent("The current password is incorrect.");
      expect(within(dialog).getByLabelText("Your current password")).toHaveValue("");
    });
    it("keeps a version conflict inline, refreshes the list and stays open", async () => {
      vi.mocked(api.changeAccount).mockRejectedValue(new ApiError("conflict", { status: 409 }));
      const { user, dialog } = await openEditor();
      await user.selectOptions(within(dialog).getByLabelText("Role"), "admin");
      await user.type(within(dialog).getByLabelText("Your current password"), "synthetic");
      await user.click(within(dialog).getByRole("button", { name: "Save access" }));
      expect(await within(dialog).findByRole("alert")).toHaveTextContent("Account changed. Review the refreshed details");
      await waitFor(() => expect(api.listAccounts).toHaveBeenCalledTimes(2));
      expect(screen.getByRole("dialog", { name: "Edit access" })).toBeInTheDocument();
    });
    it("reports an unconfirmed save in a toast and closes", async () => {
      vi.mocked(api.changeAccount).mockRejectedValue(new Error("network"));
      const { user, dialog } = await openEditor();
      await user.selectOptions(within(dialog).getByLabelText("Role"), "admin");
      await user.type(within(dialog).getByLabelText("Your current password"), "synthetic");
      await user.click(within(dialog).getByRole("button", { name: "Save access" }));
      expect(await screen.findByText(/Save not confirmed/)).toBeInTheDocument();
      expect(screen.queryByRole("dialog", { name: "Edit access" })).not.toBeInTheDocument();
    });
  });

  describe("discarding unsaved access changes (X2)", () => {
    let confirmSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => { confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false); });
    afterEach(() => confirmSpy.mockRestore());
    async function openChanged() {
      const user = userEvent.setup({ delay: null });
      renderPage();
      await screen.findByRole("link", { name: "Alex Sample" });
      await user.click(screen.getByRole("button", { name: "Edit access for Alex Sample" }));
      const dialog = await screen.findByRole("dialog", { name: "Edit access" });
      await user.selectOptions(within(dialog).getByLabelText("Role"), "admin");
      return { user, dialog };
    }
    it("closes without asking when nothing changed", async () => {
      const user = userEvent.setup({ delay: null });
      renderPage();
      await screen.findByRole("link", { name: "Alex Sample" });
      for (const close of ["cancel", "escape", "backdrop"] as const) {
        await user.click(screen.getByRole("button", { name: "Edit access for Alex Sample" }));
        const dialog = await screen.findByRole("dialog", { name: "Edit access" });
        if (close === "cancel") await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
        else if (close === "escape") await user.keyboard("{Escape}");
        else await user.click(screen.getByRole("button", { name: "Close dialog" }));
        expect(screen.queryByRole("dialog", { name: "Edit access" })).not.toBeInTheDocument();
      }
      expect(confirmSpy).not.toHaveBeenCalled();
    });
    it.each(["cancel", "escape", "backdrop"] as const)("asks before %s discards a changed role, and keeps editing when declined", async close => {
      const { user, dialog } = await openChanged();
      if (close === "cancel") await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      else if (close === "escape") await user.keyboard("{Escape}");
      else await user.click(screen.getByRole("button", { name: "Close dialog" }));
      expect(confirmSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("dialog", { name: "Edit access" })).toBeInTheDocument();
      expect(within(dialog).getByLabelText("Role")).toHaveValue("admin");
      confirmSpy.mockReturnValue(true);
      if (close === "cancel") await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      else if (close === "escape") await user.keyboard("{Escape}");
      else await user.click(screen.getByRole("button", { name: "Close dialog" }));
      expect(screen.queryByRole("dialog", { name: "Edit access" })).not.toBeInTheDocument();
      expect(api.changeAccount).not.toHaveBeenCalled();
    });
    it("blocks the browser's Back button behind the shared Stay or Discard prompt", async () => {
      const user = userEvent.setup({ delay: null });
      const router = createMemoryRouter([{
        element: <UnsavedWorkProvider><ToastProvider><Outlet /></ToastProvider></UnsavedWorkProvider>,
        children: [{ path: "/start", element: <p>Start</p> }, { path: "/accounts", element: <AccountsPage /> }],
      }], { initialEntries: ["/start", "/accounts"], initialIndex: 1 });
      render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
      await screen.findByRole("link", { name: "Alex Sample" });
      await user.click(screen.getByRole("button", { name: "Edit access for Alex Sample" }));
      await user.selectOptions(within(await screen.findByRole("dialog", { name: "Edit access" })).getByLabelText("Role"), "admin");
      await act(async () => { await router.navigate(-1); });
      const guard = await screen.findByRole("dialog", { name: "Discard unsaved changes?" });
      expect(within(guard).getByRole("button", { name: "Stay on this page" })).toHaveFocus();
      await user.click(within(guard).getByRole("button", { name: "Stay on this page" }));
      expect(router.state.location.pathname).toBe("/accounts");
      expect(screen.getByRole("dialog", { name: "Edit access" })).toBeInTheDocument();
      await act(async () => { await router.navigate(-1); });
      await user.click(await screen.findByRole("button", { name: "Discard and leave" }));
      expect(router.state.location.pathname).toBe("/start");
    });
  });
  it("offers each tab's sort in the URL and the API call, returns to page 1 and remembers it", async () => {
    const user = userEvent.setup({ delay: null });
    renderPage("/accounts?page=2");
    await screen.findByRole("link", { name: "Alex Sample" });
    const sort = screen.getByLabelText("Sort by");
    expect(within(sort).getAllByRole("option").map(node => node.textContent)).toEqual(["Name A–Z", "Newest first", "Status"]);
    await user.selectOptions(sort, "-created_at");
    expect(screen.getByLabelText("Location")).toHaveTextContent("?sort=-created_at");
    expect(screen.getByLabelText("Location")).not.toHaveTextContent("page");
    await waitFor(() => expect(api.listAccounts).toHaveBeenLastCalledWith({ page: 1, search: "", sort: "-created_at" }, expect.anything()));
    await user.selectOptions(screen.getByLabelText("Sort by"), "name");
    expect(screen.getByLabelText("Location")).toHaveTextContent("");
    await waitFor(() => expect(api.listAccounts).toHaveBeenLastCalledWith(expect.objectContaining({ sort: "name" }), expect.anything()));
  });
  it("passes the farmer tab's sort to its own endpoint", async () => {
    const user = userEvent.setup({ delay: null });
    renderPage("/accounts?tab=farmers");
    await waitFor(() => expect(api.listFarmerAccounts).toHaveBeenCalled());
    await user.selectOptions(screen.getByLabelText("Sort by"), "status");
    await waitFor(() => expect(api.listFarmerAccounts).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, sort: "status" }), expect.anything()));
  });
  it("shows tab badges from meta.counts for screen readers, and none without them", async () => {
    const counts = { web: 31, field: 58, farmers: 132 };
    vi.mocked(api.listAccounts).mockResolvedValue({ data: [adminAccount, webAccount], meta: { page: 1, per_page: 25, total: 2, counts } });
    const view = renderPage();
    expect(await screen.findByRole("tab", { name: "Web users, 31" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Field, 58" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Farmers, 132" })).toBeInTheDocument();
    view.unmount();
    vi.mocked(api.listAccounts).mockResolvedValue({ data: [adminAccount, webAccount], meta: { page: 1, per_page: 25, total: 2 } });
    renderPage();
    await screen.findByRole("link", { name: "Alex Sample" });
    expect(screen.getByRole("tab", { name: "Web users" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Farmers" })).toBeInTheDocument();
  });
});
