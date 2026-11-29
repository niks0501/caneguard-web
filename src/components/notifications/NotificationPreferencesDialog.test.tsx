import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { officeDefaultPreferences } from "../../data/mock/MockNotificationPreferencesRepository";
import { applyPreferencesPatch, to12Hour } from "../../domain/notificationPreferences.types";
import type { NotificationPreferences } from "../../domain/notificationPreferences.types";
import { notificationPreferencesRepository } from "../../services/notificationPreferences.service";
import { NotificationPreferencesDialog } from "./NotificationPreferencesDialog";

vi.mock("../../services/notificationPreferences.service", () => ({
  notificationPreferencesRepository: { getPreferences: vi.fn(), updatePreferences: vi.fn() },
}));

let server: NotificationPreferences;

function renderDialog(initialCategory?: "action_needed" | "advisory" | "update" | "reminder") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NotificationPreferencesDialog open onClose={() => {}} initialCategory={initialCategory} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  server = officeDefaultPreferences();
  vi.mocked(notificationPreferencesRepository.getPreferences).mockImplementation(async () => structuredClone(server));
  vi.mocked(notificationPreferencesRepository.updatePreferences).mockImplementation(async (patch) => {
    server = applyPreferencesPatch(server, patch);
    return structuredClone(server);
  });
});

describe("NotificationPreferencesDialog", () => {
  it("highlights the initial category and focuses its first control", async () => {
    renderDialog("update");
    const push = await screen.findByRole("switch", { name: "Update push" });
    await waitFor(() => expect(push).toHaveFocus());
    expect(push.closest("tr")).toHaveClass("pref-table__row--focus");
    expect(screen.getByRole("switch", { name: "Reminder push" }).closest("tr")).not.toHaveClass(
      "pref-table__row--focus",
    );
  });

  it("shows an always-on, disabled in-app switch and an explanation for office users", async () => {
    renderDialog();
    const inApp = await screen.findByRole("switch", { name: "Action needed in the app" });
    expect(inApp).toBeDisabled();
    expect(inApp).toHaveAttribute("aria-checked", "true");
    expect(screen.getAllByText("Always on")).toHaveLength(4);
    expect(screen.getByText(/Push notifications go to the CaneGuard phone app/)).toBeInTheDocument();
  });

  it("toggles push with aria-checked, saves a partial change and confirms with a toast", async () => {
    const user = userEvent.setup();
    renderDialog();
    const push = await screen.findByRole("switch", { name: "Update push" });
    expect(push).toHaveAttribute("aria-checked", "false");

    await user.click(push);

    expect(push).toHaveAttribute("aria-checked", "true");
    await waitFor(() =>
      expect(notificationPreferencesRepository.updatePreferences).toHaveBeenCalledWith({
        categories: { update: { push: true } },
      }),
    );
    expect(await screen.findByRole("status", {})).toHaveTextContent("Update push on");
  });

  it("works from the keyboard", async () => {
    const user = userEvent.setup();
    renderDialog();
    const push = await screen.findByRole("switch", { name: "Advisory push" });
    push.focus();
    await user.keyboard("{Enter}");
    expect(push).toHaveAttribute("aria-checked", "true");
  });

  it("rolls back and says so when the server refuses", async () => {
    const user = userEvent.setup();
    vi.mocked(notificationPreferencesRepository.updatePreferences).mockRejectedValueOnce(new Error("422"));
    renderDialog();
    const push = await screen.findByRole("switch", { name: "Reminder push" });

    await user.click(push);

    await waitFor(() => expect(push).toHaveAttribute("aria-checked", "false"));
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be saved and was undone");
  });

  it("edits quiet hours: the switch and the times", async () => {
    const user = userEvent.setup();
    renderDialog();
    const quiet = await screen.findByRole("switch", { name: "Quiet hours" });
    expect(quiet).toHaveAttribute("aria-checked", "true");
    const group = screen.getByRole("group", { name: "Quiet hours" });
    expect(within(group).getByText(/9:00 PM to 6:00 AM/)).toBeInTheDocument();

    await user.click(quiet);
    await waitFor(() =>
      expect(notificationPreferencesRepository.updatePreferences).toHaveBeenCalledWith({
        quietHours: { enabled: false },
      }),
    );
    expect(within(group).getByLabelText("From")).toBeDisabled();

    await user.click(quiet);
    const from = within(group).getByLabelText("From");
    await waitFor(() => expect(from).toBeEnabled());
    fireEvent.change(from, { target: { value: "22:30" } });
    expect(notificationPreferencesRepository.updatePreferences).not.toHaveBeenLastCalledWith({
      quietHours: { start: "22:30" },
    });
    fireEvent.blur(from);
    await waitFor(() =>
      expect(notificationPreferencesRepository.updatePreferences).toHaveBeenLastCalledWith({
        quietHours: { start: "22:30" },
      }),
    );
  });

  it("formats times as 12-hour with a meridiem", () => {
    expect(to12Hour("21:00")).toBe("9:00 PM");
    expect(to12Hour("06:00")).toBe("6:00 AM");
    expect(to12Hour("00:15")).toBe("12:15 AM");
    expect(to12Hour("12:00")).toBe("12:00 PM");
  });
});
