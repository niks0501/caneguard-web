import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { useAuth } from "../auth/useAuth";
import { ToastProvider } from "../components/ui/ToastRegion";
import * as api from "../services/farmerInquiries.api";
import { adminAccount } from "../test/accountFixtures";
import { FarmerRequestsPage } from "./FarmerRequestsPage";

vi.mock("../auth/useAuth", () => ({ useAuth: vi.fn() }));
vi.mock("../services/farmerInquiries.api", async original => ({ ...await original<typeof api>(), listFarmerInquiries: vi.fn(), listValidatedAdvisories: vi.fn(), getFarmerInquiry: vi.fn(), askForMore: vi.fn(), replyToInquiry: vi.fn() }));

const base: api.FarmerInquiry = {
  uuid: "00000000-0000-4000-8000-000000000601", status: "reviewing", lock_version: 2,
  farmer: { uuid: "00000000-0000-4000-8000-000000000501", name: "Marites Dalisay" },
  barangay: "Aga", landmark: null, concern: "spreading", note: null, ai_hint: null,
  photos: [{ position: 1, url: "/original/1", content_type: "image/jpeg", bytes: 1000 }, { position: 2, url: "/original/2", content_type: "image/jpeg", bytes: 1000 }],
  replies: [], reviewed_by: null, created_at: "2026-11-26T02:14:00.000Z", replied_at: null,
  followups_enabled: true, followups: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  vi.mocked(useAuth).mockReturnValue({ user: adminAccount, status: "authenticated", reason: null, restoreSession: vi.fn(), login: vi.fn(), logout: vi.fn() });
  vi.mocked(api.listValidatedAdvisories).mockResolvedValue([]);
});

