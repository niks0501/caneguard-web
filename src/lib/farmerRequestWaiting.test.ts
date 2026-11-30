import { describe, expect, it } from "vitest";
import { FARMER_REQUEST_OVERDUE_DAYS, requestWaiting } from "./farmerRequestWaiting";

const created = "2026-11-01T00:00:00.000Z";
const after = (ms: number) => new Date(new Date(created).getTime() + ms);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe("requestWaiting", () => {
  it("words the wait in minutes-free hours and days", () => {
    expect(requestWaiting(created, after(10 * 60_000))?.label).toBe("Under 1 hr");
    expect(requestWaiting(created, after(HOUR))?.label).toBe("1 hr");
    expect(requestWaiting(created, after(4 * HOUR + 5))?.label).toBe("4 hrs");
    expect(requestWaiting(created, after(DAY))?.label).toBe("1 day");
    expect(requestWaiting(created, after(3 * DAY + 5 * HOUR))?.label).toBe("3 days");
  });

  it("is overdue only after the seven-day limit", () => {
    expect(FARMER_REQUEST_OVERDUE_DAYS).toBe(7);
    expect(requestWaiting(created, after(7 * DAY - 1))?.overdue).toBe(false);
    expect(requestWaiting(created, after(7 * DAY))?.overdue).toBe(false);
    expect(requestWaiting(created, after(7 * DAY + 1))?.overdue).toBe(true);
    expect(requestWaiting(created, after(8 * DAY))).toEqual({ label: "8 days", overdue: true });
  });

  it("returns null without a usable timestamp and never goes negative", () => {
    expect(requestWaiting(null)).toBeNull();
    expect(requestWaiting("nope")).toBeNull();
    expect(requestWaiting(created, after(-HOUR))).toEqual({ label: "Under 1 hr", overdue: false });
  });
});
