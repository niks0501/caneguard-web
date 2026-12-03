import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { AppNotification } from "../../domain/notification.types";
import { NotificationList } from "./NotificationList";
import type { NotificationRowActions } from "./useNotificationRowActions";

const NOW = new Date("2026-08-17T12:00:00.000Z");

function item(id: string, overrides: Partial<AppNotification> = {}): AppNotification {
  return {
    id,
    eventType: "new_case_submitted",
    title: `Title ${id}`,
    message: `Message ${id}`,
    caseUuid: `case-${id}`,
    referenceCode: `CG-${id}`,
    isRead: true,
    readAt: "2026-08-17T10:00:00.000Z",
    createdAt: "2026-08-17T10:00:00.000Z",
    ...overrides,
  };
}

function makeActions(): NotificationRowActions {
  return {
    open: vi.fn(),
    runAction: vi.fn(),
    toggleRead: vi.fn(),
    setRead: vi.fn(),
    toggleArchive: vi.fn(),
  };
}

function renderList(items: AppNotification[], actions = makeActions()) {
  const view = render(
    <MemoryRouter>
      <NotificationList items={items} now={NOW} actions={actions} />
    </MemoryRouter>,
  );
  const rerender = (next: AppNotification[]) =>
    view.rerender(
      <MemoryRouter>
        <NotificationList items={next} now={NOW} actions={actions} />
      </MemoryRouter>,
    );
  return { actions, rerender };
}

const rowButtons = () =>
  screen.getAllByRole("button").filter((el) => el.hasAttribute("data-notification-id"));

