// @vitest-environment jsdom
// jsdom fallback (D1): happy-dom matches both the field and its show/hide toggle for a wrapping label (getByLabelText finds two elements).
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../services/accountsAdmin.api";
import { AddAccountDialog } from "./AddAccountDialog";

vi.mock("../../services/accountsAdmin.api", async original => ({ ...await original<typeof api>(), createAccount: vi.fn() }));

describe("Add account success copy", () => {
  beforeEach(() => vi.clearAllMocks());
  it("tells the office a field inspector sets a password first, then signs in on the phone, with the pilot district automatic", async () => {
    vi.mocked(api.createAccount).mockResolvedValue({ data: { uuid: "00000000-0000-4000-8000-000000000401", name: "New Inspector", email: "new@example.test", role: "field_reporter" }, invite_sent: true });
    const onCreated = vi.fn();
    const user = userEvent.setup();
    render(<AddAccountDialog onCreated={onCreated} />);
    await user.click(screen.getByRole("button", { name: "Add account" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Full name"), "New Inspector");
    await user.type(within(dialog).getByLabelText("Work email"), "new@example.test");
    await user.selectOptions(within(dialog).getByLabelText("Role"), "field_reporter");
    await user.type(within(dialog).getByLabelText("Your current password"), "synthetic-password");
    await user.click(within(dialog).getByRole("button", { name: "Create account" }));
    const notice = String(onCreated.mock.calls[0][0]);
    expect(notice).toContain("1. They set a password from their set-password link. 2. They sign in on the phone. They are added to the pilot district automatically.");
    expect(notice).not.toContain("Tell them to sign in through the mobile app");
  });
  it("sends an optional home barangay for a farmer and hides it for other roles", async () => {
    vi.mocked(api.createAccount).mockResolvedValue({ data: { uuid: "00000000-0000-4000-8000-000000000402", name: "Farm Person", email: "farm@example.test", role: "farmer" }, invite_sent: true });
    const user = userEvent.setup();
    render(<AddAccountDialog onCreated={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Add account" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByLabelText("Home barangay (optional)")).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("Full name"), "Farm Person");
    await user.type(within(dialog).getByLabelText("Work email"), "farm@example.test");
    await user.selectOptions(within(dialog).getByLabelText("Role"), "farmer");
    await user.selectOptions(within(dialog).getByLabelText("Home barangay (optional)"), "Aga");
    await user.type(within(dialog).getByLabelText("Your current password"), "synthetic-password");
    await user.click(within(dialog).getByRole("button", { name: "Create account" }));
    expect(api.createAccount).toHaveBeenCalledWith({ name: "Farm Person", email: "farm@example.test", role: "farmer", barangay: "Aga" }, "synthetic-password");
  });
  it("calls the email field plain Email for a farmer, who has no work account", async () => {
    const user = userEvent.setup();
    render(<AddAccountDialog onCreated={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Add account" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("Work email")).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText("Role"), "farmer");
    expect(within(dialog).getByLabelText("Email")).toBeInTheDocument();
    expect(within(dialog).queryByLabelText("Work email")).not.toBeInTheDocument();
  });
  it("closes a clean dialog on Cancel without asking, and asks before dropping typed details", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = userEvent.setup();
    render(<AddAccountDialog onCreated={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Add account" }));
    let dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add account" }));
    dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Full name"), "Half Typed");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByLabelText("Full name")).toHaveValue("Half Typed");

    confirm.mockReturnValue(true);
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    confirm.mockRestore();
  });
});
