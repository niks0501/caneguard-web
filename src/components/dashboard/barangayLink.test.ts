import { describe, expect, it } from "vitest";
import { barangayReportsPath } from "./barangayLink";
import { NASUGBU_BARANGAY_POINTS } from "./nasugbuBarangays";

describe("barangay drill-down", () => {
  it("carries the dashboard date window to the reports register", () => {
    const url = new URL(barangayReportsPath("Wawa & Sons", "2026-05-01", "2026-05-31"), "http://x");
    expect(url.pathname).toBe("/reports");
    expect(url.searchParams.get("barangay")).toBe("Wawa & Sons");
    expect(url.searchParams.get("date_from")).toBe("2026-05-01");
    expect(url.searchParams.get("date_to")).toBe("2026-05-31");
  });

  it("has a map point for all 42 Nasugbu barangays, each unique", () => {
    const names = NASUGBU_BARANGAY_POINTS.map((p) => p.barangay);
    expect(names).toHaveLength(42);
    expect(new Set(names).size).toBe(42);
    for (const p of NASUGBU_BARANGAY_POINTS) {
      expect(p.latitude).toBeGreaterThan(13.9);
      expect(p.latitude).toBeLessThan(14.3);
      expect(p.longitude).toBeGreaterThan(120.5);
      expect(p.longitude).toBeLessThan(121.0);
    }
  });
});