describe("NotificationList grouping", () => {
  const group = [
    item("c", { groupKey: "case:shared", isRead: true, createdAt: "2026-08-17T11:00:00.000Z" }),
    item("b", { groupKey: "case:shared", isRead: false, createdAt: "2026-08-17T10:00:00.000Z" }),
    item("a", { groupKey: "case:shared", isRead: true, createdAt: "2026-08-17T09:00:00.000Z" }),
    item("z", { groupKey: "case:other", createdAt: "2026-08-17T08:00:00.000Z" }),
  ];

  it("collapses a case into its newest item with a +N more count and an OR unread state", async () => {
    const user = userEvent.setup();
    renderList(group);

    expect(rowButtons().map((row) => row.getAttribute("data-notification-id"))).toEqual(["c", "z"]);
    // The newest item is read, but an older item of the case is not.
    expect(screen.getByRole("button", { name: /^Unread\. Title c/ })).toBeInTheDocument();

    const more = screen.getByRole("button", { name: "+2 more" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    await user.click(more);

    expect(rowButtons().map((row) => row.getAttribute("data-notification-id"))).toEqual(["c", "b", "a", "z"]);
    expect(screen.getByRole("button", { name: "Show less" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: /^Unread\. Title b/ })).toBeInTheDocument();
  });

  it("offers Mark as read on a collapsed group with any unread member and applies it to every member", async () => {
    const user = userEvent.setup();
    const { actions } = renderList(group);

    // The head ("c") is read but the group is unread, so the menu must not say "Mark as unread".
    await user.click(screen.getByRole("button", { name: /More actions for Title c/ }));
    await user.click(screen.getByRole("menuitem", { name: "Mark as read" }));

    expect(actions.setRead).toHaveBeenCalledTimes(1);
    const [members, isRead] = vi.mocked(actions.setRead).mock.calls[0];
    expect(members.map((m) => m.id)).toEqual(["c", "b", "a"]);
    expect(isRead).toBe(true);
    expect(actions.toggleRead).not.toHaveBeenCalled();
  });

  it("never collapses items that are not tied to a case", () => {
    renderList([
      item("x", { groupKey: "event:weekly_report_reminder", caseUuid: null }),
      item("y", { groupKey: "event:weekly_report_reminder", caseUuid: null }),
    ]);
    expect(rowButtons()).toHaveLength(2);
    expect(screen.queryByText(/more$/)).not.toBeInTheDocument();
  });
});

describe("NotificationList row controls", () => {
  it("shows the primary action for known ids and runs it", async () => {
    const user = userEvent.setup();
    const { actions } = renderList([
      item("a", {
        actions: [{ id: "open_assignment", primary: true, target: { type: "assignment", uuid: "as-1" } }],
      }),
      item("b", {
        actions: [{ id: "brand_new_action", primary: true, target: { type: "case", uuid: "case-b" } }],
      }),
    ]);

    await user.click(screen.getByRole("button", { name: /^Open assignment:/ }));
    expect(actions.runAction).toHaveBeenCalledWith(
      expect.objectContaining({ id: "a" }),
      expect.objectContaining({
        id: "open_assignment",
        to: "/monitoring?view=field-operations&report=case-a",
      }),
    );
    expect(screen.queryByRole("button", { name: /brand_new_action/ })).not.toBeInTheDocument();

    // The row itself still opens the item.
    await user.click(screen.getByRole("button", { name: /^Title b:/ }));
    expect(actions.open).toHaveBeenCalledWith(expect.objectContaining({ id: "b" }));
  });

  it("follows the menu-button pattern with arrow keys and Escape", async () => {
    const user = userEvent.setup();
    const { actions } = renderList([item("a", { isRead: false })]);

    const button = screen.getByRole("button", { name: /More actions for Title a/ });
    expect(button).toHaveAttribute("aria-haspopup", "menu");
    expect(button).toHaveAttribute("aria-expanded", "false");

    button.focus();
    await user.keyboard("{ArrowDown}");
    const menu = screen.getByRole("menu");
    const [read, archive, why] = within(menu).getAllByRole("menuitem");
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(read).toHaveFocus();
    expect(read).toHaveTextContent("Mark as read");
    await user.keyboard("{ArrowDown}");
    expect(archive).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(why).toHaveFocus();
    expect(why).toHaveTextContent("Why am I seeing this?");
    await user.keyboard("{ArrowDown}");
    expect(read).toHaveFocus();
    await user.keyboard("{End}");
    expect(why).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(actions.toggleRead).not.toHaveBeenCalled();

    await user.keyboard("{ArrowUp}");
    expect(screen.getAllByRole("menuitem")[2]).toHaveFocus();
  });

  it("marks an item unread from the menu", async () => {
    const user = userEvent.setup();
    const { actions } = renderList([item("a", { isRead: true })]);

    await user.click(screen.getByRole("button", { name: /More actions for Title a/ }));
    await user.click(screen.getByRole("menuitem", { name: "Mark as unread" }));

    expect(actions.toggleRead).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));
  });

  it("archives from the menu and moves focus to the next row", async () => {
    const user = userEvent.setup();
    const rows = [item("a"), item("b"), item("c")];
    const { actions, rerender } = renderList(rows);

    await user.click(screen.getByRole("button", { name: /More actions for Title b/ }));
    await user.click(screen.getByRole("menuitem", { name: "Archive" }));
    expect(actions.toggleArchive).toHaveBeenCalledWith(expect.objectContaining({ id: "b" }));

    // The optimistic update removes the row from the view.
    rerender([rows[0], rows[2]]);
    expect(screen.getByRole("button", { name: /^Title c:/ })).toHaveFocus();
  });

  it("falls back to the previous row when the last row is archived", async () => {
    const user = userEvent.setup();
    const rows = [item("a"), item("b")];
    const { rerender } = renderList(rows);

    await user.click(screen.getByRole("button", { name: /More actions for Title b/ }));
    await user.click(screen.getByRole("menuitem", { name: "Archive" }));
    rerender([rows[0]]);

    expect(screen.getByRole("button", { name: /^Title a:/ })).toHaveFocus();
  });

  it("offers Unarchive for an archived item", async () => {
    const user = userEvent.setup();
    renderList([item("a", { archivedAt: "2026-08-17T11:00:00.000Z" })]);

    await user.click(screen.getByRole("button", { name: /More actions for Title a/ }));
    expect(screen.getByRole("menuitem", { name: "Unarchive" })).toBeInTheDocument();
  });
});
