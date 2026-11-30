import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppNotification } from "../../domain/notification.types";
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
  useUpdateNotification,
} from "../../hooks/useNotifications";
import { NotificationBell } from "./NotificationBell";

vi.mock("../../hooks/useNotifications", () => ({
  useMarkAllNotificationsRead: vi.fn(),
  useMarkNotificationRead: vi.fn(),
  useNotifications: vi.fn(),
  useUpdateNotification: vi.fn(),
}));

vi.mock("../notifications/NotificationPreferencesDialog", () => ({
  NotificationPreferencesDialog: ({
    onClose,
    initialCategory,
  }: {
    onClose: () => void;
    initialCategory?: string;
  }) => (
    <div role="dialog" aria-label="Notification settings dialog" data-initial-category={initialCategory}>
      <button type="button" onClick={onClose}>
        Close settings
      </button>
    </div>
  ),
}));

const notifications: AppNotification[] = [
  {
    id: "notification-1",
    eventType: "new_case_submitted",
    title: "New case ready for review",
    message: "CG-20260817-ABCD was submitted and is ready for review.",
    caseUuid: "report-1",
    referenceCode: "CG-20260817-ABCD",
    isRead: false,
    readAt: null,
    createdAt: "2026-08-17T10:00:00.000Z",
  },
  {
    id: "notification-2",
    eventType: "new_case_submitted",
    title: "New case ready for review",
    message: "CG-20260817-EFGH was submitted and is ready for review.",
    caseUuid: "report-2",
    referenceCode: "CG-20260817-EFGH",
    isRead: true,
    readAt: "2026-08-17T09:00:00.000Z",
    createdAt: "2026-08-17T08:00:00.000Z",
  },
  {
    id: "notification-3",
    eventType: "follow_up_due",
    title: "Field visit overdue",
    message: "The target visit date for CG-20260817-IJKL passed on 2026-07-22; field validation is still incomplete.",
    caseUuid: "report-3",
    referenceCode: "CG-20260817-IJKL",
    isRead: true,
    readAt: "2026-07-22T09:00:00.000Z",
    createdAt: "2026-07-22T08:00:00.000Z",
  },
  {
    id: "notification-4",
    eventType: "advisory_available",
    title: "New office advisory",
    message: "Office guidance is available for CG-20260817-MNOP: Spray plan 2026-07-22.",
    caseUuid: "report-4",
    referenceCode: "CG-20260817-MNOP",
    isRead: true,
    readAt: "2026-07-25T09:00:00.000Z",
    createdAt: "2026-07-25T08:00:00.000Z",
  },
];

const GENERATED_AT = "2026-11-29T06:48:48.272901Z";

function renderBell() {
  return render(
    <MemoryRouter>
      <NotificationBell />
    </MemoryRouter>,
  );
}

