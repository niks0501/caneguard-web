import { describe, expect, it } from "vitest";
import {
  comparePlotsNewestFirst,
  groupFieldSurveys,
  latestPlotId,
  sortPlotsNewestFirst,
  summarizeCaseFieldMaps,
  summarizeFieldMapTriage,
  supersededConfirmedIdsForNewPlot,
  supersedingPlotIds,
} from "./fieldMapFreshness";

const plot = (id: number, capturedAt: string, extra: Record<string, unknown> = {}) => ({
  fieldSurveyId: id,
  label: null,
  capturedAt,
  outlineFromSurveyId: null,
  areaSqm: 100,
  areaSource: "device_reported" as const,
  geometry: { type: "Polygon", coordinates: [] } as never,
  inspector: { uuid: "u", name: "Ana" },
  affectedAreaSqm: null,
  affectedPercent: null,
  lossRatePercent: null,
  ...extra,
});

describe("approved field map survey grouping", () => {
  it("groups reused and redrawn surveys while leaving an adjacent field separate", () => {
    const feature = (id: number, west: number, east: number, from: number | null = null) => ({
      type: "Feature" as const, id: String(id),
      geometry: { type: "Polygon" as const, coordinates: [[[west, 14.09], [east, 14.09], [east, 14.091], [west, 14.091], [west, 14.09]] as [number, number][]] },
      properties: { id, capturedAt: `2026-01-0${id}T00:00:00Z`, outlineFromSurveyId: from, areaSqm: 12000, areaSource: "device_reported" as const, affectedAreas: [], affectedAreaSqm: null, cases: [], inspector: { uuid: "inspector", name: "Maria Santos" } },
    });
    const groups = groupFieldSurveys([
      feature(1, 120.65, 120.651),
      feature(2, 120.65, 120.651, 1),
      feature(3, 120.65005, 120.65105),
      feature(4, 120.65105, 120.65205),
    ]);
    expect(groups.map((group) => group.map((item) => item.properties.id))).toEqual([[4], [3, 2, 1]]);
  });

  it("prioritizes the latest confirmed survey over a newer unconfirmed draft and groups shifted redraws", () => {
    const confirmedFeature = {
      type: "Feature" as const, id: "1",
      geometry: { type: "Polygon" as const, coordinates: [[[120.65, 14.09], [120.651, 14.09], [120.651, 14.091], [120.65, 14.091], [120.65, 14.09]] as [number, number][]] },
      properties: { id: 1, capturedAt: "2026-01-01T00:00:00Z", outlineFromSurveyId: null, areaSqm: 12000, areaSource: "device_reported" as const, affectedAreas: [], affectedAreaSqm: null, cases: [{ uuid: "case-1", referenceCode: "CG-0001", link: "confirmed" as const }], inspector: { uuid: "u1", name: "Ana" } },
    };
    const newerShiftedDraft = {
      type: "Feature" as const, id: "2",
      geometry: { type: "Polygon" as const, coordinates: [[[120.6505, 14.09], [120.6515, 14.09], [120.6515, 14.091], [120.6505, 14.091], [120.6505, 14.09]] as [number, number][]] },
      properties: { id: 2, capturedAt: "2026-01-05T00:00:00Z", outlineFromSurveyId: null, areaSqm: 12000, areaSource: "device_reported" as const, affectedAreas: [], affectedAreaSqm: null, cases: [], inspector: { uuid: "u1", name: "Ana" } },
    };
    const groups = groupFieldSurveys([confirmedFeature, newerShiftedDraft]);
    expect(groups).toHaveLength(1);
    expect(groups[0].map((f) => f.properties.id)).toEqual([1, 2]);
  });

  it("identifies superseded confirmed plots on the same field while keeping separate non-overlapping parcels", () => {
    const northOld = {
      id: 1,
      outlineFromSurveyId: null,
      geometry: { type: "Polygon" as const, coordinates: [[[120.65, 14.09], [120.651, 14.09], [120.651, 14.091], [120.65, 14.091], [120.65, 14.09]] as [number, number][]] },
    };
    const southParcel = {
      id: 2,
      outlineFromSurveyId: null,
      geometry: { type: "Polygon" as const, coordinates: [[[120.66, 14.08], [120.661, 14.08], [120.661, 14.081], [120.66, 14.081], [120.66, 14.08]] as [number, number][]] },
    };
    const northRedraw = {
      id: 3,
      outlineFromSurveyId: null,
      geometry: { type: "Polygon" as const, coordinates: [[[120.6504, 14.09], [120.6514, 14.09], [120.6514, 14.091], [120.6504, 14.091], [120.6504, 14.09]] as [number, number][]] },
    };
    const superseded = supersededConfirmedIdsForNewPlot(northRedraw, [northOld, southParcel]);
    expect([...superseded]).toEqual([1]);
  });
});

