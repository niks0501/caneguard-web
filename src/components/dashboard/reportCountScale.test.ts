import { describe, expect, it } from "vitest";
import type { MapPaint } from "../../theme/mapTheme";
import {
  REPORT_COUNT_MIN,
  REPORT_COUNT_MIN_HIGH,
  REPORT_COUNT_STROKE_WIDTH,
  REPORT_COUNT_TEXT_HALO_WIDTH,
  reportCountFillColor,
  reportCountFillExpression,
  reportCountLegend,
  reportCountScaleBounds,
  reportCountStrokeColorExpression,
  reportCountTextColorExpression,
  reportCountTextHaloColorExpression,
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
  reportCountLow: "#fde047",
  reportCountMid: "#f59e0b",
  reportCountHigh: "#c2410c",
  reportCountLowStroke: "#b45309",
  reportCountTextLow: "#1d2720",
  reportCountTextHigh: "#ffffff",
};

const DARK_PAINT: MapPaint = {
  ...PAPER_PAINT,
  ink: "#ede9df",
  note: "#e9c46a",
  onPin: "#20241f",
  halo: "#20241f",
  label: "#ede9df",
  reportCountLow: "#fef08a",
  reportCountMid: "#f59e0b",
  reportCountHigh: "#f97316",
  reportCountLowStroke: "#20241f",
  reportCountTextLow: "#20241f",
  reportCountTextHigh: "#20241f",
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

function hexGreenChannel(hex: string): number {
  return Number.parseInt(hex.slice(3, 5), 16);
}

describe("reportCountScale", () => {
  it("gives zero and non-positive counts no report fill", () => {
    expect(reportCountFillColor(0, PAPER_PAINT)).toBeNull();
    expect(reportCountFillColor(-1, PAPER_PAINT)).toBeNull();
    expect(reportCountFillColor(Number.NaN, PAPER_PAINT)).toBeNull();
    expect(resolveReportCountStyle(0, PAPER_PAINT)).toBeNull();
    expect(resolveReportCountStyle(0, DARK_PAINT)).toBeNull();
  });

  it("maps low counts to yellow and intensifies continuously to orange at high counts", () => {
    for (const paint of [PAPER_PAINT, DARK_PAINT]) {
      const low = reportCountFillColor(1, paint, 6)!;
      const midLow = reportCountFillColor(2, paint, 6)!;
      const mid = reportCountFillColor(3.5, paint, 6)!;
      const midHigh = reportCountFillColor(5, paint, 6)!;
      const high = reportCountFillColor(6, paint, 6)!;

      expect(low).toBe(paint.reportCountLow);
      expect(mid).toBe(paint.reportCountMid);
      expect(high).toBe(paint.reportCountHigh);
      // Moving from yellow to orange monotonically lowers the green channel.
      expect(hexGreenChannel(low)).toBeGreaterThan(hexGreenChannel(midLow));
      expect(hexGreenChannel(midLow)).toBeGreaterThan(hexGreenChannel(mid));
      expect(hexGreenChannel(mid)).toBeGreaterThan(hexGreenChannel(midHigh));
      expect(hexGreenChannel(midHigh)).toBeGreaterThan(hexGreenChannel(high));
    }
  });

  it("keeps strictly ascending stops at maxCount=1 and scales upper bound above 6", () => {
    const singleBounds = reportCountScaleBounds(1);
    expect(singleBounds.min).toBe(REPORT_COUNT_MIN);
    expect(singleBounds.high).toBe(REPORT_COUNT_MIN_HIGH);
    expect(singleBounds.mid).toBeGreaterThan(singleBounds.min);
    expect(singleBounds.high).toBeGreaterThan(singleBounds.mid);

    const highBounds = reportCountScaleBounds(15);
    expect(highBounds.min).toBe(1);
    expect(highBounds.mid).toBe(8);
    expect(highBounds.high).toBe(15);

    expect(reportCountLegend(1)).toEqual({
      min: 1,
      high: 6,
      lowLabel: "Low (1 report)",
      highLabel: "High (6+ reports)",
    });
    expect(reportCountLegend(6)).toEqual({
      min: 1,
      high: 6,
      lowLabel: "Low (1 report)",
      highLabel: "High (6+ reports)",
    });
    expect(reportCountLegend(15)).toEqual({
      min: 1,
      high: 15,
      lowLabel: "Low (1 report)",
      highLabel: "High (15 reports)",
    });
  });

  it("aligns MapLibre interpolate and step expressions with resolveReportCountStyle in Paper and Dark themes", () => {
    for (const paint of [PAPER_PAINT, DARK_PAINT]) {
      const fillExpr = reportCountFillExpression("submitted", paint, 8);
      expect(fillExpr).toEqual([
        "interpolate",
        ["linear"],
        ["get", "submitted"],
        1,
        paint.reportCountLow,
        4.5,
        paint.reportCountMid,
        8,
        paint.reportCountHigh,
      ]);

      const strokeExpr = reportCountStrokeColorExpression("submitted", paint);
      const textExpr = reportCountTextColorExpression("count", paint, 8);
      const haloColorExpr = reportCountTextHaloColorExpression("count", paint, 8);

      for (const count of [1, 2, 4, 6, 7, 8]) {
        const expected = resolveReportCountStyle(count, paint, 8)!;
        expect(expected.strokeWidth).toBe(REPORT_COUNT_STROKE_WIDTH);
        expect(expected.textHaloWidth).toBe(REPORT_COUNT_TEXT_HALO_WIDTH);
        expect(evaluateStepExpression<string>(strokeExpr, count)).toBe(expected.strokeColor);
        expect(evaluateStepExpression<string>(textExpr, count)).toBe(expected.textColor);
        expect(evaluateStepExpression<string>(haloColorExpr, count)).toBe(expected.textHaloColor);
      }

      expect(resolveReportCountStyle(1, paint, 8)).toMatchObject({
        fill: paint.reportCountLow,
        strokeColor: paint.reportCountLowStroke,
        textColor: paint.reportCountTextLow,
      });
      expect(resolveReportCountStyle(8, paint, 8)).toMatchObject({
        fill: paint.reportCountHigh,
        strokeColor: paint.halo,
        textColor: paint.reportCountTextHigh,
      });
    }
  });
});
