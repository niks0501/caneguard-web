import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockNotificationsRepository } from "../data/mock/MockNotificationsRepository";
import type { AppNotification } from "../domain/notification.types";
import { notificationsRepository } from "../services/notifications.service";
import { NotificationsPage } from "./NotificationsPage";

vi.mock("../services/notificationPreferences.service", () => ({
  notificationPreferencesRepository: {
    getPreferences: vi.fn().mockResolvedValue({
      categories: {
        action_needed: { inApp: true, push: false },
        advisory: { inApp: true, push: false },
        update: { inApp: true, push: false },
        reminder: { inApp: true, push: false },
      },
      quietHours: { enabled: true, start: "21:00", end: "06:00", timezone: "Asia/Manila" },
    }),
    updatePreferences: vi.fn(),
  },
}));

vi.mock("../services/notifications.service", () => ({
  notificationsRepository: {
    listNotifications: vi.fn(),
    listNotificationsPage: vi.fn(),
    markNotificationRead: vi.fn(),
    updateNotification: vi.fn(),
    markAllNotificationsRead: vi.fn(),
  },
}));

function item(index: number, overrides: Partial<AppNotification> = {}): AppNotification {
  const id = `n-${String(index).padStart(2, "0")}`;
  return {
    id,
    eventType: "new_case_submitted",
    title: `Title ${id}`,
    message: `Message ${id}`,
    caseUuid: `case-${index}`,
    referenceCode: `CG-2026-${String(index).padStart(4, "0")}`,
    isRead: false,
    readAt: null,
    createdAt: new Date(Date.UTC(2026, 10, 28, 10, 0, 0) - index * 60_000).toISOString(),
    ...overrides,
  };
}

let repo: MockNotificationsRepository;