describe("ordering", () => {
  it("sorts newest first with id tie-break and invalid dates last", () => {
    const items = [
      { id: 1, capturedAt: "2026-01-01T00:00:00Z" },
      { id: 2, capturedAt: "2026-01-02T00:00:00Z" },
      { id: 3, capturedAt: "2026-01-02T00:00:00Z" },
      { id: 4, capturedAt: "nope" },
    ];
    expect(sortPlotsNewestFirst(items).map((i) => i.id)).toEqual([3, 2, 1, 4]);
    expect(latestPlotId(items)).toBe(3);
    expect(latestPlotId([])).toBeNull();
    expect(comparePlotsNewestFirst(items[0], items[1])).toBeGreaterThan(0);
  });
  it("maps older plots to their newer remeasurements", () => {
    const map = supersedingPlotIds([
      { id: 1, capturedAt: "2026-01-01T00:00:00Z" },
      { id: 2, capturedAt: "2026-01-02T00:00:00Z", outlineFromSurveyId: 1 },
      { id: 3, capturedAt: "2026-01-03T00:00:00Z", outlineFromSurveyId: 1 },
      { id: 4, capturedAt: "2026-01-04T00:00:00Z", outlineFromSurveyId: 4 },
    ]);
    expect(map.get(1)).toEqual([3, 2]);
    expect(map.has(4)).toBe(false);
  });
});

describe("summarizeCaseFieldMaps", () => {
  it("is none without maps and pending_sync when attached but not arrived", () => {
    expect(summarizeCaseFieldMaps({}).state).toBe("none");
    const s = summarizeCaseFieldMaps({ inspectorAttachment: { clientUuid: "c", arrived: false, confirmed: false, boundary: null } });
    expect(s).toMatchObject({ state: "pending_sync", pendingSync: true, primaryBoundaryId: null });
  });
  it("flags a newer waiting plot and dedupes the attachment", () => {
    const waiting = plot(2, "2026-02-01T00:00:00Z");
    const s = summarizeCaseFieldMaps({
      affectedFields: [plot(1, "2026-01-01T00:00:00Z")],
      inspectorAttachment: { clientUuid: "c", arrived: true, confirmed: false, boundary: waiting },
    });
    expect(s.plots.map((p) => p.fieldSurveyId)).toEqual([2, 1]);
    expect(s).toMatchObject({ primaryBoundaryId: 1, latestBoundaryId: 2, confirmedCount: 1, waitingCount: 1 });
    expect(s.newerWaitingPlot?.fieldSurveyId).toBe(2);

    const same = plot(1, "2026-01-01T00:00:00Z");
    const deduped = summarizeCaseFieldMaps({
      affectedFields: [plot(1, "2026-01-01T00:00:00Z")],
      inspectorAttachment: { clientUuid: "c", arrived: true, confirmed: true, boundary: same },
    });
    expect(deduped.plots).toHaveLength(1);
    expect(deduped.newerWaitingPlot).toBeNull();
  });
  it("uses the waiting plot as primary when nothing is confirmed", () => {
    const waiting = plot(5, "2026-02-01T00:00:00Z");
    const s = summarizeCaseFieldMaps({ inspectorAttachment: { clientUuid: "c", arrived: true, confirmed: false, boundary: waiting } });
    expect(s).toMatchObject({ primaryBoundaryId: 5, newerWaitingPlot: null, state: "ready" });
  });

  it("deduplicates multi-version confirmed fields and sums only latest confirmed hectares in summarizeFieldMapTriage", () => {
    const poly = {
      type: "Polygon" as const,
      coordinates: [[[120.64, 14.09], [120.642, 14.09], [120.642, 14.0914], [120.64, 14.0914], [120.64, 14.09]]] as [number, number][][],
    };
    const v1 = {
      type: "Feature" as const,
      id: "1",
      geometry: poly,
      properties: {
        id: 1,
        capturedAt: "2026-10-01T00:00:00Z",
        areaSqm: 10_000,
        areaSource: "device_reported" as const,
        affectedAreas: [],
        affectedAreaSqm: 2_000,
        affectedAreaMeasurement: "measured" as const,
        cases: [{ uuid: "c1", referenceCode: "CG-1", link: "confirmed" as const }],
        inspector: { uuid: "i1", name: "Ana" },
      },
    };
    const v2Confirmed = {
      ...v1,
      id: "2",
      properties: {
        ...v1.properties,
        id: 2,
        outlineFromSurveyId: 1,
        capturedAt: "2026-10-03T00:00:00Z",
        areaSqm: 15_000,
        affectedAreaSqm: 3_000,
      },
    };
    const v3Waiting = {
      ...v1,
      id: "3",
      properties: {
        ...v1.properties,
        id: 3,
        outlineFromSurveyId: 2,
        capturedAt: "2026-10-05T00:00:00Z",
        areaSqm: 18_000,
        cases: [{ uuid: "c1", referenceCode: "CG-1", link: "attached" as const }],
      },
    };
    const unlinked = {
      ...v1,
      id: "4",
      geometry: {
        type: "Polygon" as const,
        coordinates: [[[120.66, 14.09], [120.662, 14.09], [120.662, 14.0914], [120.66, 14.0914], [120.66, 14.09]]] as [number, number][][],
      },
      properties: { ...v1.properties, id: 4, cases: [] },
    };

    const summary = summarizeFieldMapTriage([v1, v2Confirmed, v3Waiting, unlinked], []);
    expect(summary).toEqual({
      confirmedFieldCount: 1,
      confirmedAreaHa: 1.5,
      confirmedMeasuredDamageHa: 0.3,
      hasMeasuredDamage: true,
      waitingCount: 1,
      overlapPairCount: 0,
      unlinkedCount: 1,
    });
  });
});
