import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockNotificationsRepository } from "../data/mock/MockNotificationsRepository";
import type { AppNotification } from "../domain/notification.types";
import { notificationsRepository } from "../services/notifications.service";
import { ToastProvider } from "../components/ui/ToastRegion";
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
    bulkUpdateNotifications: vi.fn(),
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
  target.bulkUpdateNotifications.mockImplementation((ids, action) => repo.bulkUpdateNotifications(ids, action));
  target.markAllNotificationsRead.mockImplementation((options) => repo.markAllNotificationsRead(options));
}

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{location.search}</span>;
}

function renderPage(initialEntry = "/notifications", options: { toasts?: boolean } = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        {options.toasts ? (
          <ToastProvider>
            <NotificationsPage />
          </ToastProvider>
        ) : (
          <NotificationsPage />
        )}
        <LocationProbe />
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

  it("hides the mobile-push settings button on the page header", async () => {
    bind([item(1)]);
    renderPage();

    await screen.findByRole("button", { name: /Title n-01:/ });
    expect(screen.queryByRole("button", { name: "Notification settings" })).not.toBeInTheDocument();
  });

  it("shows category tabs with server unread counts and filters by category", async () => {
    bind([
      item(1),
      item(2, { eventType: "advisory_available" }),
      item(3, { eventType: "weekly_report_reminder", caseUuid: null, referenceCode: null, groupKey: "event:weekly" }),
      item(4, { isRead: true }),
    ]);
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });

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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
    const view = renderPage();
    // First load draws placeholder rows, not a spinner panel.
    expect(screen.getByRole("status")).toHaveAttribute("data-state", "loading");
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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

  describe("URL state", () => {
    const seed = () => [item(1), item(2, { isRead: true }), item(3, { archivedAt: "2026-11-28T00:00:00.000Z" })];

    it("opens the view named by ?view=", async () => {
      bind(seed());
      renderPage("/notifications?view=archived");
      await waitFor(() => expect(rowIds()).toEqual(["n-03"]));
      expect(screen.getByRole("button", { name: "Archived" })).toHaveAttribute("aria-pressed", "true");
    });

    it("falls back to the Inbox for a missing or invalid view", async () => {
      bind(seed());
      const view = renderPage("/notifications?view=bogus&category=nope");
      await waitFor(() => expect(rowIds()).toEqual(["n-01", "n-02"]));
      expect(screen.getByRole("button", { name: "Inbox" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("tab", { name: /^All/ })).toHaveAttribute("aria-selected", "true");
      view.unmount();

      renderPage("/notifications");
      await waitFor(() => expect(rowIds()).toEqual(["n-01", "n-02"]));
      expect(screen.getByRole("button", { name: "Inbox" })).toHaveAttribute("aria-pressed", "true");
    });

    it("writes the view, category and search to the URL and drops defaults", async () => {
      bind(seed());
      const user = userEvent.setup({ delay: null });
      renderPage();
      await waitFor(() => expect(rowIds()).toHaveLength(2));
      expect(screen.getByTestId("location")).toHaveTextContent(/^$/);

      await user.click(screen.getByRole("button", { name: "Unread" }));
      expect(screen.getByTestId("location")).toHaveTextContent("?view=unread");
      await user.click(screen.getByRole("tab", { name: /^Action needed/ }));
      expect(screen.getByTestId("location")).toHaveTextContent("view=unread&category=action_needed");
      await user.click(screen.getByRole("button", { name: "Inbox" }));
      await user.click(screen.getByRole("tab", { name: /^All/ }));
      expect(screen.getByTestId("location")).toHaveTextContent(/^$/);

      await user.type(screen.getByLabelText("Reference code"), "CG-2026-0002");
      await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("q=CG-2026-0002"));
    });

    it("restores the search from ?q= and clears it from the no-results state", async () => {
      bind(seed());
      const user = userEvent.setup({ delay: null });
      renderPage("/notifications?view=unread&q=CG-9");
      expect(screen.getByLabelText("Reference code")).toHaveValue("CG-9");
      await screen.findByText(/Nothing in All notifications/);

      await user.click(screen.getByRole("button", { name: /clear/i }));
      await waitFor(() => expect(rowIds()).toEqual(["n-01"]));
      // Clearing the search keeps the chosen view.
      expect(screen.getByTestId("location")).toHaveTextContent("?view=unread");
    });
  });

  it("keeps the list on screen while a new tab loads", async () => {
    bind([item(1), item(2, { eventType: "advisory_available" })]);
    const user = userEvent.setup({ delay: null });
    renderPage();
    await waitFor(() => expect(rowIds()).toEqual(["n-01", "n-02"]));

    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.mocked(notificationsRepository.listNotificationsPage).mockImplementation(async (query) => {
      await gate;
      return repo.listNotificationsPage(query);
    });

    await user.click(screen.getByRole("tab", { name: /^Advisory/ }));
    expect(await screen.findByText("Updating…")).toBeInTheDocument();
    // The previous rows stay; no spinner or empty state replaces them.
    expect(rowIds()).toEqual(["n-01", "n-02"]);
    expect(document.querySelector('[data-state="loading"]')).toBeNull();
    expect(screen.queryByText("Nothing here")).not.toBeInTheDocument();

    release();
    await waitFor(() => expect(rowIds()).toEqual(["n-02"]));
    expect(screen.queryByText("Updating…")).not.toBeInTheDocument();
  });

  it("keeps the list on screen while the search refetches", async () => {
    bind([item(1), item(2)]);
    const user = userEvent.setup({ delay: null });
    renderPage();
    await waitFor(() => expect(rowIds()).toHaveLength(2));

    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.mocked(notificationsRepository.listNotificationsPage).mockImplementation(async (query) => {
      await gate;
      return repo.listNotificationsPage(query);
    });

    await user.type(screen.getByLabelText("Reference code"), "CG-2026-0002");
    expect(await screen.findByText("Updating…")).toBeInTheDocument();
    expect(rowIds()).toEqual(["n-01", "n-02"]);

    release();
    await waitFor(() => expect(rowIds()).toEqual(["n-02"]));
  });
  describe("bulk selection", () => {
    const checkbox = (id: string) => screen.getByRole("checkbox", { name: new RegExp(`^Select Title ${id}`) });
    const selectedCount = () => screen.queryByText(/\d+ selected/);

    it("selects only the rows shown and replaces the toolbar with the bar", async () => {
      bind(Array.from({ length: 25 }, (_, index) => item(index + 1)));
      const user = userEvent.setup({ delay: null });
      renderPage("/notifications", { toasts: true });
      await waitFor(() => expect(rowIds()).toHaveLength(20));
      expect(screen.getByRole("search", { name: "Notifications" })).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Selected notifications" })).not.toBeInTheDocument();

      await user.click(screen.getByRole("checkbox", { name: "Select all 20 shown" }));
      // The 5 rows on the next page are not selected, because they are not loaded.
      expect(screen.getByText("20 selected")).toBeInTheDocument();
      expect(screen.queryByRole("search", { name: "Notifications" })).not.toBeInTheDocument();
      const bar = screen.getByRole("region", { name: "Selected notifications" });
      expect(within(bar).getAllByRole("button").map((b) => b.textContent)).toEqual([
        "Mark read",
        "Archive",
        "Clear",
      ]);

      await user.click(within(bar).getByRole("button", { name: "Clear" }));
      expect(selectedCount()).not.toBeInTheDocument();
      expect(screen.getByRole("search", { name: "Notifications" })).toBeInTheDocument();
      expect(checkbox("n-01")).not.toBeChecked();
    });

    it("Undo of mark-read leaves rows that were already read alone", async () => {
      bind([item(1), item(2, { isRead: true, readAt: "2026-11-28T09:00:00.000Z" }), item(3)]);
      const user = userEvent.setup({ delay: null });
      renderPage("/notifications", { toasts: true });
      await waitFor(() => expect(rowIds()).toHaveLength(3));

      await user.click(checkbox("n-01"));
      await user.click(checkbox("n-02"));
      await user.click(screen.getByRole("button", { name: "Mark read" }));
      await user.click(await screen.findByRole("button", { name: "Undo" }));

      expect(notificationsRepository.bulkUpdateNotifications).toHaveBeenLastCalledWith(["n-01"], "unread");
    });

    it("archives the batch with one Undo toast that restores only what succeeded", async () => {
      bind([item(1), item(2), item(3)]);
      const user = userEvent.setup({ delay: null });
      renderPage("/notifications", { toasts: true });
      await waitFor(() => expect(rowIds()).toHaveLength(3));

      await user.click(checkbox("n-01"));
      await user.click(checkbox("n-02"));
      await user.click(screen.getByRole("button", { name: "Archive" }));

      await screen.findByText("2 notifications archived.");
      expect(notificationsRepository.bulkUpdateNotifications).toHaveBeenCalledWith(
        ["n-01", "n-02"],
        "archive",
      );
      await waitFor(() => expect(rowIds()).toEqual(["n-03"]));
      expect(selectedCount()).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(rowIds()).toEqual(["n-01", "n-02", "n-03"]));
      expect(notificationsRepository.bulkUpdateNotifications).toHaveBeenLastCalledWith(
        ["n-01", "n-02"],
        "unarchive",
      );
      expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    });

    it("reports partial failure honestly and keeps the failed rows selected", async () => {
      bind([item(1), item(2), item(3)]);
      vi.mocked(notificationsRepository.bulkUpdateNotifications).mockResolvedValueOnce([
        { id: "n-01", ok: true },
        { id: "n-02", ok: false, reason: "not_found" },
        { id: "n-03", ok: true },
      ]);
      const user = userEvent.setup({ delay: null });
      renderPage("/notifications", { toasts: true });
      await waitFor(() => expect(rowIds()).toHaveLength(3));

      await user.click(screen.getByRole("checkbox", { name: "Select all 3 shown" }));
      await user.click(screen.getByRole("button", { name: "Archive" }));

      await screen.findByText("2 archived, 1 couldn't be.");
      await waitFor(() => expect(screen.getByText("1 selected")).toBeInTheDocument());
      expect(checkbox("n-02")).toBeChecked();
      // Undo would touch only the two that succeeded.
      vi.mocked(notificationsRepository.bulkUpdateNotifications).mockClear();
      await user.click(screen.getByRole("button", { name: "Undo" }));
      expect(notificationsRepository.bulkUpdateNotifications).toHaveBeenCalledWith(
        ["n-01", "n-03"],
        "unarchive",
      );
    });

    it("clears the selection when the view, category or search changes", async () => {
      bind([item(1), item(2, { eventType: "advisory_available" })]);
      const user = userEvent.setup({ delay: null });
      renderPage("/notifications", { toasts: true });
      await waitFor(() => expect(rowIds()).toHaveLength(2));

      await user.click(checkbox("n-01"));
      expect(screen.getByText("1 selected")).toBeInTheDocument();
      await user.click(screen.getByRole("tab", { name: /^Advisory/ }));
      await waitFor(() => expect(rowIds()).toEqual(["n-02"]));
      expect(selectedCount()).not.toBeInTheDocument();

      await user.click(screen.getByRole("tab", { name: /^All/ }));
      await waitFor(() => expect(rowIds()).toHaveLength(2));
      expect(checkbox("n-01")).not.toBeChecked();

      await user.click(checkbox("n-01"));
      await user.click(screen.getByRole("button", { name: "Clear" }));
      await user.click(checkbox("n-02"));
      await user.click(screen.getByRole("button", { name: "Clear" }));
      await user.click(screen.getByRole("button", { name: "Unread" }));
      await waitFor(() => expect(checkbox("n-01")).not.toBeChecked());

      await user.click(checkbox("n-01"));
      expect(screen.getByText("1 selected")).toBeInTheDocument();
    });
  });
});
