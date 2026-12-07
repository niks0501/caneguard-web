import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router";
import { ToastProvider } from "../ui/ToastRegion";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/ApiError";
import { useAuth } from "../../auth/useAuth";
import * as api from "../../services/farmerBroadcasts.api";
import { adminAccount } from "../../test/accountFixtures";
import { FarmerBroadcastsSection } from "./FarmerBroadcastsSection";

vi.mock("../../auth/useAuth", () => ({ useAuth: vi.fn() }));
vi.mock("../../services/farmerBroadcasts.api", async (original) => ({
  ...await original<typeof api>(),
  listFarmerBroadcasts: vi.fn(),
  publishFarmerBroadcast: vi.fn(),
  retireFarmerBroadcast: vi.fn(),
  listValidatedAdvisories: vi.fn(),
  translateFarmerBroadcast: vi.fn(),
}));

const advisory = {
  uuid: "00000000-0000-4000-8000-000000000801",
  code: "ADV-SMUT-01",
  title: "Smut care",
  content: "Cut and bag shoots.",
  status: "validated",
};

const live: api.FarmerBroadcast = {
  uuid: "00000000-0000-4000-8000-000000000901",
  advisory: { uuid: advisory.uuid, code: advisory.code, title: advisory.title },
  headline_tl: "Paalala sa Smut",
  headline_en: "Smut reminder",
  body_tl: "Putulin at ibalot ang may itim na usbong.",
  body_en: "Cut and bag shoots with black whips.",
  barangays: ["Aga", "Banilad"],
  published_at: "2026-11-26T02:00:00.000Z",
  expires_at: "2026-12-10T02:00:00.000Z",
  retired_at: null,
  live: true,
  reach: 19,
};

const withdrawn: api.FarmerBroadcast = {
  ...live,
  uuid: "00000000-0000-4000-8000-000000000902",
  headline_tl: "Binawing paalala",
  headline_en: "Withdrawn alert",
  barangays: null,
  retired_at: "2026-11-27T04:00:00.000Z",
  live: false,
  reach: 42,
};

const reachMeta: api.BroadcastReachMeta = {
  total_verified_farmers: 42,
  unhomed_farmers: 3,
  barangay_counts: {
    Aga: 12,
    Banilad: 7,
    Tumalim: 0,
  },
};

function LocationProbe() {
  return <output data-testid="location">{useLocation().search}</output>;
}

