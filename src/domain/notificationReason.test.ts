import { describe, expect, it } from "vitest";
import { getNotificationReason } from "./notificationReason";

const reason = (eventType: string, role?: string, referenceCode: string | null = "CG-2026-0142") =>
  getNotificationReason({ eventType, referenceCode }, role);

describe("getNotificationReason", () => {
  it("names the case for assignee events", () => {
    expect(reason("field_validation_assigned")).toBe("You're the assignee for CG-2026-0142.");
    expect(reason("field_validation_assignment_changed")).toBe("You're the assignee for CG-2026-0142.");
  });

  it("explains office recipients", () => {
    expect(reason("new_case_submitted", "admin")).toBe("You review new cases in your district.");
    expect(reason("weekly_report_reminder", "reviewer")).toMatch(/^Office staff get weekly report reminders/);
  });

  it("words follow_up_due for the assignee and for the office", () => {
    expect(reason("follow_up_due", "field_reporter")).toBe(
      "You're the assignee for CG-2026-0142, and its visit date has passed.",
    );
    expect(reason("follow_up_due", "reviewer")).toBe(
      "You review cases in your district, and the visit for CG-2026-0142 is past its date.",
    );
  });

  it("says who asked for details", () => {
    expect(reason("details_received")).toBe("You asked the reporter for details on CG-2026-0142.");
  });

  it("falls back to this case without a reference code", () => {
    expect(reason("field_validation_assigned", undefined, null)).toBe("You're the assignee for this case.");
  });

  it("gives a generic reason for unknown event types", () => {
    expect(reason("something_new")).toMatch(/^You're getting this because/);
  });

  it("gives every known event a non-generic reason", () => {
    for (const type of [
      "field_validation_assignment_reassigned",
      "field_validation_completed",
      "follow_up_due",
      "details_requested",
      "details_request_withdrawn",
      "advisory_available",
      "office_review_completed",
    ]) {
      expect(reason(type)).toContain("CG-2026-0142");
    }
  });
});
