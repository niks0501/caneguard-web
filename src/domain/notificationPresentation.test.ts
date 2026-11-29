import { Bell, Clock, Sprout } from "lucide-react";
import { describe, expect, it } from "vitest";
import {
  formatRelativeTime,
  getDayGroup,
  getNotificationPresentation,
  groupByDay,
} from "./notificationPresentation";

// 2026-08-17 12:00 in Asia/Manila (UTC+8)
const now = new Date("2026-08-17T04:00:00.000Z");

describe("getNotificationPresentation", () => {
  it("maps known event types", () => {
    expect(getNotificationPresentation("follow_up_due")).toEqual({
      category: "action_needed",
      priority: "urgent",
      icon: Clock,
    });
    expect(getNotificationPresentation("advisory_available")).toMatchObject({
      category: "advisory",
      priority: "normal",
      icon: Sprout,
    });
    expect(getNotificationPresentation("weekly_report_reminder").category).toBe("reminder");
    expect(getNotificationPresentation("details_request_withdrawn").priority).toBe("low");
  });

  it("falls back to update/normal/Bell for an unknown type", () => {
    expect(getNotificationPresentation("something_new")).toEqual({
      category: "update",
      priority: "normal",
      icon: Bell,
    });
    expect(getNotificationPresentation("constructor").icon).toBe(Bell);
  });

  it("lets server-sent category and priority override the table", () => {
    expect(
      getNotificationPresentation("follow_up_due", { category: "reminder", priority: "low" }),
    ).toMatchObject({ category: "reminder", priority: "low", icon: Clock });
  });
});

describe("formatRelativeTime", () => {
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

  it("formats recent and older times", () => {
    expect(formatRelativeTime(ago(20_000), now)).toBe("Just now");
    expect(formatRelativeTime(ago(5 * 60_000), now)).toBe("5m ago");
    expect(formatRelativeTime(ago(3 * 3_600_000), now)).toBe("3h ago");
    expect(formatRelativeTime("2026-08-16T10:00:00.000Z", now)).toBe("Yesterday");
    expect(formatRelativeTime("2026-08-15T04:00:00.000Z", now)).toBe("2d ago");
    expect(formatRelativeTime("2026-08-01T04:00:00.000Z", now)).toBe("Aug 1, 2026");
  });

  it("handles missing and invalid timestamps", () => {
    expect(formatRelativeTime(null, now)).toBe("Just now");
    expect(formatRelativeTime("nope", now)).toBe("Recently");
  });

  it("uses Manila calendar days, not 24h windows", () => {
    // 11:30 PM Manila yesterday is 12.5h before noon today: still "Yesterday".
    expect(formatRelativeTime("2026-08-16T15:30:00.000Z", now)).toBe("Yesterday");
  });
});

describe("day grouping", () => {
  it("assigns day groups", () => {
    expect(getDayGroup("2026-08-17T01:00:00.000Z", now)).toBe("Today");
    expect(getDayGroup("2026-08-16T04:00:00.000Z", now)).toBe("Yesterday");
    expect(getDayGroup("2026-08-13T04:00:00.000Z", now)).toBe("Earlier this week");
    expect(getDayGroup("2026-08-10T04:00:00.000Z", now)).toBe("Older");
  });

  it("groups in order and omits empty groups", () => {
    const items = [
      { id: "a", createdAt: "2026-08-01T00:00:00.000Z" },
      { id: "b", createdAt: "2026-08-17T03:00:00.000Z" },
      { id: "c", createdAt: "2026-08-16T03:00:00.000Z" },
    ];
    expect(groupByDay(items, now).map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
      ["Today", ["b"]],
      ["Yesterday", ["c"]],
      ["Older", ["a"]],
    ]);
  });
});
