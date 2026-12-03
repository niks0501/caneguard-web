import { describe, expect, it } from "vitest";
import {
  describeLeadHours,
  followUpDateError,
  manilaDatePlusDays,
  reminderLeadError,
  reminderLeadHours,
  reminderSendTime,
} from "./followUp";

// 2026-12-01 20:00 UTC is already Dec 2 in Asia/Manila.
const now = new Date("2026-12-01T20:00:00.000Z");

describe("follow-up dates", () => {
  it("counts presets from today in Asia/Manila", () => {
    expect(manilaDatePlusDays(0, now)).toBe("2026-12-02");
    expect(manilaDatePlusDays(7, now)).toBe("2026-12-09");
    expect(manilaDatePlusDays(30, now)).toBe("2027-01-01");
  });

  it("refuses past dates but accepts today and empty", () => {
    expect(followUpDateError("", now)).toBeNull();
    expect(followUpDateError("2026-12-02", now)).toBeNull();
    expect(followUpDateError("2026-12-01", now)).toMatch(/past/);
    expect(followUpDateError("12/02/2026", now)).toMatch(/valid date/);
  });
});

describe("reminder lead time", () => {
  it("converts to canonical hours", () => {
    expect(reminderLeadHours(2, "days")).toBe(48);
    expect(reminderLeadHours(6, "hours")).toBe(6);
    expect(reminderLeadHours(1.5, "days")).toBeNull();
  });

  it.each([
    [1, "hours", null], [168, "hours", null], [0, "hours", "Enter 1 to 168 hours."], [169, "hours", "Enter 1 to 168 hours."],
    [7, "days", null], [8, "days", "Enter 1 to 7 days."], [0, "days", "Enter 1 to 7 days."],
    [1.5, "hours", "Enter a whole number."], [Number.NaN, "days", "Enter a whole number."],
  ] as const)("validates %s %s", (value, unit, message) => {
    expect(reminderLeadError(value, unit)).toBe(message);
  });

  it("describes lead times in plain words", () => {
    expect(describeLeadHours(24)).toBe("1 day");
    expect(describeLeadHours(72)).toBe("3 days");
    expect(describeLeadHours(36)).toBe("36 hours");
    expect(describeLeadHours(1)).toBe("1 hour");
  });

  it("previews the 12-hour Manila send time", () => {
    expect(reminderSendTime("2026-12-11", 24)).toBe("Dec 10, 2026 at 8:00 AM");
    expect(reminderSendTime("2026-12-11", 12)).toBe("Dec 10, 2026 at 8:00 PM");
    expect(reminderSendTime("2026-12-11", 6)).toBe("Dec 11, 2026 at 2:00 AM");
  });
});
