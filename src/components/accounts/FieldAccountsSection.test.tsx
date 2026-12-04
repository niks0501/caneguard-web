// @vitest-environment jsdom
// jsdom fallback (D1): happy-dom matches both the field and its show/hide toggle for a wrapping label (getByLabelText finds two elements).
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/ApiError";
import { useAuth } from "../../auth/useAuth";
import * as api from "../../services/accountsAdmin.api";
import { adminAccount } from "../../test/accountFixtures";
import { ToastProvider } from "../ui/ToastRegion";
import { FieldAccountsSection } from "./FieldAccountsSection";

vi.mock("../../auth/useAuth", () => ({ useAuth: vi.fn() }));
vi.mock("../../services/accountsAdmin.api", async original => ({ ...await original<typeof api>(), listFieldAccounts: vi.fn(), changeFieldAccess: vi.fn(), resendFieldInvite: vi.fn() }));
const active: api.FieldAccount = { uuid: "00000000-0000-4000-8000-000000000301", name: "Field Sample", email: "field@example.test", role: "field_reporter", is_active: true, access_version: 3, invite_pending: false, email_verified: true, membership_state: "active", allowed_actions: ["revoke", "replace"], denial_reasons: [] };
const disabled: api.FieldAccount = { ...active, is_active: false, access_version: 4, membership_state: "revoked", allowed_actions: ["restore"] };
const notIssued: api.FieldAccount = { ...active, uuid: "00000000-0000-4000-8000-000000000302", name: "Unassigned Sample", membership_state: "not_issued", allowed_actions: [], denial_reasons: ["Legacy or unsupported identity requires controlled operator reconciliation."] };
const unverified: api.FieldAccount = { ...disabled, uuid: "00000000-0000-4000-8000-000000000303", name: "Unverified Sample", allowed_actions: [], denial_reasons: ["Email not verified. Staff issuance is unavailable."] };
const pending: api.FieldAccount = { ...active, uuid: "00000000-0000-4000-8000-000000000304", name: "Pending Sample", email_verified: false, invite_pending: true };
const meta = { page: 1, per_page: 25, total: 1 };
function renderSection() {
  return render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ToastProvider><FieldAccountsSection /></ToastProvider></MemoryRouter></QueryClientProvider>);
}
/** Opens a row's ⋯ menu and picks an item, or clicks the row's primary button. */
async function pick(user: ReturnType<typeof userEvent.setup>, name: string, item: string) {
  await user.click(await screen.findByRole("button", { name: `More actions for ${name}` }));
  await user.click(within(screen.getByRole("list", { name: `Actions for ${name}` })).getByRole("button", { name: item }));
}
async function confirm(label: string, password = "synthetic-password") {
  const user = userEvent.setup({ delay: null });
  if (label.startsWith("Admit")) await user.click(await screen.findByRole("button", { name: label }));
  else await pick(user, label.replace(/^(Disable|Re-enable) /, ""), label.startsWith("Disable") ? "Disable account" : "Re-enable account");
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByLabelText("Office reference"), " REF-1 ");
  await user.type(within(dialog).getByLabelText("Your current password"), password);
  await user.click(within(dialog).getByRole("button", { name: /^Confirm/ }));
}
describe("Field accounts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({ user: adminAccount, status: "authenticated", reason: null, restoreSession: vi.fn(), login: vi.fn(), logout: vi.fn() });
    vi.mocked(api.listFieldAccounts).mockResolvedValue({ data: [active], meta });
  });
  // Proposal; proves P10 "name/email search on the field accounts table".
  it("searches field accounts by name or email and resets to page one", async () => {
    renderSection();
    await screen.findByText("Field Sample");
    await userEvent.setup({ delay: null }).type(screen.getByLabelText("Search field accounts"), "field@");
    await waitFor(() => expect(api.listFieldAccounts).toHaveBeenLastCalledWith({ page: 1, search: "field@", sort: "name" }, expect.anything()));
  });
  // Proposal; proves P10 "per-row history link reusing /events" (the detail page reads /events).
  it("keeps History in the row menu instead of a button of its own", async () => {
    renderSection();
    await screen.findByText("Field Sample");
    expect(screen.queryByRole("link", { name: "History for Field Sample" })).not.toBeInTheDocument();
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "More actions for Field Sample" }));
    const menu = screen.getByRole("list", { name: "Actions for Field Sample" });
    expect(within(menu).getAllByRole("button").map(node => node.textContent)).toEqual(["History", "Disable account"]);
  });
  it("highlights the search match in the name and email", async () => {
    renderSection();
    await screen.findByText("Field Sample");
    await userEvent.setup({ delay: null }).type(screen.getByLabelText("Search field accounts"), "field");
    await waitFor(() => expect(screen.getAllByText(/^field$/i, { selector: "mark" }).length).toBeGreaterThanOrEqual(2));
  });
  it("shows a first-load skeleton, then keeps rows while the next search loads", async () => {
    renderSection();
    expect(document.querySelector(".skeleton-rows")).not.toBeNull();
    await screen.findByText("Field Sample");
    vi.mocked(api.listFieldAccounts).mockReturnValue(new Promise(() => {}));
    await userEvent.setup({ delay: null }).type(screen.getByLabelText("Search field accounts"), "x");
    expect(await screen.findByText("Updating…")).toBeInTheDocument();
    expect(screen.getByText("Field Sample")).toBeInTheDocument();
    expect(document.querySelector(".skeleton-rows")).toBeNull();
  });
  it("gives the office reference a placeholder and hint", async () => {
    renderSection();
    const user = userEvent.setup({ delay: null });
    await pick(user, "Field Sample", "Disable account");
    const field = within(await screen.findByRole("dialog")).getByLabelText("Office reference");
    expect(field).toHaveAttribute("placeholder", "e.g. SRA-2026-114");
    expect(field).toHaveAccessibleDescription(/Memo or ticket number/);
  });
  it("disables an active field account with the loaded access version", async () => {
    vi.mocked(api.changeFieldAccess).mockResolvedValue({ data: disabled });
    renderSection();
    expect(await screen.findByText("Active")).toBeInTheDocument();
    await confirm("Disable Field Sample");
    await waitFor(() => expect(api.changeFieldAccess).toHaveBeenCalledWith(active.uuid,
      expect.objectContaining({ operation: "revoke", role: "field_reporter", expected_access_version: 3, office_reference: " REF-1 ", idempotency_key: expect.any(String) }), "synthetic-password"));
    expect(await screen.findByText("Field Sample disabled.")).toBeInTheDocument();
  });
  it("re-enables a disabled field account", async () => {
    vi.mocked(api.listFieldAccounts).mockResolvedValue({ data: [disabled], meta });
    vi.mocked(api.changeFieldAccess).mockResolvedValue({ data: active });
    renderSection();
    expect(await screen.findByText("Disabled")).toBeInTheDocument();
    await confirm("Re-enable Field Sample");
    await waitFor(() => expect(api.changeFieldAccess).toHaveBeenCalledWith(active.uuid, expect.objectContaining({ operation: "restore", expected_access_version: 4 }), "synthetic-password"));
  });
  it("shows a wrong-password error in the dialog and keeps it open", async () => {
    vi.mocked(api.changeFieldAccess).mockRejectedValue(new ApiError("The current password is incorrect.", { status: 422 }));
    renderSection();
    await confirm("Disable Field Sample", "wrong");
    expect(await screen.findByRole("alert")).toHaveTextContent("The current password is incorrect.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
  it("asks for a reload on a version conflict", async () => {
    vi.mocked(api.changeFieldAccess).mockRejectedValue(new ApiError("conflict", { status: 409 }));
    renderSection();
    await confirm("Disable Field Sample");
    expect(await screen.findByText(/Reload the list/)).toBeInTheDocument();
    expect(api.listFieldAccounts).toHaveBeenCalledTimes(2);
  });
  it("admits a not-yet-admitted field account to the area", async () => {
    const admittable: api.FieldAccount = { ...notIssued, access_version: 2, allowed_actions: ["admit"], denial_reasons: [] };
    vi.mocked(api.listFieldAccounts).mockResolvedValue({ data: [admittable], meta });
    vi.mocked(api.changeFieldAccess).mockResolvedValue({ data: { ...admittable, access_version: 3 } });
    renderSection();
    expect(await screen.findByText("Not admitted")).toBeInTheDocument();
    await confirm("Admit Unassigned Sample");
    await waitFor(() => expect(api.changeFieldAccess).toHaveBeenCalledWith(admittable.uuid,
      expect.objectContaining({ operation: "admit", role: "field_reporter", expected_access_version: 2 }), "synthetic-password"));
    expect(await screen.findByText("Unassigned Sample admitted.")).toBeInTheDocument();
  });
  it("shows the server's reason instead of an action the access operation rejects", async () => {
    vi.mocked(api.listFieldAccounts).mockResolvedValue({ data: [notIssued, unverified], meta: { ...meta, total: 2 } });
    renderSection();
    expect(await screen.findByText("Legacy or unsupported identity requires controlled operator reconciliation.")).toBeInTheDocument();
    expect(screen.getByText("Email not verified. Staff issuance is unavailable.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Admit Unassigned Sample" })).not.toBeInTheDocument();
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "More actions for Unassigned Sample" }));
    expect(within(screen.getByRole("list", { name: "Actions for Unassigned Sample" })).queryByRole("button", { name: /Disable|Re-enable/ })).not.toBeInTheDocument();
  });
  it("shows Invite pending instead of Active for an unverified inspector and resends the link", async () => {
    vi.mocked(api.listFieldAccounts).mockResolvedValue({ data: [pending], meta });
    vi.mocked(api.resendFieldInvite).mockResolvedValue({ invite_sent: true });
    renderSection();
    expect(await screen.findByText("Invite pending")).toBeInTheDocument();
    expect(screen.queryByText("Active")).not.toBeInTheDocument();
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "Resend set-password link to Pending Sample" }));
    await waitFor(() => expect(api.resendFieldInvite).toHaveBeenCalledWith(pending.uuid));
    expect(await screen.findByText("Set-password link sent.")).toBeInTheDocument();
  });
  it("explains a throttled resend and offers no resend for a verified inspector", async () => {
    vi.mocked(api.listFieldAccounts).mockResolvedValue({ data: [pending, active], meta: { ...meta, total: 2 } });
    vi.mocked(api.resendFieldInvite).mockRejectedValue(new ApiError("slow down", { status: 429 }));
    renderSection();
    await userEvent.setup({ delay: null }).click(await screen.findByRole("button", { name: "Resend set-password link to Pending Sample" }));
    expect(await screen.findByText(/Wait a minute before sending another/)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Resend set-password link/ })).toHaveLength(1);
  });
});
