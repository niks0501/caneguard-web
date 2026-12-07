import { describe, expect, it } from "vitest";
import type { FieldSurveyBoundaryFeature, FieldSurveyCaseLink } from "../../domain/fieldSurvey.types";
import {
  fieldMapInspectors,
  fieldMapName,
  fieldMapStatus,
  filterFieldMaps,
  isAffectedAreaMeasured,
  matchesFieldMapSearch,
  NO_FIELD_MAP_FILTERS,
  percentAffected,
  primaryCase,
} from "./fieldMapStatus";

function feature(
  id: number,
  cases: FieldSurveyCaseLink[],
  overrides: { inspector?: string; capturedAt?: string } = {},
): FieldSurveyBoundaryFeature {
  const inspector = overrides.inspector ?? "Ana";
  return {
    type: "Feature",
    id: String(id),
    geometry: { type: "Polygon", coordinates: [[[122.95, 10.7], [122.951, 10.7], [122.95, 10.701], [122.95, 10.7]]] },
    properties: {
      id,
      capturedAt: overrides.capturedAt ?? "2026-11-20T02:00:00.000Z",
      areaSqm: 10_000,
      areaSource: "device_reported",
      affectedAreas: [],
      affectedAreaSqm: null,
      cases,
      inspector: { uuid: `uuid-${inspector}`, name: inspector },
    },
  };
}

const confirmed: FieldSurveyCaseLink = { uuid: "c1", referenceCode: "CG-0001", link: "confirmed" };
const attached: FieldSurveyCaseLink = { uuid: "c2", referenceCode: "CG-0002", link: "attached" };

describe("field map status", () => {
  it("reads a map as confirmed, waiting or not on a case", () => {
    expect(fieldMapStatus(feature(1, [confirmed]))).toBe("confirmed");
    expect(fieldMapStatus(feature(2, [attached]))).toBe("waiting");
    expect(fieldMapStatus(feature(3, [attached, confirmed]))).toBe("confirmed");
    expect(fieldMapStatus(feature(4, []))).toBe("unlinked");
  });

  it("names a map by its case, preferring the confirmed one", () => {
    expect(fieldMapName(feature(1, [attached, confirmed]))).toBe("CG-0001");
    expect(primaryCase(feature(1, [attached, confirmed]))?.uuid).toBe("c1");
    expect(fieldMapName(feature(9, []))).toBe("Map 9");
    const named = feature(10, [confirmed]);
    named.properties.label = "North lot";
    expect(fieldMapName(named)).toBe("North lot");
  });

  it("computes % affected only when measured and distinguishes confirmed zero from unmeasured", () => {
    expect(percentAffected(12_000, 3_000, "measured")).toBe(25);
    expect(percentAffected(10_000, 2_600, "measured")).toBe(26);
    expect(percentAffected(10_000, 33.33, "measured")).toBe(0.33);
    // 40 m² in a 10 ha plot is 0.04%, never rounded down to 0%.
    expect(percentAffected(100_000, 40, "measured")).toBe(0.04);
    // 1 m² in a 10 ha plot is 0.001% — kept strictly positive so formatters show "<0.01%".
    expect(percentAffected(100_000, 1, "measured")).toBe(0.001);
    expect(percentAffected(10_000, 99_999, "measured")).toBe(100);
    expect(percentAffected(10_000, 0, "measured")).toBe(0);
    expect(percentAffected(10_000, 0, "not_measured")).toBeNull();
    expect(percentAffected(10_000, 2_600, "not_measured")).toBeNull();
    expect(percentAffected(10_000, null, "measured")).toBeNull();
    expect(percentAffected(10_000, null, "not_measured")).toBeNull();
    expect(percentAffected(0, 100, "measured")).toBeNull();
    // Legacy payloads without affectedAreaMeasurement treat 0 as unmeasured and >0 as measured.
    expect(percentAffected(10_000, 0)).toBeNull();
    expect(percentAffected(10_000, 2_600)).toBe(26);
    expect(isAffectedAreaMeasured(0, "measured")).toBe(true);
    expect(isAffectedAreaMeasured(0, "not_measured")).toBe(false);
    expect(isAffectedAreaMeasured(0)).toBe(false);
    expect(isAffectedAreaMeasured(40, "measured")).toBe(true);
  });

  it("filters by inspector, status and period together", () => {
    const now = Date.parse("2026-11-25T02:00:00.000Z");
    const features = [
      feature(1, [confirmed], { inspector: "Ana" }),
      feature(2, [attached], { inspector: "Ben" }),
      feature(3, [], { inspector: "Ana", capturedAt: "2026-08-01T02:00:00.000Z" }),
    ];

    expect(filterFieldMaps(features, NO_FIELD_MAP_FILTERS, now)).toHaveLength(3);
    expect(filterFieldMaps(features, { ...NO_FIELD_MAP_FILTERS, inspector: "uuid-Ana" }, now).map((f) => f.properties.id)).toEqual([1, 3]);
    expect(filterFieldMaps(features, { ...NO_FIELD_MAP_FILTERS, status: "waiting" }, now).map((f) => f.properties.id)).toEqual([2]);
    expect(filterFieldMaps(features, { ...NO_FIELD_MAP_FILTERS, period: "30" }, now).map((f) => f.properties.id)).toEqual([1, 2]);
    expect(filterFieldMaps(features, { inspector: "uuid-Ana", status: "unlinked", period: "90" }, now)).toEqual([]);
  });

  it("lists each inspector once, by name", () => {
    const features = [feature(1, [], { inspector: "Ben" }), feature(2, [], { inspector: "Ana" }), feature(3, [], { inspector: "Ben" })];
    expect(fieldMapInspectors(features).map((entry) => entry.name)).toEqual(["Ana", "Ben"]);
  });

  it("matches search across plot label, case ref, boundary ID, and inspector name", () => {
    const f = feature(42, [confirmed], { inspector: "Maria Santos" });
    f.properties.label = "North Lot";
    expect(matchesFieldMapSearch(f, undefined)).toBe(true);
    expect(matchesFieldMapSearch(f, "north")).toBe(true);
    expect(matchesFieldMapSearch(f, "cg-0001")).toBe(true);
    expect(matchesFieldMapSearch(f, "map 42")).toBe(true);
    expect(matchesFieldMapSearch(f, "42")).toBe(true);
    expect(matchesFieldMapSearch(f, "santos")).toBe(true);
    expect(matchesFieldMapSearch(f, "unmatched")).toBe(false);
  });
});
