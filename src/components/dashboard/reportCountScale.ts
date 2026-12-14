import type { ExpressionSpecification } from "maplibre-gl";
import type { MapPaint } from "../../theme/mapTheme";
import { kpiBandFillClass, type KpiBand } from "./kpiBandEncoding";

/**
 * Fixed three-step report-count encoding for the Home -> Trends map.
 *
 * The breaks (1, 2–5, 6+) follow the GPS popup detail boundary (singletons,
 * shared locations that lazily load report details up to 5, and larger
 * link-only groups) and are reused on barangay circles so both layers share
 * one stable key across filter changes. They are display bands, never clinical
 * severity or SRA intervention thresholds.
 *
 * Every marker paints opaque fills from the existing `--kpi-band-1`,
 * `--kpi-band-2` and `--color-surface` tokens so underlying streets cannot
 * alter the perceived shade. In Dark mode, label ink on band 1 reaches 3.71:1,
 * so shared-marker numerals in band 2–5 are backed by a solid surface halo.
 */

export type ReportCountBandId = "single" | "moderate" | "high";

export const REPORT_COUNT_BAND_BREAKS = {
  moderateMin: 2,
  highMin: 6,
} as const;

export interface ReportCountBandSpec {
  readonly id: ReportCountBandId;
  readonly min: number;
  readonly max: number | null;
  readonly label: string;
  readonly style: "outline" | "solid";
  readonly kpiBand: Extract<KpiBand, 1 | 2>;
  readonly strokeWidth: number;
}

export const REPORT_COUNT_BANDS: readonly ReportCountBandSpec[] = [
  {
    id: "single",
    min: 1,
    max: 1,
    label: "1 report",
    style: "outline",
    kpiBand: 1,
    strokeWidth: 3,
  },
  {
    id: "moderate",
    min: REPORT_COUNT_BAND_BREAKS.moderateMin,
    max: REPORT_COUNT_BAND_BREAKS.highMin - 1,
    label: "2–5 reports",
    style: "solid",
    kpiBand: 1,
    strokeWidth: 2,
  },
  {
    id: "high",
    min: REPORT_COUNT_BAND_BREAKS.highMin,
    max: null,
    label: "6+ reports",
    style: "solid",
    kpiBand: 2,
    strokeWidth: 2,
  },
] as const;

export interface ReportCountLegendEntry {
  readonly id: ReportCountBandId;
  readonly label: string;
  readonly style: "outline" | "solid";
  readonly kpiBand: Extract<KpiBand, 1 | 2>;
  readonly swatchClassName: string;
}

export interface ReportCountPaintStyle {
  readonly band: ReportCountBandSpec;
  readonly fill: string;
  readonly strokeColor: string;
  readonly strokeWidth: number;
  readonly textColor: string;
  readonly textHaloColor: string;
  readonly textHaloWidth: number;
}

/** Resolve a positive report count to its fixed band; zero and non-positive counts have no fill. */
export function reportCountBandFor(count: number): ReportCountBandSpec | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  if (count < REPORT_COUNT_BAND_BREAKS.moderateMin) return REPORT_COUNT_BANDS[0];
  if (count < REPORT_COUNT_BAND_BREAKS.highMin) return REPORT_COUNT_BANDS[1];
  return REPORT_COUNT_BANDS[2];
}

/** Resolve exact paint values for one count in the active theme, or null when count <= 0. */
export function resolveReportCountStyle(
  count: number,
  paint: MapPaint,
): ReportCountPaintStyle | null {
  const band = reportCountBandFor(count);
  if (!band) return null;
  if (band.id === "single") {
    return {
      band,
      fill: paint.halo,
      strokeColor: paint.reportCountBand1,
      strokeWidth: band.strokeWidth,
      textColor: paint.label,
      textHaloColor: paint.halo,
      textHaloWidth: 1.5,
    };
  }
  if (band.id === "moderate") {
    return {
      band,
      fill: paint.reportCountBand1,
      strokeColor: paint.halo,
      strokeWidth: band.strokeWidth,
      textColor: paint.label,
      textHaloColor: paint.halo,
      textHaloWidth: 1.25,
    };
  }
  return {
    band,
    fill: paint.reportCountBand2,
    strokeColor: paint.halo,
    strokeWidth: band.strokeWidth,
    textColor: paint.onPin,
    textHaloColor: paint.reportCountBand2,
    textHaloWidth: 1,
  };
}

/** Legend entries derived directly from the shared band table so text and swatches stay in sync. */
export function reportCountLegendEntries(): readonly ReportCountLegendEntry[] {
  return REPORT_COUNT_BANDS.map((band) => ({
    id: band.id,
    label: band.label,
    style: band.style,
    kpiBand: band.kpiBand,
    swatchClassName:
      band.style === "outline"
        ? "decision-chart__swatch decision-map__legend-swatch decision-map__legend-swatch--outline"
        : `decision-chart__swatch decision-map__legend-swatch ${kpiBandFillClass(band.kpiBand)}`,
  }));
}

export function reportCountFillExpression(
  countProperty: string,
  paint: MapPaint,
): ExpressionSpecification {
  return [
    "step",
    ["get", countProperty],
    paint.halo,
    REPORT_COUNT_BAND_BREAKS.moderateMin,
    paint.reportCountBand1,
    REPORT_COUNT_BAND_BREAKS.highMin,
    paint.reportCountBand2,
  ] as ExpressionSpecification;
}

export function reportCountStrokeColorExpression(
  countProperty: string,
  paint: MapPaint,
): ExpressionSpecification {
  return [
    "step",
    ["get", countProperty],
    paint.reportCountBand1,
    REPORT_COUNT_BAND_BREAKS.moderateMin,
    paint.halo,
  ] as ExpressionSpecification;
}

export function reportCountStrokeWidthExpression(
  countProperty: string,
): ExpressionSpecification {
  return [
    "step",
    ["get", countProperty],
    REPORT_COUNT_BANDS[0].strokeWidth,
    REPORT_COUNT_BAND_BREAKS.moderateMin,
    REPORT_COUNT_BANDS[1].strokeWidth,
  ] as ExpressionSpecification;
}

export function reportCountTextColorExpression(
  countProperty: string,
  paint: MapPaint,
): ExpressionSpecification {
  return [
    "step",
    ["get", countProperty],
    paint.label,
    REPORT_COUNT_BAND_BREAKS.highMin,
    paint.onPin,
  ] as ExpressionSpecification;
}

export function reportCountTextHaloColorExpression(
  countProperty: string,
  paint: MapPaint,
): ExpressionSpecification {
  return [
    "step",
    ["get", countProperty],
    paint.halo,
    REPORT_COUNT_BAND_BREAKS.highMin,
    paint.reportCountBand2,
  ] as ExpressionSpecification;
}

export function reportCountTextHaloWidthExpression(
  countProperty: string,
): ExpressionSpecification {
  return [
    "step",
    ["get", countProperty],
    1.25,
    REPORT_COUNT_BAND_BREAKS.highMin,
    1,
  ] as ExpressionSpecification;
}
