import type { ExpressionSpecification } from "maplibre-gl";
import type { MapPaint } from "../../theme/mapTheme";

/**
 * Yellow-to-orange report-concentration gradient for the Home -> Trends map.
 *
 * Counts map continuously from low (yellow) through amber to high (orange)
 * using MapLibre's linear sRGB interpolation so both Barangay circles and GPS
 * points convey report concentration at a glance. The scale always anchors low
 * at 1 report and keeps a floor of 6 reports for the high stop so small slices
 * never falsely paint 1–2 reports at maximum intensity, while scaling up when
 * a view holds higher counts so busy areas stay visually distinct.
 */

export const REPORT_COUNT_MIN = 1;
export const REPORT_COUNT_MIN_HIGH = 6;
export const REPORT_COUNT_STROKE_WIDTH = 2;
export const REPORT_COUNT_TEXT_HALO_WIDTH = 1;

export interface ReportCountScaleBounds {
  readonly min: number;
  readonly mid: number;
  readonly high: number;
  readonly highTextThreshold: number;
}

export interface ReportCountLegend {
  readonly min: number;
  readonly high: number;
  readonly lowLabel: string;
  readonly highLabel: string;
}

export interface ReportCountPaintStyle {
  readonly fill: string;
  readonly strokeColor: string;
  readonly strokeWidth: number;
  readonly textColor: string;
  readonly textHaloColor: string;
  readonly textHaloWidth: number;
}

export function reportCountScaleBounds(
  maxCount = REPORT_COUNT_MIN_HIGH,
): ReportCountScaleBounds {
  const safeMax = Number.isFinite(maxCount)
    ? Math.floor(maxCount)
    : REPORT_COUNT_MIN_HIGH;
  const high = Math.max(REPORT_COUNT_MIN_HIGH, safeMax);
  const mid = (REPORT_COUNT_MIN + high) / 2;
  const highTextThreshold = Math.min(
    high,
    Math.ceil(REPORT_COUNT_MIN + (high - REPORT_COUNT_MIN) * 0.85),
  );
  return {
    min: REPORT_COUNT_MIN,
    mid,
    high,
    highTextThreshold,
  };
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, "");
  const expanded =
    clean.length === 3
      ? clean
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(expanded)) return null;
  const value = Number.parseInt(expanded, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function formatHexRgb(r: number, g: number, b: number): string {
  const clamp = (channel: number) =>
    Math.max(0, Math.min(255, Math.round(channel)))
      .toString(16)
      .padStart(2, "0");
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

function interpolateHex(startHex: string, endHex: string, ratio: number): string {
  const start = parseHexRgb(startHex);
  const end = parseHexRgb(endHex);
  if (!start || !end) return ratio < 0.5 ? startHex : endHex;
  const t = Math.max(0, Math.min(1, ratio));
  return formatHexRgb(
    start[0] + (end[0] - start[0]) * t,
    start[1] + (end[1] - start[1]) * t,
    start[2] + (end[2] - start[2]) * t,
  );
}

/** Resolve the exact yellow-to-orange fill color for a count, or null when count <= 0. */
export function reportCountFillColor(
  count: number,
  paint: MapPaint,
  maxCount = REPORT_COUNT_MIN_HIGH,
): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  const { min, mid, high } = reportCountScaleBounds(maxCount);
  if (count <= min) return paint.reportCountLow;
  if (count >= high) return paint.reportCountHigh;
  if (count <= mid) {
    return interpolateHex(
      paint.reportCountLow,
      paint.reportCountMid,
      (count - min) / (mid - min),
    );
  }
  return interpolateHex(
    paint.reportCountMid,
    paint.reportCountHigh,
    (count - mid) / (high - mid),
  );
}

/** Resolve exact paint values for one count in the active theme, or null when count <= 0. */
export function resolveReportCountStyle(
  count: number,
  paint: MapPaint,
  maxCount = REPORT_COUNT_MIN_HIGH,
): ReportCountPaintStyle | null {
  const fill = reportCountFillColor(count, paint, maxCount);
  if (!fill) return null;
  const { highTextThreshold } = reportCountScaleBounds(maxCount);
  const isHighText = count >= highTextThreshold;
  return {
    fill,
    strokeColor: count < 2 ? paint.reportCountLowStroke : paint.halo,
    strokeWidth: REPORT_COUNT_STROKE_WIDTH,
    textColor: isHighText ? paint.reportCountTextHigh : paint.reportCountTextLow,
    textHaloColor: isHighText ? paint.reportCountHigh : paint.reportCountLow,
    textHaloWidth: REPORT_COUNT_TEXT_HALO_WIDTH,
  };
}

/** Legend endpoints derived directly from the active scale bounds. */
export function reportCountLegend(
  maxCount = REPORT_COUNT_MIN_HIGH,
): ReportCountLegend {
  const safeMax = Number.isFinite(maxCount)
    ? Math.floor(maxCount)
    : REPORT_COUNT_MIN_HIGH;
  const { min, high } = reportCountScaleBounds(maxCount);
  return {
    min,
    high,
    lowLabel: "Low (1 report)",
    highLabel:
      safeMax > REPORT_COUNT_MIN_HIGH
        ? `High (${high} reports)`
        : `High (${REPORT_COUNT_MIN_HIGH}+ reports)`,
  };
}

export function reportCountFillExpression(
  countProperty: string,
  paint: MapPaint,
  maxCount = REPORT_COUNT_MIN_HIGH,
): ExpressionSpecification {
  const { min, mid, high } = reportCountScaleBounds(maxCount);
  return [
    "interpolate",
    ["linear"],
    ["get", countProperty],
    min,
    paint.reportCountLow,
    mid,
    paint.reportCountMid,
    high,
    paint.reportCountHigh,
  ] as ExpressionSpecification;
}

export function reportCountStrokeColorExpression(
  countProperty: string,
  paint: MapPaint,
): ExpressionSpecification {
  return [
    "step",
    ["get", countProperty],
    paint.reportCountLowStroke,
    2,
    paint.halo,
  ] as ExpressionSpecification;
}

export function reportCountTextColorExpression(
  countProperty: string,
  paint: MapPaint,
  maxCount = REPORT_COUNT_MIN_HIGH,
): ExpressionSpecification {
  const { highTextThreshold } = reportCountScaleBounds(maxCount);
  return [
    "step",
    ["get", countProperty],
    paint.reportCountTextLow,
    highTextThreshold,
    paint.reportCountTextHigh,
  ] as ExpressionSpecification;
}

export function reportCountTextHaloColorExpression(
  countProperty: string,
  paint: MapPaint,
  maxCount = REPORT_COUNT_MIN_HIGH,
): ExpressionSpecification {
  const { highTextThreshold } = reportCountScaleBounds(maxCount);
  return [
    "step",
    ["get", countProperty],
    paint.reportCountLow,
    highTextThreshold,
    paint.reportCountHigh,
  ] as ExpressionSpecification;
}