function bind(seed: AppNotification[]) {
  repo = new MockNotificationsRepository(seed);
  const target = vi.mocked(notificationsRepository);
  target.listNotifications.mockImplementation((limit) => repo.listNotifications(limit));
  target.listNotificationsPage.mockImplementation((query) => repo.listNotificationsPage(query));
  target.markNotificationRead.mockImplementation((id) => repo.markNotificationRead(id));
  target.updateNotification.mockImplementation((id, update) => repo.updateNotification(id, update));
  target.markAllNotificationsRead.mockImplementation((options) => repo.markAllNotificationsRead(options));
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <NotificationsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const rowIds = () =>
  screen
    .queryAllByRole("button")
    .filter((el) => el.hasAttribute("data-notification-id"))
    .map((el) => el.getAttribute("data-notification-id"));

describe("NotificationsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens notification settings from the page header", async () => {
    bind([item(1)]);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Notification settings" }));
    expect(await screen.findByRole("dialog", { name: "Notification settings" })).toBeInTheDocument();
    expect(await screen.findByRole("switch", { name: "Update push" })).toBeInTheDocument();
  });

  it("shows category tabs with server unread counts and filters by category", async () => {
    bind([
      item(1),
      item(2, { eventType: "advisory_available" }),
      item(3, { eventType: "weekly_report_reminder", caseUuid: null, referenceCode: null, groupKey: "event:weekly" }),
      item(4, { isRead: true }),
    ]);
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("button", { name: /Title n-01:/ });
    const tabs = screen.getAllByRole("tab").map((tab) => tab.textContent);
    expect(tabs).toEqual(["All3", "Action needed1", "Advisory1", "Update0", "Reminder1"]);

    await user.click(screen.getByRole("tab", { name: /^Advisory/ }));
    await waitFor(() => expect(rowIds()).toEqual(["n-02"]));
    expect(notificationsRepository.listNotificationsPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ category: "advisory", perPage: 20 }),
    );
  });

  it("switches between the Unread and Archived views", async () => {
    bind([item(1), item(2, { isRead: true }), item(3, { archivedAt: "2026-11-28T00:00:00.000Z" })]);
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(rowIds()).toEqual(["n-01", "n-02"]));

    await user.click(screen.getByRole("button", { name: "Unread" }));
    await waitFor(() => expect(rowIds()).toEqual(["n-01"]));

    await user.click(screen.getByRole("button", { name: "Archived" }));
    await waitFor(() => expect(rowIds()).toEqual(["n-03"]));
  });

  it("searches by reference code after a pause", async () => {
    bind([item(1), item(2)]);
    renderPage();
    await waitFor(() => expect(rowIds()).toHaveLength(2));
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Reference code"), "CG-2026-0002");
    expect(notificationsRepository.listNotificationsPage).not.toHaveBeenCalledWith(
      expect.objectContaining({ caseQuery: "CG-2026-0002" }),
    );
    await waitFor(() => expect(rowIds()).toEqual(["n-02"]));
    expect(notificationsRepository.listNotificationsPage).toHaveBeenCalledWith(
      expect.objectContaining({ caseQuery: "CG-2026-0002" }),
    );
    // Typing does not fire one request per keystroke.
    const queried = vi
      .mocked(notificationsRepository.listNotificationsPage)
      .mock.calls.filter(([query]) => query.caseQuery);
    expect(queried).toHaveLength(1);
  });

  it("loads more with the cursor", async () => {
    bind(Array.from({ length: 25 }, (_, index) => item(index + 1)));
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(rowIds()).toHaveLength(20));

    await user.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() => expect(rowIds()).toHaveLength(25));
    expect(notificationsRepository.listNotificationsPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: "20" }),
    );
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("shows empty, no-result and error states", async () => {
    bind([]);
    const user = userEvent.setup();
    const view = renderPage();
    expect(screen.getByText("Loading notifications...")).toBeInTheDocument();
    await screen.findByText(/No notifications yet/);

    await user.type(screen.getByLabelText("Reference code"), "CG-9");
    await screen.findByText(/Nothing in All notifications/);
    view.unmount();

    vi.mocked(notificationsRepository.listNotificationsPage).mockRejectedValue(new Error("down"));
    renderPage();
    expect(await screen.findByText(/could not be loaded/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Try again|Retry/i })).toBeInTheDocument();
  });

  it("archives with an Undo toast and restores on Undo", async () => {
    bind([item(1), item(2), item(3)]);
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(rowIds()).toHaveLength(3));

    await user.click(screen.getByRole("button", { name: /More actions for Title n-01/ }));
    await user.click(screen.getByRole("menuitem", { name: "Archive" }));

    await waitFor(() => expect(rowIds()).toEqual(["n-02", "n-03"]));
    expect(notificationsRepository.updateNotification).toHaveBeenCalledWith("n-01", { archived: true });
    expect(screen.getByRole("status")).toHaveTextContent("Notification archived");
    await waitFor(() => expect(screen.getByRole("button", { name: /Title n-02:/ })).toHaveFocus());

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(notificationsRepository.updateNotification).toHaveBeenLastCalledWith("n-01", { archived: false });
    await waitFor(() => expect(rowIds()).toEqual(["n-01", "n-02", "n-03"]));
  });

  it("rolls an archive back and says so when the server refuses", async () => {
    bind([item(1), item(2)]);
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(rowIds()).toHaveLength(2));
    vi.mocked(notificationsRepository.updateNotification).mockRejectedValue(new Error("nope"));

    await user.click(screen.getByRole("button", { name: /More actions for Title n-01/ }));
    await user.click(screen.getByRole("menuitem", { name: "Archive" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("could not be updated");
    await waitFor(() => expect(rowIds()).toEqual(["n-01", "n-02"]));
    // The tab count is back as well.
    expect(screen.getByRole("tab", { name: /^All/ })).toHaveTextContent("2");
  });

  it("marks an item read optimistically from the menu and updates the counts", async () => {
    bind([item(1), item(2)]);
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(rowIds()).toHaveLength(2));

    await user.click(screen.getByRole("button", { name: /More actions for Title n-01/ }));
    await user.click(screen.getByRole("menuitem", { name: "Mark as read" }));

    expect(notificationsRepository.updateNotification).toHaveBeenCalledWith("n-01", { isRead: true });
    await waitFor(() => expect(screen.getByRole("tab", { name: /^All/ })).toHaveTextContent("1"));
    expect(within(screen.getByRole("tab", { name: /^Action needed/ })).getByText("1")).toBeInTheDocument();
  });

  it("auto-dismisses the archive toast", async () => {
    bind([item(1), item(2)]);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderPage();
    await waitFor(() => expect(rowIds()).toHaveLength(2));

    await user.click(screen.getByRole("button", { name: /More actions for Title n-01/ }));
    await user.click(screen.getByRole("menuitem", { name: "Archive" }));
    expect(await screen.findByText("Notification archived")).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(6100);
    });
    expect(screen.queryByText("Notification archived")).not.toBeInTheDocument();
  });
});
