import { describe, expect, it } from "vitest";
import type { FieldSurveyBoundaryFeature, FieldSurveyPolygon, FieldSurveyPosition } from "../../domain/fieldSurvey.types";
import { detectCrossCaseOverlaps, polygonOverlap } from "./boundaryGeometry";

function rect(west: number, south: number, east: number, north: number): FieldSurveyPolygon {
  const ring: FieldSurveyPosition[] = [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
    [west, south],
  ];
  return { type: "Polygon", coordinates: [ring] };
}

function feature(
  id: number,
  geometry: FieldSurveyPolygon,
  cases: FieldSurveyBoundaryFeature["properties"]["cases"] = [],
): FieldSurveyBoundaryFeature {
  return {
    type: "Feature",
    id: String(id),
    geometry,
    properties: {
      id,
      capturedAt: `2026-01-0${id}T00:00:00Z`,
      outlineFromSurveyId: null,
      areaSqm: 10_000,
      areaSource: "device_reported",
      affectedAreas: [],
      affectedAreaSqm: null,
      cases,
      inspector: { uuid: "u1", name: "Maria Santos" },
    },
  };
}

describe("boundaryGeometry", () => {
  it("measures symmetric overlap for shifted redraws (<60% bbox)", () => {
    const a = rect(120.65, 14.09, 120.651, 14.091);
    const b = rect(120.6505, 14.09, 120.6515, 14.091);
    const ab = polygonOverlap(a, b);
    const ba = polygonOverlap(b, a);
    expect(ab.intersects).toBe(true);
    expect(ab.ratioOfSmaller).toBeCloseTo(0.5, 4);
    expect(ba.ratioOfSmaller).toBeCloseTo(0.5, 4);
    expect(ab.intersectionRings.length).toBeGreaterThan(0);
  });

  it("does not flag adjacent neighbors that only share an edge", () => {
    const left = rect(120.65, 14.09, 120.651, 14.091);
    const right = rect(120.651, 14.09, 120.652, 14.091);
    const result = polygonOverlap(left, right);
    expect(result.intersects).toBe(false);
    expect(result.ratioOfSmaller).toBe(0);
    expect(result.intersectionRings).toEqual([]);
  });

  it("handles concave L-shaped polygons accurately", () => {
    // L-shape covering west half + south half of [120.65..120.652, 14.09..14.092]
    const lShape: FieldSurveyPolygon = {
      type: "Polygon",
      coordinates: [[
        [120.65, 14.09],
        [120.652, 14.09],
        [120.652, 14.091],
        [120.651, 14.091],
        [120.651, 14.092],
        [120.65, 14.092],
        [120.65, 14.09],
      ]],
    };
    // Square sitting purely inside the concave notch [120.651..120.652, 14.091..14.092]
    const inNotch = rect(120.6511, 14.0911, 120.6519, 14.0919);
    expect(polygonOverlap(lShape, inNotch).intersects).toBe(false);

    // Square overlapping the arm of the L
    const onArm = rect(120.6502, 14.0902, 120.6508, 14.0908);
    const hit = polygonOverlap(lShape, onArm);
    expect(hit.intersects).toBe(true);
    expect(hit.ratioOfSmaller).toBeCloseTo(1, 4);
  });

  it("detects cross-case overlaps between different confirmed cases and ignores same-case or unconfirmed", () => {
    const caseA = feature(1, rect(120.65, 14.09, 120.651, 14.091), [
      { uuid: "case-a", referenceCode: "CG-0001", link: "confirmed" },
    ]);
    const caseB = feature(2, rect(120.6507, 14.09, 120.6517, 14.091), [
      { uuid: "case-b", referenceCode: "CG-0002", link: "confirmed" },
    ]);
    const sameCaseA = feature(3, rect(120.6502, 14.09, 120.6512, 14.091), [
      { uuid: "case-a", referenceCode: "CG-0001", link: "confirmed" },
    ]);
    const unconfirmed = feature(4, rect(120.65, 14.09, 120.651, 14.091), [
      { uuid: "case-c", referenceCode: "CG-0003", link: "attached" },
    ]);

    const pairs = detectCrossCaseOverlaps([caseA, caseB, sameCaseA, unconfirmed]);
    // caseA <-> caseB (30% overlap) and caseB <-> sameCaseA (50% overlap), but NOT caseA <-> sameCaseA and NOT unconfirmed
    expect(pairs.map((p) => [p.first.properties.id, p.second.properties.id])).toEqual([
      [1, 2],
      [2, 3],
    ]);
  });
});
