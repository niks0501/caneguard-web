import { afterEach, describe, expect, it, vi } from "vitest";
import { mockReports } from "./mockReports";
import { MockDashboardRepository } from "./MockDashboardRepository";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("MockDashboardRepository", () => {
  it("derives report analytics from the submitted mock reports", async () => {
    const analytics = await new MockDashboardRepository().getAnalytics({
      from: "2026-07-01",
      to: "2026-07-31",
      granularity: "day",
    });

    expect(analytics.totalSubmitted).toBe(8);
    expect(analytics.series.reduce((total, point) => total + point.count, 0)).toBe(8);
    expect(analytics.reviewBacklog.targetDays).toBe(3);
    expect(analytics.validationTurnaround.targetDays).toBe(7);
    expect(analytics.reviewTime.targetDays).toBe(3);
    expect(analytics.comparison.currentTotal).toBe(8);
    expect(analytics.period.days).toBe(31);
    expect(analytics.possibleCondition).toEqual([
      { condition: "healthy", count: 1 },
      { condition: "mosaic", count: 4 },
      { condition: "rust", count: 2 },
      { condition: "smut", count: 1 },
      { condition: "rssi", count: 0 },
    ]);
    expect(analytics.noAiScan).toBe(0);
  });

  it("counts RSSI and no-scan reports separately in the selected demo window", async () => {
    const [first, second] = mockReports;
    try {
      mockReports[0] = { ...first, predictedDisease: null, authorityClassifiedCondition: "downy_mildew" };
      mockReports[1] = { ...second, predictedDisease: "rssi", authorityClassifiedCondition: "mixed_or_multiple" };
      const repository = new MockDashboardRepository();
      const dates = { from: "2026-07-17", to: "2026-07-18" };
      const data = await repository.getAnalytics(dates);
      expect(data.totalSubmitted).toBe(2);
      expect(data.noAiScan).toBe(1);
      expect(data.possibleCondition).toContainEqual({ condition: "rssi", count: 1 });
      const { possibleCondition, staffClassification } = data.seriesByCondition;
      expect(possibleCondition.conditions).toContainEqual(expect.objectContaining({ condition: "rssi", total: 1 }));
      expect(possibleCondition.unclassified.total).toBe(1);
      expect(staffClassification.unclassified.total).toBe(1);
      expect(staffClassification.conditions).toContainEqual(expect.objectContaining({ condition: "mixed_or_multiple", total: 1 }));
      const filtered = await repository.getAnalytics({ ...dates, barangay: "Bucana", workflowStatus: "field_validation" });
      expect(filtered.totalSubmitted).toBe(1);
      expect(filtered.noAiScan).toBe(0);
    } finally {
      mockReports[0] = first;
      mockReports[1] = second;
    }
  });
});
