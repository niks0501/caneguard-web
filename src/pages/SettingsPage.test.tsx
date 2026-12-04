// @vitest-environment jsdom
// jsdom fallback (D1): happy-dom matches both the field and its show/hide toggle for a wrapping label (getByLabelText finds two elements).
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "../auth/useAuth";
import * as accountApi from "../services/account.api";
import {
  THEME_STORAGE_KEY,
  applyTheme,
  setTheme,
} from "../theme/themePreference";
import { SettingsPage } from "./SettingsPage";
import { AppearanceSettings } from "./settings/AppearanceSettings";
import { EmailSettings } from "./settings/EmailSettings";
import { PasswordSettings } from "./settings/PasswordSettings";
import { ProfileSettings } from "./settings/ProfileSettings";

vi.mock("../auth/useAuth", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../services/account.api", () => ({
  changePassword: vi.fn(),
  changeEmail: vi.fn(),
}));

function renderSettingsPage(section = "profile") {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/settings/${section}`]}>
        <Routes>
          <Route path="settings" element={<SettingsPage />}>
            <Route path="profile" element={<ProfileSettings />} />
            <Route path="appearance" element={<AppearanceSettings />} />
            <Route path="password" element={<PasswordSettings />} />
            <Route path="email" element={<EmailSettings />} />
            <Route path="aerial-analysis" element={<p>Aerial section</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("SettingsPage", () => {
  afterEach(() => {
    // A chosen appearance outlives a render, so return the store to paper.
    setTheme("paper");
    applyTheme("paper");
    window.localStorage.clear();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      user: {
        uuid: "00000000-0000-4000-8000-000000000100",
        name: "Maria Santos",
        email: "maria.santos@sra.gov.ph",
        role: "reviewer",
      },
      status: "authenticated",
      reason: null,
      login: vi.fn(),
      logout: vi.fn(),
    } as unknown as ReturnType<typeof useAuth>);
  });

  it("keeps the Workspace sections for Admins only", async () => {
    renderSettingsPage();
    expect(await screen.findByRole("link", { name: "Profile" })).toBeInTheDocument();
    // Web accounts hold no phone sessions, so the Devices tab is hidden (audit TD-5A).
    expect(screen.queryByRole("link", { name: "Mobile devices" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Weekly reporting" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Official recipients" })).not.toBeInTheDocument();
  });

  it("lists the admin sections in the rail for Admins", async () => {
    vi.mocked(useAuth).mockReturnValue({
      user: {
        uuid: "00000000-0000-4000-8000-000000000100",
        name: "Maria Santos",
        email: "maria.santos@sra.gov.ph",
        role: "admin",
      },
      status: "authenticated",
      reason: null,
      login: vi.fn(),
      logout: vi.fn(),
    } as unknown as ReturnType<typeof useAuth>);
    renderSettingsPage();
    for (const [name, anchor] of [
      ["Weekly reporting", "/settings/weekly-reporting"],
      ["Aerial canopy check", "/settings/aerial-analysis"],
    ]) {
      expect(await screen.findByRole("link", { name })).toHaveAttribute("href", anchor);
    }
    expect(screen.queryByRole("link", { name: "Official recipients" })).not.toBeInTheDocument();
  });

  it("sets document title and renders account profile", async () => {
    renderSettingsPage();

    expect(document.title).toBe("Profile | Settings | CaneGuard");
    expect(screen.getByRole("heading", { name: "Account settings" })).toBeInTheDocument();
    expect(screen.getByText("Maria Santos")).toBeInTheDocument();
    expect(screen.getByText("maria.santos@sra.gov.ph")).toBeInTheDocument();
    expect(screen.getByText("Reviewer")).toBeInTheDocument();
    expect(screen.getByText("00000000-0000-4000-8000-000000000100")).toBeInTheDocument();
  });

  it("switches the workspace appearance from the Settings page and remembers it", async () => {
    const user = userEvent.setup({ delay: null });
    renderSettingsPage("appearance");

    expect(screen.getByRole("heading", { name: "Appearance" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Paper" })).toBeChecked();

    await user.click(screen.getByRole("radio", { name: "Dark" }));

    // The whole workspace repaints: every token block keys off <html data-theme>.
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
    expect(
      JSON.parse(window.localStorage.getItem(THEME_STORAGE_KEY) as string),
    ).toEqual({ version: 1, theme: "dark" });

    await user.click(screen.getByRole("radio", { name: "Paper" }));

    expect(document.documentElement.dataset.theme).toBe("paper");
    expect(screen.getByRole("radio", { name: "Paper" })).toBeChecked();
  });

  it("validates and submits password change", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(accountApi.changePassword).mockResolvedValue({
      message: "Password updated successfully.",
    });

    renderSettingsPage("password");

    const currentPwdInput = screen.getByLabelText("Current password");
    const newPwdInput = screen.getByLabelText("New password");
    const confirmPwdInput = screen.getByLabelText("Confirm new password");
    const submitBtn = screen.getByRole("button", { name: "Update password" });

    // Submit with mismatch
    await user.type(currentPwdInput, "An old reviewer passphrase");
    await user.type(newPwdInput, "A replacement reviewer passphrase");
    await user.type(confirmPwdInput, "A non matching passphrase");
    await user.click(submitBtn);

    expect(
      screen.getByText("The new password and confirmation do not match."),
    ).toBeInTheDocument();
    expect(accountApi.changePassword).not.toHaveBeenCalled();

    // Fix confirmation and submit
    await user.clear(confirmPwdInput);
    await user.type(confirmPwdInput, "A replacement reviewer passphrase");
    await user.click(submitBtn);

    expect(accountApi.changePassword).toHaveBeenCalledWith({
      currentPassword: "An old reviewer passphrase",
      password: "A replacement reviewer passphrase",
      passwordConfirmation: "A replacement reviewer passphrase",
    });

    await waitFor(() => {
      expect(screen.getByText("Password updated successfully.")).toBeInTheDocument();
    });
  });

  it("holds new passwords to the server minimum of 15 characters", async () => {
    const user = userEvent.setup({ delay: null });
    renderSettingsPage("password");

    const newPwdInput = screen.getByLabelText("New password");
    expect(newPwdInput).toHaveAttribute("minlength", "15");
    expect(screen.getByLabelText("Confirm new password")).toHaveAttribute("minlength", "15");

    await user.type(screen.getByLabelText("Current password"), "An old reviewer passphrase");
    await user.type(newPwdInput, "short pass 12");
    await user.type(screen.getByLabelText("Confirm new password"), "short pass 12");
    await user.click(screen.getByRole("button", { name: "Update password" }));

    expect(accountApi.changePassword).not.toHaveBeenCalled();
  });

  it("counts new passwords in characters, not UTF-16 units, against the 15 minimum", async () => {
    const user = userEvent.setup({ delay: null });
    renderSettingsPage("password");

    const fourteenEmoji = "😀".repeat(14);
    const fifteenEmoji = "😀".repeat(15);
    await user.type(screen.getByLabelText("Current password"), "An old reviewer passphrase");
    await user.type(screen.getByLabelText("New password"), fourteenEmoji);
    await user.type(screen.getByLabelText("Confirm new password"), fourteenEmoji);
    await user.click(screen.getByRole("button", { name: "Update password" }));

    expect(accountApi.changePassword).not.toHaveBeenCalled();
    expect(
      screen.getByText("The new password must be at least 15 characters."),
    ).toBeInTheDocument();

    await user.clear(screen.getByLabelText("New password"));
    await user.clear(screen.getByLabelText("Confirm new password"));
    await user.type(screen.getByLabelText("New password"), fifteenEmoji);
    await user.type(screen.getByLabelText("Confirm new password"), fifteenEmoji);
    await user.click(screen.getByRole("button", { name: "Update password" }));

    expect(accountApi.changePassword).toHaveBeenCalledWith({
      currentPassword: "An old reviewer passphrase",
      password: fifteenEmoji,
      passwordConfirmation: fifteenEmoji,
    });
  });

  it("disables credential submits while a request is in flight", async () => {
    const user = userEvent.setup({ delay: null });
    let resolvePassword!: (value: { message: string }) => void;
    vi.mocked(accountApi.changePassword).mockReturnValue(
      new Promise((resolve) => {
        resolvePassword = resolve;
      }),
    );

    renderSettingsPage("password");

    await user.type(screen.getByLabelText("Current password"), "An old reviewer passphrase");
    await user.type(screen.getByLabelText("New password"), "A replacement reviewer passphrase");
    await user.type(screen.getByLabelText("Confirm new password"), "A replacement reviewer passphrase");
    const submitBtn = screen.getByRole("button", { name: "Update password" });

    await user.click(submitBtn);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Updating password..." })).toBeDisabled();
    });
    await user.click(screen.getByRole("button", { name: "Updating password..." }));

    expect(accountApi.changePassword).toHaveBeenCalledTimes(1);

    resolvePassword({ message: "Password updated successfully." });
    await waitFor(() => {
      expect(screen.getByText("Password updated successfully.")).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Update password" })).toBeEnabled();
  });

  it("validates and submits email change", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(accountApi.changeEmail).mockResolvedValue({
      message: "Email updated. Verify the new address before signing in again.",
    });

    renderSettingsPage("email");

    const emailPwdInput = screen.getByLabelText("Current password (for verification)");
    const newEmailInput = screen.getByLabelText("New email address");
    const submitBtn = screen.getByRole("button", { name: "Update email" });

    await user.type(emailPwdInput, "The current reviewer passphrase");
    await user.type(newEmailInput, "maria.new@sra.gov.ph");
    await user.click(submitBtn);

    expect(accountApi.changeEmail).toHaveBeenCalledWith({
      currentPassword: "The current reviewer passphrase",
      email: "maria.new@sra.gov.ph",
    });

    await waitFor(() => {
      expect(
        screen.getByText("Email updated. Verify the new address before signing in again."),
      ).toBeInTheDocument();
    });
  });

  it("shows only the opened section and switches pages from the rail", async () => {
    const user = userEvent.setup({ delay: null });
    renderSettingsPage("password");

    expect(screen.getByRole("heading", { name: "Change password" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Appearance" })).not.toBeInTheDocument();
    expect(screen.queryByText("Maria Santos")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Password" })).toHaveAttribute("aria-current", "page");

    await user.click(screen.getByRole("link", { name: "Appearance" }));

    expect(screen.getByRole("heading", { name: "Appearance" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Change password" })).not.toBeInTheDocument();
    expect(document.title).toBe("Appearance | Settings | CaneGuard");
  });

  const adminAs = () => vi.mocked(useAuth).mockReturnValue({
    user: { uuid: "00000000-0000-4000-8000-000000000100", name: "Maria Santos", email: "maria.santos@sra.gov.ph", role: "admin" },
    status: "authenticated", reason: null, login: vi.fn(), logout: vi.fn(),
  } as unknown as ReturnType<typeof useAuth>);

  it("titles the workspace sections District Administration and keeps Account settings for personal ones", async () => {
    adminAs();
    renderSettingsPage("aerial-analysis");
    expect(await screen.findByRole("heading", { name: "District Administration" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Account settings" })).not.toBeInTheDocument();
    expect(document.title).toBe("Aerial canopy check | District Administration | CaneGuard");
  });

  it("calls an Admin an Administrator, as the sidebar does, and confirms a copied user ID", async () => {
    adminAs();
    const user = userEvent.setup({ delay: null });
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    renderSettingsPage();
    expect(screen.getByText("Administrator")).toBeInTheDocument();
    expect(screen.queryByText("District Mill Officer")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copy user ID" }));
    expect(writeText).toHaveBeenCalledWith("00000000-0000-4000-8000-000000000100");
    expect(await screen.findByText("User ID copied")).toBeInTheDocument();
  });

  it("says when the user ID could not be copied", async () => {
    const user = userEvent.setup({ delay: null });
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    renderSettingsPage();
    await user.click(screen.getByRole("button", { name: "Copy user ID" }));
    expect(await screen.findByText("Could not copy the user ID")).toBeInTheDocument();
  });
});
