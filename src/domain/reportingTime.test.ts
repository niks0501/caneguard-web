import { describe, expect, it } from "vitest";
import {
  isoWeekPlainRange,
  manilaDateAt,
  manilaMonthAt,
  previousManilaIsoWeekAt,
} from "./reportingTime";

describe("reporting periods in Asia/Manila", () => {
  it("keeps the final UTC hour of September in September", () => {
    const instant = new Date("2026-09-30T15:59:59Z");

    expect(manilaDateAt(instant)).toBe("2026-09-30");
    expect(manilaMonthAt(instant)).toBe("2026-09");
  });

  it("starts October at the Manila midnight UTC boundary", () => {
    const instant = new Date("2026-09-30T16:00:00Z");

    expect(manilaDateAt(instant)).toBe("2026-10-01");
    expect(manilaMonthAt(instant)).toBe("2026-10");
  });

  it("resolves the previous complete ISO week from Manila calendar dates", () => {
    expect(previousManilaIsoWeekAt(new Date("2026-09-30T16:00:00Z"))).toBe(
      "2026-W39",
    );
  });

  it("writes an ISO week as a plain date range, handling month and year boundaries", () => {
    expect(isoWeekPlainRange("2026-W48")).toBe("Nov 23–29, 2026");
    expect(isoWeekPlainRange("2026-W49")).toBe("Nov 30 – Dec 6, 2026");
    expect(isoWeekPlainRange("2026-W01")).toBe("Dec 29, 2025 – Jan 4, 2026");
    expect(isoWeekPlainRange("not-a-week")).toBe("not-a-week");
  });
});
