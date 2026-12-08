import { describe, expect, it } from "vitest";
import type { DashboardSummary } from "../../domain/dashboard.types";
import { parseDashboardFilters } from "./dashboardFilters";
import {
  NOTHING_WAITING_COPY,
  STATUS_BEHIND,
  STATUS_NO_TARGET,
  STATUS_ON_TRACK,
  TARGET_NOT_SET,
  queueCasesHref,
  reviewKpi,
  unassignedKpi,
  visitKpi,
} from "./kpiModels";

// BAT 405 KPI standard: a value, a target or a marked placeholder, and a
// status that never invents a target.
function summary(overrides: Partial<DashboardSummary> = {}): DashboardSummary {
  return {
    totalSubmitted: 9,
    counts: {} as DashboardSummary["counts"],
    queues: {
      needs_review: 3,
      needs_visit: 4,
      follow_up_due: 2,
      upcoming: 1,
      unverified_no_active_work: 2,
    },
    recentReports: [],
    attention: {
      overdueVisits: { total: 2, oldestDays: 6, items: [] },
      unreviewed: { total: 3, oldestDays: 5, items: [] },
      unassigned: { total: 2, oldestDays: 4, items: [] },
    },
    targets: { reviewDays: 3, reviewDaysConfigured: false, unassignedDays: null },
    ...overrides,
  };
}

describe("KPI models", () => {
  it("marks a review wait older than the target as behind and says the default is the system's", () => {
    const kpi = reviewKpi(summary());
    expect(kpi.value).toBe(3);
    expect(kpi.status).toEqual({ text: STATUS_BEHIND, tone: "behind" });
    expect(kpi.detail).toBe("Oldest: 5 days");
    expect(kpi.target).toBe("Target: 3 days");
  });

  it("is on track when the oldest wait is inside the target, and the target is the office's own", () => {
    const kpi = reviewKpi(
      summary({
        targets: { reviewDays: 7, reviewDaysConfigured: true, unassignedDays: null },
      }),
    );
    expect(kpi.status).toEqual({ text: STATUS_ON_TRACK, tone: "ok" });
    expect(kpi.target).toBe("Target: 7 days");
  });

  it("prints nothing waiting as on track", () => {
    const kpi = reviewKpi(summary({ queues: { ...summary().queues, needs_review: 0 } }));
    expect(kpi.detail).toBe(NOTHING_WAITING_COPY);
    expect(kpi.status.text).toBe(STATUS_ON_TRACK);
  });

  it("counts visits past their own target date, longest first", () => {
    const kpi = visitKpi(summary());
    expect(kpi.value).toBe(2);
    expect(kpi.status.text).toBe(STATUS_BEHIND);
    expect(kpi.detail).toBe("Longest: 6 days late");
    expect(visitKpi(summary({ queues: { ...summary().queues, follow_up_due: 0 } })).status.text).toBe(
      STATUS_ON_TRACK,
    );
  });

  it("shows a marked placeholder, never a number, while no assignment target is set", () => {
    const kpi = unassignedKpi(summary());
    expect(kpi.target).toBe(TARGET_NOT_SET);
    expect(kpi.status).toEqual({ text: STATUS_NO_TARGET, tone: "unset" });

    const withTarget = unassignedKpi(
      summary({ targets: { reviewDays: 3, reviewDaysConfigured: false, unassignedDays: 2 } }),
    );
    expect(withTarget.target).toBe("Target: 2 days");
    expect(withTarget.status.text).toBe(STATUS_BEHIND);
  });

  it("drills down to Cases with the same queue and cross-filters the card counted", () => {
    expect(queueCasesHref("needs_review")).toBe("/reports?queue=needs_review");
    expect(
      queueCasesHref("follow_up_due", { barangay: "Aga", workflowStatus: "field_validation" }),
    ).toBe("/reports?queue=follow_up_due&barangay=Aga&workflow_status=field_validation");
  });
});

describe("dashboard filters", () => {
  it("reads a known barangay and status from the URL and drops anything else", () => {
    expect(parseDashboardFilters(new URLSearchParams("barangay=Aga&workflow_status=under_review"))).toEqual({
      barangay: "Aga",
      workflowStatus: "under_review",
    });
    expect(parseDashboardFilters(new URLSearchParams("barangay=Aga&workflow_status=referred"))).toEqual({
      barangay: "Aga",
    });
    expect(parseDashboardFilters(new URLSearchParams("barangay=Nowhere&workflow_status=bogus"))).toEqual({
      barangay: undefined,
      workflowStatus: undefined,
    });
  });
});