function renderSection(entry = "/farmer-broadcasts") {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <MemoryRouter initialEntries={[entry]}>
          <FarmerBroadcastsSection />
          <LocationProbe />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("Barangay broadcasts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      user: adminAccount,
      status: "authenticated",
      reason: null,
      restoreSession: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
    });
    vi.mocked(api.listFarmerBroadcasts).mockResolvedValue({ items: [live], meta: reachMeta });
    vi.mocked(api.listValidatedAdvisories).mockResolvedValue([advisory]);
  });

  it("lists broadcasts with their barangays and how many farmers they reach", async () => {
    renderSection();
    const table = await screen.findByRole("table", { name: "Barangay broadcasts" });
    expect(within(table).getByText("Aga, Banilad")).toBeInTheDocument();
    expect(within(table).getByText("19")).toBeInTheDocument();
    expect(within(table).getByText("Live")).toBeInTheDocument();
  });

  it("requires confirmation before withdrawing a live broadcast", async () => {
    vi.mocked(api.retireFarmerBroadcast).mockResolvedValue({
      ...live,
      live: false,
      retired_at: "2026-11-26T03:00:00.000Z",
    });
    renderSection();
    const user = userEvent.setup({ delay: null });
    await user.click(await screen.findByRole("button", { name: "Withdraw Smut reminder" }));

    expect(api.retireFarmerBroadcast).not.toHaveBeenCalled();
    const confirmDialog = await screen.findByRole("dialog", { name: "Withdraw broadcast" });
    expect(within(confirmDialog).getByText("Smut reminder")).toBeInTheDocument();
    expect(within(confirmDialog).getByText(/19 verified farmers/)).toBeInTheDocument();

    await user.click(within(confirmDialog).getByRole("button", { name: "Keep live" }));
    expect(api.retireFarmerBroadcast).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Withdraw Smut reminder" }));
    const reopenedDialog = await screen.findByRole("dialog", { name: "Withdraw broadcast" });
    await user.click(within(reopenedDialog).getByRole("button", { name: "Confirm withdraw" }));

    await waitFor(() => expect(api.retireFarmerBroadcast).toHaveBeenCalledWith(live.uuid));
    expect(await screen.findByText("Broadcast withdrawn.")).toBeInTheDocument();
  });

  it("filters broadcasts by status and search and opens the full bilingual message modal", async () => {
    vi.mocked(api.listFarmerBroadcasts).mockResolvedValue({ items: [live, withdrawn], meta: reachMeta });
    renderSection();
    const user = userEvent.setup({ delay: null });

    await screen.findByRole("table", { name: "Barangay broadcasts" });
    expect(screen.getByText("Smut reminder")).toBeInTheDocument();
    expect(screen.getByText("Withdrawn alert")).toBeInTheDocument();

    const statusFilters = screen.getByRole("group", { name: "Filter broadcasts by status" });
    await user.click(within(statusFilters).getByRole("button", { name: /Withdrawn/i }));
    expect(screen.getByTestId("location")).toHaveTextContent("?status=withdrawn");
    expect(screen.queryByText("Smut reminder")).not.toBeInTheDocument();
    expect(screen.getByText("Withdrawn alert")).toBeInTheDocument();

    await user.click(within(statusFilters).getByRole("button", { name: /^All/i }));
    await user.type(screen.getByRole("searchbox", { name: "Search broadcasts" }), "Banilad");
    expect(screen.getByText("Smut reminder")).toBeInTheDocument();
    expect(screen.queryByText("Withdrawn alert")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("?q=Banilad"));

    await user.click(screen.getByRole("button", { name: "View Smut reminder" }));
    const viewer = await screen.findByRole("dialog", { name: "Broadcast message" });
    expect(within(viewer).getByText("Putulin at ibalot ang may itim na usbong.")).toBeInTheDocument();
    expect(within(viewer).getByText("Cut and bag shoots with black whips.")).toBeInTheDocument();
    await user.click(within(viewer).getByRole("button", { name: "Done" }));
  });

  it("restores the status pill and search from the URL and resets them from the empty state", async () => {
    vi.mocked(api.listFarmerBroadcasts).mockResolvedValue({ items: [live], meta: reachMeta });
    renderSection("/farmer-broadcasts?status=withdrawn&q=zzz");
    const user = userEvent.setup({ delay: null });
    expect(await screen.findByText("No broadcasts match the current filter.")).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search broadcasts" })).toHaveValue("zzz");
    await user.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(await screen.findByRole("table", { name: "Barangay broadcasts" })).toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent(/^$/);
  });

  it("shows an error alert with retry when the validated advisory library fails to load", async () => {
    vi.mocked(api.listValidatedAdvisories)
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce([advisory]);
    renderSection();
    const user = userEvent.setup({ delay: null });

    await user.click(await screen.findByRole("button", { name: "Publish broadcast" }));
    const dialog = await screen.findByRole("dialog", { name: "Publish broadcast" });

    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent("Validated advisories could not be loaded.");
    const retryButton = within(alert).getByRole("button", { name: "Retry advisories" });

    await user.click(retryButton);
    await waitFor(() =>
      expect(within(dialog).getByRole("option", { name: /ADV-SMUT-01/ })).toBeInTheDocument(),
    );
    expect(within(dialog).queryByText("Validated advisories could not be loaded.")).not.toBeInTheDocument();
  });

  it("publishes to selected barangays with live reach estimate, searchable picker, phone preview, and missing-field hints", async () => {
    vi.mocked(api.publishFarmerBroadcast).mockResolvedValue(live);
    renderSection();
    const user = userEvent.setup({ delay: null });
    await user.click(await screen.findByRole("button", { name: "Publish broadcast" }));
    const dialog = await screen.findByRole("dialog", { name: "Publish broadcast" });
    const publish = within(dialog).getByRole("button", { name: "Publish" });

    expect(publish).toBeDisabled();
    expect(within(dialog).getByText(/Required before publishing:/)).toHaveTextContent("validated advisory");
    expect(within(dialog).getByText(/Estimated reach: 42 verified farmers across all barangays/)).toBeInTheDocument();

    await user.selectOptions(await within(dialog).findByLabelText("Validated advisory"), advisory.uuid);
    expect(within(dialog).getByLabelText("Headline (English)")).toHaveValue("Smut care");
    expect(publish).toBeDisabled();

    await user.type(within(dialog).getByLabelText("Headline (Tagalog)"), "Paalala sa Smut");
    await user.type(within(dialog).getByLabelText("Message (Tagalog)"), "Putulin ang usbong");

    // Live phone preview shows Tagalog by default and switches to English on demand.
    const preview = within(dialog).getByRole("region", { name: "Farmer phone preview" });
    expect(within(preview).getByText("Paalala sa Smut")).toBeInTheDocument();
    expect(within(preview).getByText("Putulin ang usbong")).toBeInTheDocument();
    await user.click(within(preview).getByRole("button", { name: "English" }));
    expect(within(preview).getByText("Smut care")).toBeInTheDocument();
    expect(within(preview).getByText("Cut and bag shoots.")).toBeInTheDocument();

    await user.click(within(dialog).getByLabelText("Selected barangays"));
    expect(publish).toBeDisabled();
    expect(within(dialog).getByText(/Select at least one barangay to estimate farmer reach/)).toBeInTheDocument();

    await user.type(within(dialog).getByRole("searchbox", { name: "Search barangays" }), "Aga");
    expect(within(dialog).queryByLabelText("Banilad")).not.toBeInTheDocument();
    await user.click(within(dialog).getByLabelText("Aga"));
    expect(within(dialog).getByText(/Estimated reach: 12 verified farmers across 1 selected barangay/)).toBeInTheDocument();
    expect(within(dialog).getByText("1 of 42 selected")).toBeInTheDocument();

    await user.click(publish);
    await waitFor(() =>
      expect(api.publishFarmerBroadcast).toHaveBeenCalledWith({
        advisory_uuid: advisory.uuid,
        headline_tl: "Paalala sa Smut",
        headline_en: "Smut care",
        body_tl: "Putulin ang usbong",
        body_en: "Cut and bag shoots.",
        all_barangays: false,
        barangays: ["Aga"],
        expires_in_days: 14,
      }),
    );
    expect(await screen.findByText("Broadcast published.")).toBeInTheDocument();
  });

  it("says broadcasts are paused, and disables Publish, when the list answers 503", async () => {
    vi.mocked(api.listFarmerBroadcasts).mockRejectedValue(new ApiError("paused", { status: 503, code: "FEATURE_PAUSED" }));
    renderSection();
    expect(await screen.findByText(api.BROADCASTS_PAUSED)).toBeInTheDocument();
    expect(screen.queryByText("Broadcasts could not be loaded.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publish broadcast" })).toBeDisabled();
  });

  it("says when the list is capped at the latest 50", async () => {
    const many = Array.from({ length: api.BROADCAST_HISTORY_CAP }, (_, index) => ({ ...live, uuid: `00000000-0000-4000-8000-${String(index + 1000).padStart(12, "0")}` }));
    vi.mocked(api.listFarmerBroadcasts).mockResolvedValue({ items: many, meta: reachMeta });
    renderSection();
    expect(await screen.findByText(/Showing the latest 50 broadcasts/)).toBeInTheDocument();
  });

  it("warns that unhomed farmers are missed by selected barangays", async () => {
    renderSection();
    const user = userEvent.setup({ delay: null });
    await user.click(await screen.findByRole("button", { name: "Publish broadcast" }));
    const dialog = await screen.findByRole("dialog", { name: "Publish broadcast" });
    expect(within(dialog).queryByText(/have no home barangay/)).not.toBeInTheDocument();
    await user.click(within(dialog).getByLabelText("Selected barangays"));
    expect(within(dialog).getByText(/3 verified farmers have no home barangay/)).toBeInTheDocument();
  });

  it("holds Publish when the advisory changes after Tagalog was written, until the Tagalog is checked", async () => {
    const other = { ...advisory, uuid: "00000000-0000-4000-8000-000000000812", code: "ADV-RUST-01", title: "Rust care", content: "Remove rusty leaves." };
    vi.mocked(api.listValidatedAdvisories).mockResolvedValue([advisory, other]);
    renderSection();
    const user = userEvent.setup({ delay: null });
    await user.click(await screen.findByRole("button", { name: "Publish broadcast" }));
    const dialog = await screen.findByRole("dialog", { name: "Publish broadcast" });
    await user.selectOptions(await within(dialog).findByLabelText("Validated advisory"), advisory.uuid);
    await user.type(within(dialog).getByLabelText("Headline (Tagalog)"), "Paalala");
    await user.type(within(dialog).getByLabelText("Message (Tagalog)"), "Putulin");
    expect(within(dialog).getByRole("button", { name: "Publish" })).toBeEnabled();

    await user.selectOptions(within(dialog).getByLabelText("Validated advisory"), other.uuid);
    expect(within(dialog).getByText(/This Tagalog may describe the previous one/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Publish" })).toBeDisabled();

    await user.click(within(dialog).getByRole("button", { name: "Tagalog still fits" }));
    expect(within(dialog).getByRole("button", { name: "Publish" })).toBeEnabled();
  });

  it("blocks Publish when the advisory text pre-filled into English is over the 2,000 cap", async () => {
    vi.mocked(api.listValidatedAdvisories).mockResolvedValue([{ ...advisory, content: "x".repeat(2001) }]);
    renderSection();
    const user = userEvent.setup({ delay: null });
    await user.click(await screen.findByRole("button", { name: "Publish broadcast" }));
    const dialog = await screen.findByRole("dialog", { name: "Publish broadcast" });
    await user.selectOptions(await within(dialog).findByLabelText("Validated advisory"), advisory.uuid);
    await user.type(within(dialog).getByLabelText("Headline (Tagalog)"), "Paalala");
    await user.type(within(dialog).getByLabelText("Message (Tagalog)"), "Putulin");
    expect(within(dialog).getByRole("button", { name: "Publish" })).toBeDisabled();
    expect(within(dialog).getByText(/an English message under 2,000 characters/)).toBeInTheDocument();
  });

  it("does not bring typed search back after Reset filters is clicked before the debounce", async () => {
    renderSection();
    const user = userEvent.setup({ delay: null });
    await screen.findByRole("table", { name: "Barangay broadcasts" });
    await user.type(screen.getByRole("searchbox", { name: "Search broadcasts" }), "zzz");
    await user.click(await screen.findByRole("button", { name: "Reset filters" }));
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(screen.getByTestId("location")).toHaveTextContent(/^$/);
    expect(screen.getByRole("searchbox", { name: "Search broadcasts" })).toHaveValue("");
    expect(await screen.findByRole("table", { name: "Barangay broadcasts" })).toBeInTheDocument();
  });

  it("labels a broadcast stopped by a retired advisory as paused, not ended, while its dates are still open", async () => {
    const stopped = { ...live, uuid: "00000000-0000-4000-8000-000000000903", headline_en: "Stopped alert", live: false, retired_at: null, expires_at: "2999-01-01T00:00:00.000Z" };
    const expired = { ...live, uuid: "00000000-0000-4000-8000-000000000904", headline_en: "Old alert", live: false, retired_at: null, expires_at: "2020-01-01T00:00:00.000Z" };
    vi.mocked(api.listFarmerBroadcasts).mockResolvedValue({ items: [stopped, expired], meta: reachMeta });
    renderSection();
    const table = await screen.findByRole("table", { name: "Barangay broadcasts" });
    const rows = within(table).getAllByRole("row");
    expect(within(rows[1]).getByText("Paused — advisory retired")).toBeInTheDocument();
    expect(within(rows[2]).getByText("Ended")).toBeInTheDocument();
  });

  it("translates English into Tagalog and sends machine_translated on publish", async () => {
    vi.mocked(api.translateFarmerBroadcast).mockResolvedValue({
      headline: "Suriin ang mga dahon",
      body: "Putulin ang mga dahong may kalawang.",
      target_lang: "tl",
    });
    vi.mocked(api.publishFarmerBroadcast).mockResolvedValue({ ...live, machine_translated: "tl" });
    renderSection();
    const user = userEvent.setup({ delay: null });

    await user.click(await screen.findByRole("button", { name: "Publish broadcast" }));
    const dialog = await screen.findByRole("dialog", { name: "Publish broadcast" });
    await user.selectOptions(await within(dialog).findByLabelText("Validated advisory"), advisory.uuid);

    await user.click(within(dialog).getByRole("button", { name: "Translate from English" }));
    expect(await within(dialog).findByLabelText("Headline (Tagalog)")).toHaveValue("Suriin ang mga dahon");
    expect(within(dialog).getByLabelText("Message (Tagalog)")).toHaveValue("Putulin ang mga dahong may kalawang.");

    await user.click(within(dialog).getByRole("button", { name: "Publish" }));
    expect(api.publishFarmerBroadcast).toHaveBeenCalledWith(
      expect.objectContaining({ machine_translated: "tl" }),
    );
  });

  it("shows an error and keeps typed text when translation fails", async () => {
    vi.mocked(api.translateFarmerBroadcast).mockRejectedValue(new Error("Translation service is unavailable."));
    renderSection();
    const user = userEvent.setup({ delay: null });

    await user.click(await screen.findByRole("button", { name: "Publish broadcast" }));
    const dialog = await screen.findByRole("dialog", { name: "Publish broadcast" });
    await user.selectOptions(await within(dialog).findByLabelText("Validated advisory"), advisory.uuid);

    await user.click(within(dialog).getByRole("button", { name: "Translate from English" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Translation service is unavailable.");
    expect(within(dialog).getByLabelText("Headline (English)")).toHaveValue(advisory.title);
  });
});
