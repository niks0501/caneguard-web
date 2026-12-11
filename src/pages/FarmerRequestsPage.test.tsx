import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, RouterProvider, createMemoryRouter, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/ApiError";
import { useAuth } from "../auth/useAuth";
import { ToastProvider } from "../components/ui/ToastRegion";
import { UnsavedWorkProvider } from "../components/ui/UnsavedWorkGuard";
import { LIST_PREFERENCES_STORAGE_KEY } from "../components/ui/listPreferences";
import * as api from "../services/farmerInquiries.api";
import { adminAccount } from "../test/accountFixtures";
import { FarmerRequestsPage } from "./FarmerRequestsPage";

vi.mock("../auth/useAuth", () => ({ useAuth: vi.fn() }));
vi.mock("../services/farmerInquiries.api", async original => ({ ...await original<typeof api>(), listFarmerInquiries: vi.fn(), exportFarmerInquiries: vi.fn(), getFarmerInquiry: vi.fn(), startInquiryReview: vi.fn(), replyToInquiry: vi.fn(), listValidatedAdvisories: vi.fn() }));
const base: api.FarmerInquiry = {
  uuid: "00000000-0000-4000-8000-000000000601", status: "new", lock_version: 1, farmer: { uuid: "00000000-0000-4000-8000-000000000501", name: "Marites Dalisay" },
  barangay: "Lumbangan", landmark: "Tabing sapa", concern: "spreading", note: "May itim na usbong", ai_hint: { label: "smut", confidence_percent: 91, verified: false },
  photos: [{ position: 1, url: "/api/v1/farmer-inquiries/x/photos/1", content_type: "image/jpeg", bytes: 1000 }], replies: [], reviewed_by: null, created_at: "2026-11-26T02:14:00.000Z", replied_at: null,
};
const replied: api.FarmerInquiry = { ...base, uuid: "00000000-0000-4000-8000-000000000602", farmer: { ...base.farmer, name: "Danilo Cruz" }, status: "replied", lock_version: 3, replies: [{ uuid: "00000000-0000-4000-8000-000000000701", kind: "note", body: "Looks fine", advisory_title: null, created_at: null, author_name: "Reviewer" }] };
const advisory = { uuid: "00000000-0000-4000-8000-000000000801", code: "ADV-SMUT-01", title: "Smut care", content: "Cut and bag shoots.", status: "validated" };
function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.search}</output>;
}
function renderPage(entry = "/farmer-requests") {
  return render(<QueryClientProvider client={new QueryClient()}><ToastProvider><MemoryRouter initialEntries={[entry]}><FarmerRequestsPage /><LocationProbe /></MemoryRouter></ToastProvider></QueryClientProvider>);
}
const search = () => screen.getByTestId("location").textContent;
describe("Farmer requests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    vi.mocked(useAuth).mockReturnValue({ user: adminAccount, status: "authenticated", reason: null, restoreSession: vi.fn(), login: vi.fn(), logout: vi.fn() });
    vi.mocked(api.listFarmerInquiries).mockResolvedValue({ data: [base, replied], meta: { page: 1, per_page: 25, total: 2, waiting: 1 } });
    vi.mocked(api.listValidatedAdvisories).mockResolvedValue([advisory]);
    vi.mocked(api.getFarmerInquiry).mockResolvedValue(base);
  });
  it("lists requests with an unverified AI hint and says they are outside cases and reports", async () => {
    renderPage();
    const table = await screen.findByRole("table", { name: "Farmer requests" });
    expect(within(table).getByRole("columnheader", { name: "AI hint (unverified)" })).toBeInTheDocument();
    expect(within(table).getAllByText("AI · Smut", { selector: "span" })).toHaveLength(2);
    expect(screen.getByText(/1 waiting for a reply\. Not part of cases, maps or reports\./)).toBeInTheDocument();
  });
  it("filters with status pills and a barangay select, saves them in the URL and returns to page one", async () => {
    renderPage("/farmer-requests?page=3");
    await screen.findByText("Marites Dalisay");
    const user = userEvent.setup({ delay: null });
    const pills = screen.getByRole("group", { name: "Filter requests by status" });
    await user.click(within(pills).getByRole("button", { name: "New" }));
    expect(within(pills).getByRole("button", { name: "New" })).toHaveAttribute("aria-pressed", "true");
    await user.selectOptions(screen.getByLabelText("Barangay"), "Aga");
    await waitFor(() => expect(api.listFarmerInquiries).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, status: "new", barangay: "Aga", sort: "waiting" }), expect.anything()));
    expect(search()).toBe("?status=new&barangay=Aga");
    const chips = screen.getByRole("group", { name: "Applied:" });
    expect(within(chips).getByRole("button", { name: /Status: New/ })).toBeInTheDocument();
    await user.click(within(chips).getByRole("button", { name: /Barangay: Aga/ }));
    await waitFor(() => expect(search()).toBe("?status=new"));
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(search()).toBe(""));
  });
  it("offers Clear filters when nothing matches", async () => {
    vi.mocked(api.listFarmerInquiries).mockResolvedValue({ data: [], meta: { page: 1, per_page: 25, total: 0, waiting: 0 } });
    renderPage("/farmer-requests?status=reviewing&barangay=Aga");
    expect(await screen.findByText("No farmer requests match these filters")).toBeInTheDocument();
    await userEvent.setup({ delay: null }).click(screen.getAllByRole("button", { name: "Clear filters" })[0]);
    await waitFor(() => expect(search()).toBe(""));
  });
  it("sends the sort from the URL, or the remembered one when the URL has none", async () => {
    window.localStorage.setItem(LIST_PREFERENCES_STORAGE_KEY, JSON.stringify({ version: 1, lists: { "farmer-requests": { sort: "-created_at" } } }));
    renderPage();
    await screen.findByText("Marites Dalisay");
    expect(api.listFarmerInquiries).toHaveBeenLastCalledWith(expect.objectContaining({ sort: "-created_at" }), expect.anything());
  });
  it("changes the sort from the select, saves it in the URL, returns to page 1 and sends it to the API", async () => {
    const user = userEvent.setup({ delay: null });
    renderPage("/farmer-requests?page=3");
    await screen.findByText("Marites Dalisay");
    const sort = screen.getByLabelText("Sort by");
    expect(within(sort).getAllByRole("option").map(node => node.textContent)).toEqual(["Waiting longest", "Newest first"]);
    expect(sort).toHaveValue("waiting");
    await user.selectOptions(sort, "-created_at");
    await waitFor(() => expect(api.listFarmerInquiries).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, sort: "-created_at" }), expect.anything()));
    expect(search()).toBe("?sort=-created_at");
    await user.selectOptions(screen.getByLabelText("Sort by"), "waiting");
    await waitFor(() => expect(api.listFarmerInquiries).toHaveBeenLastCalledWith(expect.objectContaining({ sort: "waiting" }), expect.anything()));
  });
  it("searches farmer and landmark through the URL, sends it as search and shows a removable chip", async () => {
    const user = userEvent.setup({ delay: null });
    renderPage("/farmer-requests?page=2");
    await screen.findByText("Marites Dalisay");
    await user.type(screen.getByRole("searchbox", { name: "Search farmer or landmark" }), "tabing");
    await waitFor(() => expect(api.listFarmerInquiries).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, search: "tabing" }), expect.anything()));
    expect(search()).toBe("?q=tabing");
    const chips = screen.getByRole("group", { name: "Applied:" });
    await user.click(within(chips).getByRole("button", { name: /Search: tabing/ }));
    await waitFor(() => expect(search()).toBe(""));
    expect(screen.getByRole("searchbox", { name: "Search farmer or landmark" })).toHaveValue("");
  });
  it("shows status counts that add up in All, readable as 'New, 9', and none when counts are absent", async () => {
    vi.mocked(api.listFarmerInquiries).mockResolvedValue({ data: [base], meta: { page: 1, per_page: 25, total: 46, waiting: 12, counts: { new: 9, reviewing: 3, replied: 34 } } });
    const view = renderPage();
    const pills = await screen.findByRole("group", { name: "Filter requests by status" });
    expect(await within(pills).findByRole("button", { name: "All, 46" })).toBeInTheDocument();
    expect(within(pills).getByRole("button", { name: "New, 9" })).toBeInTheDocument();
    expect(within(pills).getByRole("button", { name: "Reviewing, 3" })).toBeInTheDocument();
    expect(within(pills).getByRole("button", { name: "Replied, 34" })).toBeInTheDocument();
    view.unmount();
    vi.mocked(api.listFarmerInquiries).mockResolvedValue({ data: [base], meta: { page: 1, per_page: 25, total: 1, waiting: 1 } });
    renderPage();
    const bare = await screen.findByRole("group", { name: "Filter requests by status" });
    await screen.findByText("Marites Dalisay");
    expect(within(bare).getAllByRole("button").map(node => node.textContent)).toEqual(["All", "New", "Reviewing", "Replied"]);
  });
  it("highlights the URL search in the farmer, barangay and landmark cells", async () => {
    renderPage("/farmer-requests?q=lumb");
    const table = await screen.findByRole("table", { name: "Farmer requests" });
    expect(within(table).getAllByText("Lumb", { selector: "mark" }).length).toBeGreaterThan(0);
    expect(api.listFarmerInquiries).toHaveBeenLastCalledWith(expect.objectContaining({ search: "lumb" }), expect.anything());
  });
  it("shows how long open requests have waited and marks the overdue ones", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      vi.setSystemTime(new Date("2026-11-26T02:14:00.000Z").getTime() + 7 * 86_400_000 + 60_000);
      renderPage();
      const table = await screen.findByRole("table", { name: "Farmer requests" });
      const [openRow, repliedRow] = within(table).getAllByRole("row").slice(1);
      expect(within(openRow).getByText(/7 days/)).toBeInTheDocument();
      expect(within(openRow).getByText("Overdue")).toBeInTheDocument();
      expect(within(repliedRow).queryByText("Overdue")).not.toBeInTheDocument();
      expect(repliedRow.querySelector('td[data-label="Waiting"]')).toHaveTextContent(/^Replied/);
    } finally {
      vi.useRealTimers();
    }
  });
  it("opens a request from anywhere on its row, saves it as ?request= and removes it on close", async () => {
    renderPage("/farmer-requests?status=new");
    const user = userEvent.setup({ delay: null });
    await user.click(await screen.findByText("Marites Dalisay"));
    const dialog = await screen.findByRole("dialog");
    expect(search()).toBe(`?status=new&request=${base.uuid}`);
    expect(api.getFarmerInquiry).toHaveBeenCalledWith(base.uuid);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(search()).toBe("?status=new");
  });
  it("loads a linked request by id when it is not on the current page", async () => {
    const elsewhere = { ...base, uuid: "00000000-0000-4000-8000-000000000603", farmer: { ...base.farmer, name: "Far Away" } };
    vi.mocked(api.getFarmerInquiry).mockResolvedValue(elsewhere);
    renderPage(`/farmer-requests?page=2&request=${elsewhere.uuid}`);
    const dialog = await screen.findByRole("dialog", { name: "Request from Far Away" });
    expect(api.getFarmerInquiry).toHaveBeenCalledWith(elsewhere.uuid);
    expect(within(dialog).getByRole("button", { name: "Send reply" })).toBeInTheDocument();
    expect(search()).toBe(`?page=2&request=${elsewhere.uuid}`);
  });
  it("says a missing or inaccessible request is unavailable and removes the parameter", async () => {
    vi.mocked(api.getFarmerInquiry).mockRejectedValue(new ApiError("Not found", { status: 404 }));
    renderPage("/farmer-requests?request=00000000-0000-4000-8000-000000000999");
    expect(await screen.findByText("That request isn't available")).toBeInTheDocument();
    await waitFor(() => expect(search()).toBe(""));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("treats a link whose id is not a UUID as unavailable", async () => {
    renderPage("/farmer-requests?request=nope");
    expect(await screen.findByText("That request isn't available")).toBeInTheDocument();
    await waitFor(() => expect(search()).toBe(""));
    expect(api.getFarmerInquiry).not.toHaveBeenCalled();
  });
  it("closes a clean reply dialog without asking", async () => {
    renderPage(`/farmer-requests?request=${base.uuid}`);
    const user = userEvent.setup({ delay: null });
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
  it.each([
    ["Cancel", async (user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) => { await user.click(within(dialog).getByRole("button", { name: "Cancel" })); }],
    ["Escape", async (user: ReturnType<typeof userEvent.setup>) => { await user.keyboard("{Escape}"); }],
    ["the backdrop", async (user: ReturnType<typeof userEvent.setup>) => { await user.click(document.querySelector(".modal-backdrop") as HTMLElement); }],
  ])("warns before %s discards a typed note, focusing Keep editing first", async (_name, leave) => {
    renderPage(`/farmer-requests?request=${base.uuid}`);
    const user = userEvent.setup({ delay: null });
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Note to the farmer"), "Draft note");
    await leave(user, dialog);
    const confirm = await screen.findByRole("dialog", { name: "Discard your reply?" });
    expect(within(confirm).getByRole("button", { name: "Keep editing" })).toHaveFocus();
    await user.click(within(confirm).getByRole("button", { name: "Keep editing" }));
    expect(await screen.findByLabelText("Note to the farmer")).toHaveValue("Draft note");
    expect(search()).toBe(`?request=${base.uuid}`);
    await leave(user, await screen.findByRole("dialog"));
    await user.click(await screen.findByRole("button", { name: "Discard reply" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(search()).toBe("");
  });
  it("also warns for a chosen advisory with no note", async () => {
    renderPage(`/farmer-requests?request=${base.uuid}`);
    const user = userEvent.setup({ delay: null });
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(await within(dialog).findByLabelText("Validated advisory"), advisory.uuid);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(await screen.findByRole("dialog", { name: "Discard your reply?" })).toBeInTheDocument();
  });
  it("blocks the browser Back button while a reply is typed, and lets it through once discarded", async () => {
    const router = createMemoryRouter([{ path: "/farmer-requests", element: <UnsavedWorkProvider><FarmerRequestsPage /></UnsavedWorkProvider> }], { initialEntries: ["/farmer-requests", `/farmer-requests?request=${base.uuid}`], initialIndex: 1 });
    render(<QueryClientProvider client={new QueryClient()}><ToastProvider><RouterProvider router={router} /></ToastProvider></QueryClientProvider>);
    const user = userEvent.setup({ delay: null });
    const dialog = await screen.findByRole("dialog", { name: /Request from/ });
    await user.type(within(dialog).getByLabelText("Note to the farmer"), "Draft note");
    await router.navigate(-1);
    const guard = await screen.findByRole("dialog", { name: "Discard unsaved changes?" });
    expect(router.state.location.search).toBe(`?request=${base.uuid}`);
    expect(within(guard).getByRole("button", { name: "Stay on this page" })).toHaveFocus();
    await user.click(within(guard).getByRole("button", { name: "Discard and leave" }));
    await waitFor(() => expect(router.state.location.search).toBe(""));
  });
  it("replies with a validated advisory and a note using the loaded version", async () => {
    vi.mocked(api.replyToInquiry).mockResolvedValue({ ...base, status: "replied", lock_version: 2 });
    renderPage();
    const user = userEvent.setup({ delay: null });
    await user.click(await screen.findByRole("button", { name: "Open request from Marites Dalisay" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("img", { name: "Farmer photo 1" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Send reply" })).toBeDisabled();
    await user.selectOptions(await within(dialog).findByLabelText("Validated advisory"), advisory.uuid);
    await user.type(within(dialog).getByLabelText("Note to the farmer"), "Check nearby plants");
    await user.click(within(dialog).getByRole("button", { name: "Send reply" }));
    await waitFor(() => expect(api.replyToInquiry).toHaveBeenCalledWith(base.uuid, { expected_lock_version: 1, advisory_uuid: advisory.uuid, body: "Check nearby plants" }));
    expect(await screen.findByText("Reply sent.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
  it("previews the advisory text that will be sent, apart from the note", async () => {
    renderPage();
    const user = userEvent.setup({ delay: null });
    await user.click(await screen.findByRole("button", { name: "Open request from Marites Dalisay" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByTestId("advisory-preview")).not.toBeInTheDocument();
    await user.selectOptions(await within(dialog).findByLabelText("Validated advisory"), advisory.uuid);
    expect(within(dialog).getByTestId("advisory-preview")).toHaveTextContent("Cut and bag shoots.");
    await user.type(within(dialog).getByLabelText("Note to the farmer"), "Own note");
    expect(within(dialog).getByTestId("advisory-preview")).toHaveTextContent("Cut and bag shoots.");
    expect(within(dialog).getByTestId("advisory-preview")).not.toHaveTextContent("Own note");
  });
  it("keeps the draft when starting review moves the request out of the list", async () => {
    vi.mocked(api.startInquiryReview).mockResolvedValue({ ...base, status: "reviewing", lock_version: 2 });
    vi.mocked(api.listFarmerInquiries).mockResolvedValueOnce({ data: [base], meta: { page: 1, per_page: 25, total: 1, waiting: 1 } }).mockResolvedValue({ data: [], meta: { page: 1, per_page: 25, total: 0, waiting: 0 } });
    renderPage();
    const user = userEvent.setup({ delay: null });
    await user.click(await screen.findByRole("button", { name: "Open request from Marites Dalisay" }));
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(await within(dialog).findByLabelText("Validated advisory"), advisory.uuid);
    await user.type(within(dialog).getByLabelText("Note to the farmer"), "Keep this note");
    await user.click(within(dialog).getByRole("button", { name: "Start reviewing" }));
    await screen.findByText("No farmer requests.");
    expect(api.startInquiryReview).toHaveBeenCalledWith(base.uuid, 1);
    expect(within(dialog).getByLabelText("Note to the farmer")).toHaveValue("Keep this note");
    expect(within(dialog).getByLabelText("Validated advisory")).toHaveValue(advisory.uuid);
  });
  it("keeps the draft on conflict and uses the latest version on an explicit retry", async () => {
    vi.mocked(api.replyToInquiry)
      .mockRejectedValueOnce(new ApiError("This request changed.", { status: 409 }))
      .mockResolvedValueOnce({ ...base, status: "replied", lock_version: 3 });
    vi.mocked(api.getFarmerInquiry).mockResolvedValue({ ...base, status: "reviewing", lock_version: 2 });
    renderPage();
    const user = userEvent.setup({ delay: null });
    await user.click(await screen.findByRole("button", { name: "Open request from Marites Dalisay" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Note to the farmer"), "Hello");
    await user.click(within(dialog).getByRole("button", { name: "Send reply" }));
    expect(await within(dialog).findByText("This request changed. Review the latest details before sending.")).toBeInTheDocument();
    expect(api.getFarmerInquiry).toHaveBeenCalledWith(base.uuid);
    expect(within(dialog).getByLabelText("Note to the farmer")).toHaveValue("Hello");
    await user.click(within(dialog).getByRole("button", { name: "Send reply" }));
    expect(await screen.findByText("Reply sent.")).toBeInTheDocument();
    expect(api.replyToInquiry).toHaveBeenLastCalledWith(base.uuid, { expected_lock_version: 2, body: "Hello" });
  });
  it("shows a replied request read-only with the reply", async () => {
    vi.mocked(api.getFarmerInquiry).mockResolvedValue(replied);
    renderPage();
    await userEvent.setup({ delay: null }).click(await screen.findByRole("button", { name: "Open request from Danilo Cruz" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Looks fine/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Send reply" })).not.toBeInTheDocument();
  });
  it("exports the current URL filters, not a page, and reports the result", async () => {
    const create = vi.fn(() => "blob:csv");
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    vi.mocked(api.exportFarmerInquiries).mockResolvedValue({ blob: new Blob(["a,b"], { type: "text/csv" }), filename: "caneguard-farmer-requests-2026-12-04.csv" });
    renderPage("/farmer-requests?status=new&barangay=Aga&q=maria&sort=-created_at&page=3");
    await screen.findByText("Marites Dalisay");
    await userEvent.click(screen.getByText("Export", { selector: "summary span" }));
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() => expect(api.exportFarmerInquiries).toHaveBeenCalledWith({ status: "new", barangay: "Aga", sort: "-created_at", search: "maria" }));
    expect(await screen.findByText("Farmer requests CSV downloaded for the current filters.")).toBeInTheDocument();
    expect(create).toHaveBeenCalledOnce();
    expect(clicked.mock.instances[0]).toHaveProperty("download", "caneguard-farmer-requests-2026-12-04.csv");
  });
  it("shows a toast when the export fails", async () => {
    vi.mocked(api.exportFarmerInquiries).mockRejectedValue(new Error("boom"));
    renderPage();
    await screen.findByText("Marites Dalisay");
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(await screen.findByText("The CSV could not be downloaded. Try again.")).toBeInTheDocument();
  });
  it("says farmer requests are paused when the list answers 503 FEATURE_PAUSED", async () => {
    vi.mocked(api.listFarmerInquiries).mockRejectedValue(new ApiError("This feature is paused.", { status: 503, code: "FEATURE_PAUSED" }));
    renderPage();
    expect(await screen.findByText(api.FARMER_REQUESTS_PAUSED)).toBeInTheDocument();
    expect(screen.queryByText("Farmer requests could not be loaded.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeDisabled();
  });
  it("says the export is paused on 503", async () => {
    vi.mocked(api.exportFarmerInquiries).mockRejectedValue(new ApiError("paused", { status: 503 }));
    renderPage();
    await screen.findByText("Marites Dalisay");
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(await screen.findByText(api.FARMER_REQUESTS_PAUSED)).toBeInTheDocument();
  });
  it("opens a photo larger, falls back to a link when it will not load, and returns to the request", async () => {
    renderPage();
    await userEvent.click(await screen.findByText("Marites Dalisay"));
    const dialog = await screen.findByRole("dialog", { name: /Request from Marites/ });
    await userEvent.click(within(dialog).getByRole("button", { name: "Open viewer" }));
    const lightbox = await screen.findByRole("dialog", { name: "Farmer photos" });
    fireEvent.error(within(lightbox).getByRole("img", { name: "Farmer photo 1" }));
    expect(within(lightbox).getByRole("link", { name: "Open in new tab" })).toBeInTheDocument();
    await userEvent.click(within(lightbox).getByRole("button", { name: "Back to request" }));
    expect(await screen.findByRole("dialog", { name: /Request from Marites/ })).toBeInTheDocument();
  });
  it("keeps the selected scan, advisory, draft and opener focus after comparing photos", async () => {
    const request = { ...base, photos: [base.photos[0], { position: 2, url: "/api/v1/farmer-inquiries/x/photos/2", content_type: "image/jpeg", bytes: 10 }] };
    vi.mocked(api.listFarmerInquiries).mockResolvedValue({ data: [request], meta: { page: 1, per_page: 25, total: 1, waiting: 1 } });
    vi.mocked(api.getFarmerInquiry).mockResolvedValue(request);
    const user = userEvent.setup({ delay: null });
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Open request from Marites Dalisay" }));
    let dialog = await screen.findByRole("dialog", { name: /Request from Marites/ });
    await user.selectOptions(await within(dialog).findByLabelText("Validated advisory"), advisory.uuid);
    await user.type(within(dialog).getByLabelText("Note to the farmer"), "Draft note");
    await user.click(within(dialog).getByRole("button", { name: "2 · Check Again" }));
    await user.click(within(dialog).getByRole("button", { name: "Open viewer" }));
    const viewer = await screen.findByRole("dialog", { name: "Farmer photos" });
    expect(within(viewer).getByText("2 of 2 · Check Again")).toBeInTheDocument();
    await user.click(within(viewer).getByRole("button", { name: "Compare both" }));
    expect(within(viewer).getByText("Comparing 2 photos")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    dialog = await screen.findByRole("dialog", { name: /Request from Marites/ });
    expect(within(dialog).getByRole("button", { name: "Open viewer" })).toHaveFocus();
    expect(within(dialog).getByRole("button", { name: "2 · Check Again" })).toHaveAttribute("aria-pressed", "true");
    expect(within(dialog).getByLabelText("Validated advisory")).toHaveValue(advisory.uuid);
    expect(within(dialog).getByLabelText("Note to the farmer")).toHaveValue("Draft note");
    expect(api.startInquiryReview).not.toHaveBeenCalled();
    expect(api.replyToInquiry).not.toHaveBeenCalled();
  });
  it("shows concern, photo count, reviewer name and RSSI hint label in rows", async () => {
    vi.mocked(api.listFarmerInquiries).mockResolvedValue({
      data: [
        { ...base, status: "reviewing", reviewed_by: "Ofelia Cruz", ai_hint: { label: "rssi", confidence_percent: 84, verified: false }, photos: [base.photos[0], { position: 2, url: "/api/v1/farmer-inquiries/x/photos/2", content_type: "image/jpeg", bytes: 10 }] },
      ],
      meta: { page: 1, per_page: 25, total: 1, waiting: 1 },
    });
    renderPage();
    expect(await screen.findByText(/Spreading to other leaves · 2 photos/)).toBeInTheDocument();
    expect(screen.getByText("AI · RSSI")).toBeInTheDocument();
    expect(screen.getByText("Ofelia Cruz")).toBeInTheDocument();
  });
  it("supports keyboard row open, Prev/Next stepper, photo tabs, advisory toggle and Send & next waiting", async () => {
    const user = userEvent.setup();
    const secondRow = { ...base, uuid: "00000000-0000-4000-8000-000000000102", farmer: { uuid: "00000000-0000-4000-8000-000000000202", name: "Pedro Santos" } };
    vi.mocked(api.getFarmerInquiry).mockImplementation(async uuid => uuid === secondRow.uuid ? secondRow : { ...base, photos: [base.photos[0], { position: 2, url: "/api/v1/farmer-inquiries/x/photos/2", content_type: "image/jpeg", bytes: 10 }] });
    vi.mocked(api.listFarmerInquiries).mockResolvedValue({
      data: [
        { ...base, photos: [base.photos[0], { position: 2, url: "/api/v1/farmer-inquiries/x/photos/2", content_type: "image/jpeg", bytes: 10 }] },
        secondRow,
      ],
      meta: { page: 1, per_page: 25, total: 2, waiting: 2 },
    });
    renderPage();
    const firstRowEl = (await screen.findByText("Marites Dalisay")).closest("tr")!;
    firstRowEl.focus();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog", { name: /Request from Marites/ });
    await user.click(within(dialog).getByRole("button", { name: "2 · Check Again" }));
    expect(within(dialog).getByAltText("Farmer photo 2")).toBeInTheDocument();

    await user.selectOptions(within(dialog).getByLabelText("Validated advisory"), "00000000-0000-4000-8000-000000000801");
    await user.click(within(dialog).getByRole("button", { name: "Show full" }));
    expect(within(dialog).getByRole("button", { name: "Collapse" })).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText("Note to the farmer"), "Hello");
    expect(within(dialog).getByText("5/1,000")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Send & next waiting" }));
    expect(await screen.findByRole("dialog", { name: /Request from Pedro Santos/ })).toBeInTheDocument();
  });
});
