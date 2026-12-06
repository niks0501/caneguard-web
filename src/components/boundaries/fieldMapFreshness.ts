import type { DiseaseReport } from "../../domain/report.types";
import type { FieldSurveyBoundaryFeature } from "../../domain/fieldSurvey.types";
import { boundaryCentroid, pointInBoundary } from "../reports/boundaryShape";

/** Group repeat surveys by reused outline or substantially overlapping redraw. */
export function groupFieldSurveys(features: readonly FieldSurveyBoundaryFeature[]): FieldSurveyBoundaryFeature[][] {
  const sorted = [...features].sort((a, b) => comparePlotsNewestFirst(a.properties, b.properties));
  const parent = sorted.map((_, index) => index);
  const root = (index: number): number => parent[index] === index ? index : root(parent[index]);
  const bounds = (feature: FieldSurveyBoundaryFeature) => {
    const points = feature.geometry.coordinates[0] ?? [];
    if (!points.length) return null;
    return [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1])),
      Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))];
  };
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const newer = sorted[i], older = sorted[j];
      const reused = newer.properties.outlineFromSurveyId === older.properties.id || older.properties.outlineFromSurveyId === newer.properties.id;
      const a = bounds(newer), b = bounds(older), centre = boundaryCentroid(newer.geometry);
      let redraw = false;
      if (a && b && centre && pointInBoundary(older.geometry, centre)) {
        const overlap = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
        const smaller = Math.min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]));
        redraw = smaller > 0 && overlap / smaller >= 0.6;
      }
      if (reused || redraw) parent[root(j)] = root(i);
    }
  }
  const groups = new Map<number, FieldSurveyBoundaryFeature[]>();
  sorted.forEach((feature, index) => {
    const key = root(index);
    groups.set(key, [...(groups.get(key) ?? []), feature]);
  });
  return [...groups.values()];
}

export interface PlotChronologyItem {
  id: number;
  capturedAt: string;
  outlineFromSurveyId?: number | null;
}

function capturedMs(item: PlotChronologyItem): number {
  const ms = Date.parse(item.capturedAt);
  return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms;
}

export function comparePlotsNewestFirst(a: PlotChronologyItem, b: PlotChronologyItem): number {
  const am = capturedMs(a);
  const bm = capturedMs(b);
  if (am !== bm) return am > bm ? -1 : 1;
  return b.id - a.id;
}

export function sortPlotsNewestFirst<T extends PlotChronologyItem>(items: readonly T[]): T[] {
  return [...items].sort(comparePlotsNewestFirst);
}

export function latestPlotId(items: readonly PlotChronologyItem[]): number | null {
  return sortPlotsNewestFirst(items)[0]?.id ?? null;
}

/** Older plot id -> ids of newer plots re-measured from it, newest first. */
export function supersedingPlotIds(items: readonly PlotChronologyItem[]): Map<number, number[]> {
  const result = new Map<number, number[]>();
  for (const item of sortPlotsNewestFirst(items)) {
    const older = item.outlineFromSurveyId;
    if (older === null || older === undefined || older === item.id) continue;
    result.set(older, [...(result.get(older) ?? []), item.id]);
  }
  return result;
}

export type CaseFieldMapPlotStatus = "confirmed" | "waiting";

export interface CaseFieldMapPlot {
  fieldSurveyId: number;
  label: string | null;
  capturedAt: string;
  status: CaseFieldMapPlotStatus;
  outlineFromSurveyId: number | null;
  inspectorName: string;
  areaSqm: number;
  affectedPercent: number | null;
}

export interface CaseFieldMapSummary {
  state: "ready" | "pending_sync" | "none";
  plots: CaseFieldMapPlot[];
  primaryBoundaryId: number | null;
  latestBoundaryId: number | null;
  newerWaitingPlot: CaseFieldMapPlot | null;
  pendingSync: boolean;
  confirmedCount: number;
  waitingCount: number;
}

type PlotSource = NonNullable<DiseaseReport["affectedFields"]>[number];

function toPlot(field: Pick<PlotSource, "fieldSurveyId" | "label" | "capturedAt" | "outlineFromSurveyId" | "inspector" | "areaSqm" | "affectedPercent">, status: CaseFieldMapPlotStatus): CaseFieldMapPlot {
  return {
    fieldSurveyId: field.fieldSurveyId,
    label: field.label ?? null,
    capturedAt: field.capturedAt,
    status,
    outlineFromSurveyId: field.outlineFromSurveyId ?? null,
    inspectorName: field.inspector.name,
    areaSqm: field.areaSqm,
    affectedPercent: field.affectedPercent,
  };
}

const asItem = (plot: CaseFieldMapPlot): PlotChronologyItem => ({
  id: plot.fieldSurveyId,
  capturedAt: plot.capturedAt,
});

export function summarizeCaseFieldMaps(
  report: Pick<DiseaseReport, "affectedFields" | "inspectorAttachment">,
): CaseFieldMapSummary {
  const byId = new Map<number, CaseFieldMapPlot>();
  for (const field of report.affectedFields ?? []) {
    if (!byId.has(field.fieldSurveyId)) byId.set(field.fieldSurveyId, toPlot(field, "confirmed"));
  }
  const attached = report.inspectorAttachment?.boundary;
  if (attached && !byId.has(attached.fieldSurveyId)) byId.set(attached.fieldSurveyId, toPlot(attached, "waiting"));

  const plots = [...byId.values()].sort((a, b) => comparePlotsNewestFirst(asItem(a), asItem(b)));
  const pendingSync = Boolean(report.inspectorAttachment && !report.inspectorAttachment.boundary);
  const newestConfirmed = plots.find((plot) => plot.status === "confirmed") ?? null;
  const newestWaiting = plots.find((plot) => plot.status === "waiting") ?? null;
  const primary = newestConfirmed ?? newestWaiting;
  const newerWaitingPlot = newestConfirmed && newestWaiting
    && comparePlotsNewestFirst(asItem(newestWaiting), asItem(newestConfirmed)) < 0
    ? newestWaiting
    : null;

  return {
    state: plots.length > 0 ? "ready" : pendingSync ? "pending_sync" : "none",
    plots,
    primaryBoundaryId: primary?.fieldSurveyId ?? null,
    latestBoundaryId: plots[0]?.fieldSurveyId ?? null,
    newerWaitingPlot,
    pendingSync,
    confirmedCount: plots.filter((plot) => plot.status === "confirmed").length,
    waitingCount: plots.filter((plot) => plot.status === "waiting").length,
  };
}
