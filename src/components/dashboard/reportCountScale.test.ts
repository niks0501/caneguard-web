import { describe, expect, it } from "vitest";
import type { MapPaint } from "../../theme/mapTheme";
import {
  REPORT_COUNT_BANDS,
  REPORT_COUNT_BAND_BREAKS,
  reportCountBandFor,
  reportCountFillExpression,
  reportCountLegendEntries,
  reportCountStrokeColorExpression,
  reportCountStrokeWidthExpression,
  reportCountTextColorExpression,
  reportCountTextHaloColorExpression,
  reportCountTextHaloWidthExpression,
  resolveReportCountStyle,
} from "./reportCountScale";

const PAPER_PAINT: MapPaint = {
  ink: "#1d2720",
  note: "#8a4a06",
  onPin: "#ffffff",
  halo: "#ffffff",
  label: "#1d2720",
  boundaryFill: "#2d6b40",
  boundaryLine: "#1e452a",
  boundarySelected: "#b8ad73",
  boundaryDamage: "#8a4a06",
  boundaryWaiting: "#ae8a1b",
  boundaryWaitingLine: "#45370b",
  boundaryUnlinked: "#4a5650",
  reportCountBand1: "#749926",
  reportCountBand2: "#1e452a",
};

const DARK_PAINT: MapPaint = {
  ...PAPER_PAINT,
  ink: "#ede9df",
  note: "#e9c46a",
  onPin: "#20241f",
  halo: "#20241f",
  label: "#ede9df",
  reportCountBand1: "#5f7f5b",
  reportCountBand2: "#cfe0c6",
};

function evaluateStepExpression<T>(expression: unknown, value: number): T {
  const parts = expression as unknown[];
  expect(parts[0]).toBe("step");
  let output = parts[2] as T;
  for (let index = 3; index < parts.length; index += 2) {
    const threshold = parts[index] as number;
    if (value >= threshold) {
      output = parts[index + 1] as T;
    }
  }
  return output;
}

describe("reportCountScale", () => {
  it("gives zero and non-positive counts no report fill", () => {
    expect(reportCountBandFor(0)).toBeNull();
    expect(reportCountBandFor(-1)).toBeNull();
    expect(reportCountBandFor(Number.NaN)).toBeNull();
    expect(resolveReportCountStyle(0, PAPER_PAINT)).toBeNull();
    expect(resolveReportCountStyle(0, DARK_PAINT)).toBeNull();
  });

  it("maps boundary counts 1, 2, 5, 6 and 100 to the exact fixed bands matching the legend", () => {
    expect(REPORT_COUNT_BAND_BREAKS).toEqual({ moderateMin: 2, highMin: 6 });
    expect(REPORT_COUNT_BANDS.map((band) => band.label)).toEqual([
      "1 report",
      "2–5 reports",
      "6+ reports",
    ]);

    expect(reportCountBandFor(1)?.id).toBe("single");
    expect(reportCountBandFor(1)?.label).toBe("1 report");
    expect(reportCountBandFor(2)?.id).toBe("moderate");
    expect(reportCountBandFor(5)?.id).toBe("moderate");
    expect(reportCountBandFor(6)?.id).toBe("high");
    expect(reportCountBandFor(100)?.id).toBe("high");

    const legend = reportCountLegendEntries();
    expect(legend.map((entry) => entry.label)).toEqual([
      "1 report",
      "2–5 reports",
      "6+ reports",
    ]);
    expect(legend[0].swatchClassName).toContain("decision-map__legend-swatch--outline");
    expect(legend[1].swatchClassName).toContain("kpi-band-fill--1");
    expect(legend[2].swatchClassName).toContain("kpi-band-fill--2");
  });

  it("keeps equal counts at the exact same shade within a theme and aligns MapLibre expressions with the band table", () => {
    for (const paint of [PAPER_PAINT, DARK_PAINT]) {
      const fillExpr = reportCountFillExpression("submitted", paint);
      const strokeExpr = reportCountStrokeColorExpression("submitted", paint);
      const widthExpr = reportCountStrokeWidthExpression("submitted");
      const textExpr = reportCountTextColorExpression("count", paint);
      const haloColorExpr = reportCountTextHaloColorExpression("count", paint);
      const haloWidthExpr = reportCountTextHaloWidthExpression("count");

      // Equal counts always resolve to identical styles regardless of repeated lookups.
      expect(resolveReportCountStyle(2, paint)).toEqual(resolveReportCountStyle(2, paint));
      expect(resolveReportCountStyle(2, paint)).toEqual(resolveReportCountStyle(5, paint));
      expect(resolveReportCountStyle(6, paint)).toEqual(resolveReportCountStyle(100, paint));

      for (const count of [1, 2, 5, 6, 100]) {
        const expected = resolveReportCountStyle(count, paint)!;
        expect(evaluateStepExpression<string>(fillExpr, count)).toBe(expected.fill);
        expect(evaluateStepExpression<string>(strokeExpr, count)).toBe(expected.strokeColor);
        expect(evaluateStepExpression<number>(widthExpr, count)).toBe(expected.strokeWidth);
        if (count > 1) {
          expect(evaluateStepExpression<string>(textExpr, count)).toBe(expected.textColor);
          expect(evaluateStepExpression<string>(haloColorExpr, count)).toBe(expected.textHaloColor);
          expect(evaluateStepExpression<number>(haloWidthExpr, count)).toBe(expected.textHaloWidth);
        }
      }

      // Band 1 is a surface center with band-1 outline; 2-5 is solid band 1; 6+ is solid band 2.
      expect(resolveReportCountStyle(1, paint)).toMatchObject({
        fill: paint.halo,
        strokeColor: paint.reportCountBand1,
        strokeWidth: 3,
      });
      expect(resolveReportCountStyle(2, paint)).toMatchObject({
        fill: paint.reportCountBand1,
        strokeColor: paint.halo,
        strokeWidth: 2,
        textColor: paint.label,
        textHaloColor: paint.halo,
        textHaloWidth: 1.25,
      });
      expect(resolveReportCountStyle(6, paint)).toMatchObject({
        fill: paint.reportCountBand2,
        strokeColor: paint.halo,
        strokeWidth: 2,
        textColor: paint.onPin,
        textHaloColor: paint.reportCountBand2,
        textHaloWidth: 1,
      });
    }
  });
});
