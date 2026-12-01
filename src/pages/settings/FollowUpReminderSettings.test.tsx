import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { axiosClient } from "../../api/axiosClient";
import { FollowUpReminderSettings } from "./FollowUpReminderSettings";

vi.mock("../../config/env", () => ({ env: { dataSource: "api", apiBaseUrl: "http://api.test" } }));
vi.mock("../../api/axiosClient", () => ({ axiosClient: { get: vi.fn(), put: vi.fn() } }));

const data = (value: number, unit: "hours" | "days", extra = {}) => ({
  data: { value, unit, lead_hours: unit === "days" ? value * 24 : value, is_default: value === 1 && unit === "days", default_lead_hours: 24,
    min_lead_hours: 1, max_lead_hours: 168, reminder_time: "08:00", timezone: "Asia/Manila", can_manage: true, ...extra },
});
function renderCard() {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><FollowUpReminderSettings /></QueryClientProvider>);
}

beforeEach(() => {
  vi.mocked(axiosClient.get).mockReset().mockResolvedValue({ data: data(1, "days") });
  vi.mocked(axiosClient.put).mockReset();
});

describe("FollowUpReminderSettings", () => {
  it("shows the default, presets and a 12-hour Manila preview", async () => {
    renderCard();
    expect(await screen.findByRole("button", { name: "1 day (Default)" })).toHaveAttribute("aria-pressed", "true");
    for (const label of ["6 hours", "12 hours", "2 days", "3 days"]) expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    expect(screen.getByTestId("follow-up-preview")).toHaveTextContent(/8:00 AM \(Asia\/Manila\)/);
    expect(screen.getByRole("button", { name: "Save lead time" })).toBeDisabled();
  });

  it("saves a preset in the canonical unit", async () => {
    const user = userEvent.setup();
    vi.mocked(axiosClient.put).mockResolvedValue({ data: data(2, "days") });
    renderCard();
    await user.click(await screen.findByRole("button", { name: "2 days" }));
    await user.click(screen.getByRole("button", { name: "Save lead time" }));
    await waitFor(() => expect(axiosClient.put).toHaveBeenCalledWith("/api/v1/settings/follow-up-reminders", { value: 2, unit: "days" }));
    expect(await screen.findByText(/Inspectors are reminded 2 days before/)).toBeInTheDocument();
  });

  it("rejects values outside 1 to 168 hours and disables saving", async () => {
    const user = userEvent.setup();
    renderCard();
    const input = await screen.findByLabelText(/Custom lead time/);
    await user.clear(input);
    await user.type(input, "8");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter 1 to 7 days.");
    expect(screen.getByRole("button", { name: "Save lead time" })).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: "Hours" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.clear(input);
    await user.type(input, "169");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter 1 to 168 hours.");
  });

  it("resets the draft to 1 day without saving", async () => {
    const user = userEvent.setup();
    vi.mocked(axiosClient.get).mockResolvedValue({ data: data(12, "hours") });
    renderCard();
    await user.click(await screen.findByRole("button", { name: "Reset to 1 day" }));
    expect(screen.getByLabelText(/Custom lead time/)).toHaveValue(1);
    expect(screen.getByRole("radio", { name: "Days" })).toBeChecked();
    expect(axiosClient.put).not.toHaveBeenCalled();
  });

  it("hides the form for a non-manager", async () => {
    vi.mocked(axiosClient.get).mockResolvedValue({ data: data(1, "days", { can_manage: false }) });
    renderCard();
    expect(await screen.findByText("Only an Admin can change this.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save lead time" })).not.toBeInTheDocument();
  });
});