describe("NotificationBell", () => {
  const refetch = vi.fn();
  const markRead = vi.fn();
  const markAllRead = vi.fn();
  const updateNotification = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    refetch.mockResolvedValue(undefined);
    markRead.mockResolvedValue(notifications[0]);
    markAllRead.mockResolvedValue(undefined);
    updateNotification.mockResolvedValue(undefined);
    vi.mocked(useUpdateNotification).mockReturnValue({
      mutateAsync: updateNotification,
    } as never);
    vi.mocked(useNotifications).mockReturnValue({
      data: { notifications, unreadCount: 1, generatedAt: GENERATED_AT },
      isFetching: false,
      isPending: false,
      isError: false,
      refetch,
    } as never);
    vi.mocked(useMarkNotificationRead).mockReturnValue({
      mutateAsync: markRead,
      isPending: false,
      isError: false,
    } as never);
    vi.mocked(useMarkAllNotificationsRead).mockReturnValue({
      mutateAsync: markAllRead,
      isPending: false,
      isError: false,
    } as never);
  });

  it("opens notification settings from the panel header and returns focus to the bell", async () => {
    const user = userEvent.setup();
    renderBell();
    const bell = screen.getByRole("button", { name: "Notifications, 1 unread" });
    await user.click(bell);

    await user.click(screen.getByRole("button", { name: "Notification settings" }));
    expect(screen.queryByRole("dialog", { name: "Notifications" })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Notification settings dialog" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Close settings" }));
    expect(bell).toHaveFocus();
  });

  it("shows unread count, marks an item read, and keeps the center explicit", async () => {
    const user = userEvent.setup();
    renderBell();

    const bell = screen.getByRole("button", {
      name: "Notifications, 1 unread",
    });
    await user.click(bell);

    expect(screen.getByRole("dialog", { name: "Notifications" })).toBeInTheDocument();
    expect(screen.getByText("1 unread item")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /New case ready for review: CG-20260817-ABCD/ })).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", {
        name: /New case ready for review: CG-20260817-ABCD/,
      }),
    );

    expect(markRead).toHaveBeenCalledWith("notification-1");
  });

  it("shows a server visit date in a notification as a calendar day", async () => {
    const user = userEvent.setup();
    renderBell();
    await user.click(screen.getByRole("button", { name: /Notifications/ }));

    const item = screen.getByRole("button", {
      name: /Field visit overdue: The target visit date for CG-20260817-IJKL passed on Jul 22, 2026/,
    });
    expect(item).toHaveTextContent("passed on Jul 22, 2026");
    expect(item).not.toHaveTextContent("2026-07-22");
  });

  it("keeps a date inside an advisory title exactly as the server sent it", async () => {
    const user = userEvent.setup();
    renderBell();
    await user.click(screen.getByRole("button", { name: /Notifications/ }));

    const item = screen.getByRole("button", {
      name: /New office advisory: Office guidance is available for CG-20260817-MNOP: Spray plan 2026-07-22/,
    });
    expect(item).toHaveTextContent("Spray plan 2026-07-22");
  });

  it("provides an explicit Mark all as read action that defers the call for the undo window", async () => {
    const user = userEvent.setup();
    renderBell();
    await user.click(screen.getByRole("button", { name: /Notifications/ }));
    await user.click(screen.getByRole("button", { name: "Mark all as read" }));

    expect(markAllRead).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("1 marked as read");
  });

  it("labels unread rows accessibly and shows a dot instead of Unread text", async () => {
    const user = userEvent.setup();
    renderBell();
    await user.click(screen.getByRole("button", { name: /Notifications/ }));

    expect(
      screen.getByRole("button", { name: /^Unread\. New case ready for review: CG-20260817-ABCD/ }),
    ).toBeInTheDocument();
    const list = document.querySelector(".notification-list") as HTMLElement;
    expect(within(list).queryByText("Unread")).not.toBeInTheDocument();
  });

  it("filters by tab and shows counts and empty states", async () => {
    const user = userEvent.setup();
    renderBell();
    await user.click(screen.getByRole("button", { name: /Notifications/ }));

    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "All4",
      "Unread1",
      "Action needed1",
      "Reminders0",
    ]);

    await user.click(screen.getByRole("tab", { name: /^Unread/ }));
    expect(
      screen.getAllByRole("button").filter((el) => el.hasAttribute("data-notification-id")),
    ).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Field visit overdue/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /^Reminders/ }));
    expect(screen.getByText(/You're all caught up/)).toBeInTheDocument();
  });

  it("moves between rows with arrow keys, Home and End", async () => {
    const user = userEvent.setup();
    renderBell();
    await user.click(screen.getByRole("button", { name: /Notifications/ }));

    const rows = screen
      .getAllByRole("button")
      .filter((el) => el.hasAttribute("data-notification-id"));
    expect(rows).toHaveLength(4);
    expect(rows.filter((row) => row.tabIndex === 0)).toHaveLength(1);

    rows[0].focus();
    await user.keyboard("{ArrowDown}");
    expect(rows[1]).toHaveFocus();
    await user.keyboard("{End}");
    expect(rows[3]).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(rows[2]).toHaveFocus();
    await user.keyboard("{Home}");
    expect(rows[0]).toHaveFocus();
    expect(rows[0].tabIndex).toBe(0);
    expect(rows[1].tabIndex).toBe(-1);
  });

  it("closes on Escape and returns focus to the bell", async () => {
    const user = userEvent.setup();
    renderBell();
    const bell = screen.getByRole("button", { name: /Notifications/ });
    await user.click(bell);
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(bell).toHaveFocus();
  });

  it("groups rows under day headers with a time element", async () => {
    const user = userEvent.setup();
    renderBell();
    await user.click(screen.getByRole("button", { name: /Notifications/ }));

    expect(screen.getByRole("heading", { name: "Older" })).toBeInTheDocument();
    const row = screen.getByRole("button", { name: /New case ready for review: CG-20260817-ABCD/ });
    const time = within(row).getByText("Aug 17, 2026");
    expect(time.tagName).toBe("TIME");
    expect(time).toHaveAttribute("datetime", "2026-08-17T10:00:00.000Z");
    expect(time).toHaveAttribute("title", expect.stringContaining("Aug 17, 2026"));
  });

  it("prefixes the document title with the unread count and restores it", () => {
    document.title = "CaneGuard";
    const { unmount } = renderBell();
    expect(document.title).toBe("(1) CaneGuard");
    unmount();
    expect(document.title).toBe("CaneGuard");
  });

  it("announces notifications that arrive after the first load only", () => {
    const view = renderBell();
    const live = () => document.querySelector("[aria-live='polite']");
    expect(live()).toHaveTextContent("");

    const arrived: AppNotification = {
      ...notifications[0],
      id: "notification-9",
      title: "Details received",
    };
    vi.mocked(useNotifications).mockReturnValue({
      data: { notifications: [arrived, ...notifications], unreadCount: 2 },
      isFetching: false,
      isPending: false,
      isError: false,
      refetch,
    } as never);
    view.rerender(
      <MemoryRouter>
        <NotificationBell />
      </MemoryRouter>,
    );

    expect(live()).toHaveTextContent("1 new notification: Details received");
  });

  describe("mark all as read with Undo", () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    async function clickMarkAll() {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderBell();
      await user.click(screen.getByRole("button", { name: /Notifications/ }));
      await user.click(screen.getByRole("button", { name: "Mark all as read" }));
      return user;
    }

    it("shows a toast, then sends the mutation only after 5 seconds", async () => {
      await clickMarkAll();

      expect(screen.getByRole("status")).toHaveTextContent("1 marked as read");
      expect(screen.getByText("All caught up")).toBeInTheDocument();
      expect(markAllRead).not.toHaveBeenCalled();

      await act(async () => {
        vi.advanceTimersByTime(4900);
      });
      expect(markAllRead).not.toHaveBeenCalled();

      await act(async () => {
        vi.advanceTimersByTime(200);
      });
      expect(markAllRead).toHaveBeenCalledOnce();
    });

    it("sends the watermark of the feed the user was looking at", async () => {
      await clickMarkAll();
      // A refetch during the Undo window must not move the watermark.
      vi.mocked(useNotifications).mockReturnValue({
        data: { notifications, unreadCount: 1, generatedAt: "2026-11-29T06:49:00.000000Z" },
        isFetching: false,
        isPending: false,
        isError: false,
        refetch,
      } as never);
      await act(async () => {
        vi.advanceTimersByTime(5100);
      });

      expect(markAllRead).toHaveBeenCalledWith({ before: GENERATED_AT });
    });

    it("Undo cancels the call and restores the unread state", async () => {
      const user = await clickMarkAll();
      await user.click(screen.getByRole("button", { name: "Undo" }));

      expect(screen.getByText("1 unread item")).toBeInTheDocument();
      await act(async () => {
        vi.advanceTimersByTime(10_000);
      });
      expect(markAllRead).not.toHaveBeenCalled();
    });

    it("sends immediately when the page is hidden", async () => {
      await clickMarkAll();
      act(() => {
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          get: () => "hidden",
        });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "visible",
      });

      expect(markAllRead).toHaveBeenCalledOnce();
    });

    it("sends immediately on unmount", async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const view = renderBell();
      await user.click(screen.getByRole("button", { name: /Notifications/ }));
      await user.click(screen.getByRole("button", { name: "Mark all as read" }));
      view.unmount();

      expect(markAllRead).toHaveBeenCalledOnce();
    });

    it("restores the rows and shows the error when the call fails", async () => {
      markAllRead.mockRejectedValue(new Error("boom"));
      await clickMarkAll();
      await act(async () => {
        vi.advanceTimersByTime(5100);
      });

      expect(screen.getByRole("alert")).toHaveTextContent("could not be updated");
      expect(screen.getByText("1 unread item")).toBeInTheDocument();
    });
  });

  it("links to the full inbox page", async () => {
    const user = userEvent.setup();
    renderBell();
    await user.click(screen.getByRole("button", { name: /Notifications/ }));

    expect(screen.getByRole("link", { name: "View all notifications" })).toHaveAttribute(
      "href",
      "/notifications",
    );
  });

  it("hides archived items and offers the server action as a button", async () => {
    const withAction: AppNotification = {
      ...notifications[0],
      actions: [
        { id: "review_case", primary: true, target: { type: "case", uuid: "report-1" } },
      ],
    };
    const unknownAction: AppNotification = {
      ...notifications[1],
      actions: [
        { id: "from_the_future", primary: true, target: { type: "case", uuid: "report-2" } },
      ],
    };
    const archived: AppNotification = {
      ...notifications[2],
      archivedAt: "2026-08-18T00:00:00.000Z",
    };
    vi.mocked(useNotifications).mockReturnValue({
      data: { notifications: [withAction, unknownAction, archived], unreadCount: 1 },
      isFetching: false,
      isPending: false,
      isError: false,
      refetch,
    } as never);
    const user = userEvent.setup();
    renderBell();
    await user.click(screen.getByRole("button", { name: /Notifications/ }));

    expect(screen.queryByRole("button", { name: /Field visit overdue/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Review case:/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /from_the_future/ })).not.toBeInTheDocument();
    // An unknown id still leaves the row itself openable.
    expect(
      screen.getByRole("button", { name: /CG-20260817-EFGH was submitted/ }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Review case:/ }));
    expect(markRead).toHaveBeenCalledWith("notification-1");
  });
});