it("shows the farmer response after refresh without discarding the reply draft", async () => {
  const answered: api.FarmerInquiry = { ...base, lock_version: 3, followups: [{ uuid: "00000000-0000-4000-8000-000000000701", round: 1, requested: "information", prompt: "When did it start?", state: "answered", created_at: "2026-11-26T02:14:00.000Z", answered_at: "2026-11-26T03:14:00.000Z", withdrawn_at: null, answer: "Last week", missing_information: false, missing_photo: false, photo: null }] };
  const meta = { page: 1, per_page: 25, total: 1, waiting: 1 };
  vi.mocked(api.listFarmerInquiries).mockResolvedValueOnce({ data: [base], meta }).mockResolvedValue({ data: [{ ...base, followup_state: "answered" }], meta });
  vi.mocked(api.getFarmerInquiry).mockResolvedValueOnce(base).mockResolvedValue(answered);
  render(<QueryClientProvider client={new QueryClient()}><ToastProvider><MemoryRouter><FarmerRequestsPage /></MemoryRouter></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup({ delay: null });
  await user.click(await screen.findByRole("button", { name: "Open request from Marites Dalisay" }));
  const dialog = await screen.findByRole("dialog", { name: /Request from Marites/ });
  await user.type(within(dialog).getByLabelText("Note to the farmer"), "Keep this draft");
  await user.click(within(dialog).getByRole("button", { name: "Refresh request" }));
  expect(await within(dialog).findByText("Last week")).toBeInTheDocument();
  expect(await screen.findByText("Farmer responded", { selector: ".request-status-pill" })).toBeInTheDocument();
  expect(within(dialog).getByLabelText("Note to the farmer")).toHaveValue("Keep this draft");
});

it.each(["refresh", "ask"] as const)("keeps the newer answer and version when an older %s completes", async operation => {
  const answered: api.FarmerInquiry = { ...base, lock_version: 4, followups: [{ uuid: "00000000-0000-4000-8000-000000000701", round: 1, requested: "information", prompt: "When did it start?", state: "answered", created_at: null, answered_at: null, withdrawn_at: null, answer: "Last week", missing_information: false, missing_photo: false, photo: null }] };
  let finish!: (value: api.FarmerInquiry) => void;
  const delayed = new Promise<api.FarmerInquiry>(resolve => { finish = resolve; });
  const client = new QueryClient();
  vi.mocked(api.listFarmerInquiries).mockResolvedValue({ data: [base], meta: { page: 1, per_page: 25, total: 1, waiting: 1 } });
  vi.mocked(api.getFarmerInquiry).mockResolvedValueOnce(base).mockImplementation(() => operation === "refresh" ? delayed : Promise.resolve(base));
  vi.mocked(api.askForMore).mockImplementationOnce(() => operation === "ask" ? delayed : Promise.resolve(answered)).mockResolvedValue(answered);
  render(<QueryClientProvider client={client}><ToastProvider><MemoryRouter><FarmerRequestsPage /></MemoryRouter></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup({ delay: null });
  await user.click(await screen.findByRole("button", { name: "Open request from Marites Dalisay" }));
  const dialog = await screen.findByRole("dialog", { name: /Request from Marites/ });
  if (operation === "refresh") {
    await user.click(within(dialog).getByRole("button", { name: "Refresh request" }));
  } else {
    await user.type(within(dialog).getByLabelText("Prompt"), "Show the leaf.");
    await user.click(within(dialog).getByRole("button", { name: "Send ask" }));
  }
  act(() => client.setQueryData(["farmer-inquiry", adminAccount.uuid, base.uuid], answered));
  expect(await within(dialog).findByText("Last week")).toBeInTheDocument();
  await act(async () => { finish(base); await delayed; });
  await waitFor(() => expect(within(dialog).getByRole("button", { name: "Refresh request" })).toBeEnabled());
  expect(within(dialog).getByText("Last week")).toBeInTheDocument();
  const prompt = within(dialog).getByLabelText("Prompt");
  await user.clear(prompt);
  await user.type(prompt, "Please explain.");
  await user.click(within(dialog).getByRole("button", { name: "Send ask" }));
  expect(vi.mocked(api.askForMore).mock.lastCall?.[1].expected_lock_version).toBe(4);
});

it("keeps the final reply draft while showing a follow-up photo in the existing viewer", async () => {
  const item: api.FarmerInquiry = { ...base, followups: [{ uuid: "00000000-0000-4000-8000-000000000701", round: 1, requested: "both", prompt: "Show the leaf underside.", state: "answered", created_at: "2026-11-26T02:14:00.000Z", answered_at: "2026-11-26T03:14:00.000Z", withdrawn_at: null, answer: null, missing_information: true, missing_photo: false, photo: { url: "/followup/1", content_type: "image/jpeg", bytes: 800 } }] };
  vi.mocked(api.listFarmerInquiries).mockResolvedValue({ data: [item], meta: { page: 1, per_page: 25, total: 1, waiting: 1 } });
  vi.mocked(api.getFarmerInquiry).mockResolvedValue(item);
  render(<QueryClientProvider client={new QueryClient()}><ToastProvider><MemoryRouter><FarmerRequestsPage /></MemoryRouter></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup({ delay: null });
  await user.click(await screen.findByRole("button", { name: "Open request from Marites Dalisay" }));
  let dialog = await screen.findByRole("dialog", { name: /Request from Marites/ });
  await user.type(within(dialog).getByLabelText("Note to the farmer"), "Keep this draft");
  expect(within(dialog).getByText("Information not provided")).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Open viewer" }));
  const viewer = await screen.findByRole("dialog", { name: "Farmer photos" });
  await user.click(within(viewer).getByRole("button", { name: "Compare both" }));
  await user.selectOptions(within(viewer).getByLabelText("Compare with"), "2");
  expect(within(viewer).getByRole("img", { name: "Farmer photo 3" })).toHaveAttribute("src", expect.stringContaining("/followup/1"));
  await user.click(within(viewer).getByRole("button", { name: "Back to request" }));
  dialog = await screen.findByRole("dialog", { name: /Request from Marites/ });
  expect(within(dialog).getByLabelText("Note to the farmer")).toHaveValue("Keep this draft");
});

it("refreshes an off-list inquiry in the drawer and retains the reply draft", async () => {
  const answered: api.FarmerInquiry = { ...base, lock_version: 3, followups: [{ uuid: "00000000-0000-4000-8000-000000000701", round: 1, requested: "information", prompt: "When did it start?", state: "answered", created_at: null, answered_at: null, withdrawn_at: null, answer: "Last week", missing_information: false, missing_photo: false, photo: null }] };
  vi.mocked(api.listFarmerInquiries).mockResolvedValue({ data: [], meta: { page: 1, per_page: 25, total: 0, waiting: 0 } });
  vi.mocked(api.getFarmerInquiry).mockResolvedValueOnce(base).mockResolvedValue(answered);
  render(<QueryClientProvider client={new QueryClient()}><ToastProvider><MemoryRouter initialEntries={[`/farmer-requests?request=${base.uuid}`]}><FarmerRequestsPage /></MemoryRouter></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup({ delay: null });
  const dialog = await screen.findByRole("dialog", { name: /Request from Marites/ });
  await user.type(within(dialog).getByLabelText("Note to the farmer"), "Keep this draft");
  await user.click(within(dialog).getByRole("button", { name: "Refresh request" }));
  expect(await within(dialog).findByText("Last week")).toBeInTheDocument();
  expect(within(dialog).getByLabelText("Note to the farmer")).toHaveValue("Keep this draft");
  expect(within(dialog).getByRole("button", { name: "Send reply" })).toBeEnabled();
});

it("keeps an off-list request selected after a transient detail error so it can be retried", async () => {
  vi.mocked(api.listFarmerInquiries).mockResolvedValue({ data: [], meta: { page: 1, per_page: 25, total: 0, waiting: 0 } });
  vi.mocked(api.getFarmerInquiry).mockRejectedValueOnce(new Error("Network unavailable")).mockResolvedValue(base);
  render(<QueryClientProvider client={new QueryClient()}><ToastProvider><MemoryRouter initialEntries={[`/farmer-requests?request=${base.uuid}`]}><FarmerRequestsPage /></MemoryRouter></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup({ delay: null });
  const retry = await screen.findByRole("dialog", { name: "Request could not be loaded" });
  await user.click(within(retry).getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("dialog", { name: /Request from Marites/ })).toBeInTheDocument();
});

it("reconciles an uncertain ask before sending an edited draft as a new round", async () => {
  vi.mocked(api.listFarmerInquiries).mockResolvedValue({ data: [base], meta: { page: 1, per_page: 25, total: 1, waiting: 1 } });
  vi.mocked(api.getFarmerInquiry).mockResolvedValue(base);
  const answered: api.FarmerInquiry = { ...base, lock_version: 4, followups: [{ uuid: "00000000-0000-4000-8000-000000000701", round: 1, requested: "information", prompt: "When did it start?", state: "answered", created_at: null, answered_at: null, withdrawn_at: null, answer: "Last week", missing_information: false, missing_photo: false, photo: null }] };
  vi.mocked(api.askForMore).mockRejectedValueOnce(new Error("Network unavailable")).mockResolvedValueOnce(answered).mockResolvedValueOnce(answered);
  render(<QueryClientProvider client={new QueryClient()}><ToastProvider><MemoryRouter><FarmerRequestsPage /></MemoryRouter></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup({ delay: null });
  await user.click(await screen.findByRole("button", { name: "Open request from Marites Dalisay" }));
  const dialog = await screen.findByRole("dialog", { name: /Request from Marites/ });
  const prompt = within(dialog).getByLabelText("Prompt");
  await user.type(prompt, "When did it start?");
  await user.click(within(dialog).getByRole("button", { name: "Send ask" }));
  const retry = await within(dialog).findByRole("region", { name: "Original ask awaiting retry" });
  await user.type(prompt, " Please explain.");
  expect(within(retry).getByText("Request: Information")).toBeInTheDocument();
  expect(within(retry).getByText("When did it start?")).toBeInTheDocument();
  expect(within(retry).getByText(/can send this original ask/)).toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "Send ask" })).toBeDisabled();
  await user.click(within(retry).getByRole("button", { name: "Retry original ask" }));
  expect(await within(dialog).findByText("Last week")).toBeInTheDocument();
  expect(prompt).toHaveValue("When did it start? Please explain.");
  expect(vi.mocked(api.askForMore).mock.calls[1][1].client_uuid).toBe(vi.mocked(api.askForMore).mock.calls[0][1].client_uuid);
  await user.click(within(dialog).getByRole("button", { name: "Send ask" }));
  expect(vi.mocked(api.askForMore).mock.calls[2][1].client_uuid).not.toBe(vi.mocked(api.askForMore).mock.calls[1][1].client_uuid);
  expect(vi.mocked(api.askForMore).mock.calls[2][1].prompt).toBe("When did it start? Please explain.");
});

it("keeps the selected follow-up photo when Check Again arrives", async () => {
  const round: NonNullable<api.FarmerInquiry["followups"]>[number] = { uuid: "00000000-0000-4000-8000-000000000701", round: 1, requested: "photo", prompt: "Show the leaf.", state: "answered", created_at: null, answered_at: null, withdrawn_at: null, answer: null, missing_information: false, missing_photo: false, photo: { url: "/followup/1", content_type: "image/jpeg", bytes: 800 } };
  const initial: api.FarmerInquiry = { ...base, photos: [base.photos[0]], followups: [round] };
  const refreshed: api.FarmerInquiry = { ...initial, lock_version: 3, photos: base.photos };
  vi.mocked(api.listFarmerInquiries).mockResolvedValue({ data: [initial], meta: { page: 1, per_page: 25, total: 1, waiting: 1 } });
  vi.mocked(api.getFarmerInquiry).mockResolvedValueOnce(initial).mockResolvedValue(refreshed);
  render(<QueryClientProvider client={new QueryClient()}><ToastProvider><MemoryRouter><FarmerRequestsPage /></MemoryRouter></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup({ delay: null });
  await user.click(await screen.findByRole("button", { name: "Open request from Marites Dalisay" }));
  const dialog = await screen.findByRole("dialog", { name: /Request from Marites/ });
  await user.click(within(dialog).getByRole("button", { name: /Follow-up photo · round 1/ }));
  await user.click(within(dialog).getByRole("button", { name: "Refresh request" }));
  expect(await within(dialog).findByRole("img", { name: "Farmer photo 3" })).toHaveAttribute("src", expect.stringContaining("/followup/1"));
  expect(within(dialog).getByRole("button", { name: /Follow-up photo · round 1/ })).toHaveAttribute("aria-pressed", "true");
});

it("chooses the next waiting request from the list refreshed after sending", async () => {
  const first = { ...base, uuid: "00000000-0000-4000-8000-000000000602", farmer: { ...base.farmer, name: "First farmer" } };
  const next = { ...base, uuid: "00000000-0000-4000-8000-000000000603", farmer: { ...base.farmer, name: "Next farmer" } };
  const meta = { page: 1, per_page: 25, total: 3, waiting: 3 };
  vi.mocked(api.listFarmerInquiries).mockResolvedValueOnce({ data: [base, first, next], meta }).mockResolvedValue({ data: [{ ...base, status: "replied" }, { ...first, followup_state: "waiting" }, next], meta });
  vi.mocked(api.getFarmerInquiry).mockImplementation(async uuid => uuid === next.uuid ? next : base);
  vi.mocked(api.replyToInquiry).mockResolvedValue({ ...base, status: "replied", lock_version: 3 });
  render(<QueryClientProvider client={new QueryClient()}><ToastProvider><MemoryRouter><FarmerRequestsPage /></MemoryRouter></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup({ delay: null });
  await user.click(await screen.findByRole("button", { name: "Open request from Marites Dalisay" }));
  const dialog = await screen.findByRole("dialog", { name: /Request from Marites/ });
  await user.type(within(dialog).getByLabelText("Note to the farmer"), "Please check again.");
  await user.click(within(dialog).getByRole("button", { name: "Send & next waiting" }));
  expect(await screen.findByRole("dialog", { name: "Request from Next farmer" })).toBeInTheDocument();
});