describe("NotificationBell usability extras", () => {
  const refetch = vi.fn();

  const mockFeed = (overrides: Record<string, unknown> = {}) =>
    vi.mocked(useNotifications).mockReturnValue({
      data: { notifications, unreadCount: 1, generatedAt: GENERATED_AT },
      dataUpdatedAt: Date.now(),
      isFetching: false,
      isPending: false,
      isError: false,
      refetch,
      ...overrides,
    } as never);

  beforeEach(() => {
    vi.clearAllMocks();
    refetch.mockResolvedValue(undefined);
    vi.mocked(useUpdateNotification).mockReturnValue({ mutateAsync: vi.fn() } as never);
    vi.mocked(useMarkNotificationRead).mockReturnValue({ mutateAsync: vi.fn() } as never);
    vi.mocked(useMarkAllNotificationsRead).mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
      isError: false,
    } as never);
    mockFeed();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const openRowMenu = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole("button", { name: /^Notifications/ }));
    const [menuButton] = screen.getAllByRole("button", { name: /^More actions for/ });
    await user.click(menuButton);
  };

  it("reveals why a notification arrived and opens settings on its category", async () => {
    const user = userEvent.setup();
    renderBell();
    await openRowMenu(user);

    await user.click(screen.getByRole("menuitem", { name: "Why am I seeing this?" }));
    const note = screen.getByRole("note");
    expect(note).toHaveTextContent("You review new cases in your district.");

    await user.click(within(note).getByRole("button", { name: "Notification settings" }));
    expect(screen.getByRole("dialog", { name: "Notification settings dialog" })).toHaveAttribute(
      "data-initial-category",
      "action_needed",
    );
  });

  it("offers per-category settings from the row menu", async () => {
    const user = userEvent.setup();
    renderBell();
    await openRowMenu(user);

    await user.click(screen.getByRole("menuitem", { name: "Settings for Action needed" }));
    expect(screen.getByRole("dialog", { name: "Notification settings dialog" })).toHaveAttribute(
      "data-initial-category",
      "action_needed",
    );
  });

  it("shows how fresh the feed is, refreshes the label while open and gives the exact time", () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date("2026-11-29T06:00:00.000Z"));
    mockFeed({ dataUpdatedAt: Date.now() });
    renderBell();
    fireEvent.click(screen.getByRole("button", { name: /^Notifications/ }));

    const label = screen.getByText("Updated just now");
    expect(label).toHaveAttribute("title", expect.stringMatching(/2026/));

    act(() => {
      vi.advanceTimersByTime(150_000);
    });
    expect(screen.getByText("Updated 2m ago")).toBeInTheDocument();
  });

  it("offers Try again when the list fails to load", async () => {
    const user = userEvent.setup();
    mockFeed({ data: undefined, isError: true });
    renderBell();
    await user.click(screen.getByRole("button", { name: /^Notifications/ }));
    refetch.mockClear();

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Notifications are temporarily unavailable. Refresh to try again.");
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("advertises the g then n shortcut on the View all link", async () => {
    const user = userEvent.setup();
    renderBell();
    await user.click(screen.getByRole("button", { name: /^Notifications/ }));
    const link = screen.getByRole("link", { name: "View all notifications" });
    expect(link).toHaveAttribute("aria-keyshortcuts", "g n");
    expect(link).toHaveAttribute("title", expect.stringContaining("g"));
  });
});
