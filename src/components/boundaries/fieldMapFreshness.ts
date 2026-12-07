import type { DiseaseReport } from "../../domain/report.types";
import type { FieldSurveyBoundaryFeature, FieldSurveyPolygon } from "../../domain/fieldSurvey.types";
import { polygonOverlap, type CrossCaseOverlapPair } from "./boundaryGeometry";
import { fieldMapStatus, isAffectedAreaMeasured } from "./fieldMapStatus";

const SAME_FIELD_OVERLAP_RATIO = 0.5;
const SAME_CASE_OVERLAP_RATIO = 0.15;

function sharesAnyCase(a: FieldSurveyBoundaryFeature, b: FieldSurveyBoundaryFeature): boolean {
  if (a.properties.cases.length === 0 || b.properties.cases.length === 0) return false;
  const aCases = new Set(a.properties.cases.map((link) => link.uuid));
  return b.properties.cases.some((link) => aCases.has(link.uuid));
}

function compareGroupMembersConfirmedFirst(
  a: FieldSurveyBoundaryFeature,
  b: FieldSurveyBoundaryFeature,
): number {
  const aConfirmed = fieldMapStatus(a) === "confirmed" ? 0 : 1;
  const bConfirmed = fieldMapStatus(b) === "confirmed" ? 0 : 1;
  if (aConfirmed !== bConfirmed) return aConfirmed - bConfirmed;
  return comparePlotsNewestFirst(a.properties, b.properties);
}

/**
 * Group repeat surveys by reused outline or symmetric polygon overlap,
 * choosing the latest confirmed survey as group[0] (falling back to latest
 * captured only when a group has no confirmed surveys).
 */
export function groupFieldSurveys(features: readonly FieldSurveyBoundaryFeature[]): FieldSurveyBoundaryFeature[][] {
  const sorted = [...features].sort((a, b) => comparePlotsNewestFirst(a.properties, b.properties));
  const parent = sorted.map((_, index) => index);
  const root = (index: number): number => (parent[index] === index ? index : root(parent[index]));

  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const newer = sorted[i];
      const older = sorted[j];
      const reused = newer.properties.outlineFromSurveyId === older.properties.id
        || older.properties.outlineFromSurveyId === newer.properties.id;
      let redraw = false;
      if (!reused) {
        const overlap = polygonOverlap(newer.geometry, older.geometry);
        if (overlap.intersects) {
          const threshold = sharesAnyCase(newer, older) ? SAME_CASE_OVERLAP_RATIO : SAME_FIELD_OVERLAP_RATIO;
          redraw = overlap.ratioOfSmaller >= threshold;
        }
      }
      if (reused || redraw) parent[root(j)] = root(i);
    }
  }

  const groups = new Map<number, FieldSurveyBoundaryFeature[]>();
  sorted.forEach((feature, index) => {
    const key = root(index);
    groups.set(key, [...(groups.get(key) ?? []), feature]);
  });

  return [...groups.values()].map((group) => [...group].sort(compareGroupMembersConfirmedFirst));
}

export interface PlotForSupersession {
  id: number;
  outlineFromSurveyId: number | null;
  geometry?: FieldSurveyPolygon;
}

/**
 * Under per-field cardinality, returns the IDs of existing confirmed plots on
 * the same case that a newly confirmed plot supersedes (via outline lineage or
 * polygon overlap), leaving separate non-overlapping parcels intact.
 */
export function supersededConfirmedIdsForNewPlot(
  newPlot: PlotForSupersession,
  existingConfirmed: readonly PlotForSupersession[],
): Set<number> {
  const superseded = new Set<number>();
  for (const existing of existingConfirmed) {
    if (existing.id === newPlot.id) continue;
    const sameLineage = newPlot.outlineFromSurveyId === existing.id
      || existing.outlineFromSurveyId === newPlot.id;
    const overlap = polygonOverlap(newPlot.geometry, existing.geometry);
    if (sameLineage || (overlap.intersects && overlap.ratioOfSmaller >= SAME_CASE_OVERLAP_RATIO)) {
      superseded.add(existing.id);
    }
  }
  return superseded;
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

export interface FieldMapTriageSummary {
  confirmedFieldCount: number;
  confirmedAreaHa: number;
  confirmedMeasuredDamageHa: number;
  hasMeasuredDamage: boolean;
  waitingCount: number;
  overlapPairCount: number;
  unlinkedCount: number;
}

export function summarizeFieldMapTriage(
  features: readonly FieldSurveyBoundaryFeature[],
  crossCaseOverlaps: readonly CrossCaseOverlapPair[],
): FieldMapTriageSummary {
  const groups = groupFieldSurveys(features);
  let confirmedFieldCount = 0;
  let confirmedAreaSqm = 0;
  let confirmedMeasuredDamageSqm = 0;
  let hasMeasuredDamage = false;

  for (const group of groups) {
    const rep = group[0];
    if (!rep || fieldMapStatus(rep) !== "confirmed") continue;
    confirmedFieldCount += 1;
    confirmedAreaSqm += rep.properties.areaSqm;
    if (isAffectedAreaMeasured(rep.properties.affectedAreaSqm, rep.properties.affectedAreaMeasurement)) {
      hasMeasuredDamage = true;
      confirmedMeasuredDamageSqm += rep.properties.affectedAreaSqm ?? 0;
    }
  }

  let waitingCount = 0;
  let unlinkedCount = 0;
  for (const feature of features) {
    const status = fieldMapStatus(feature);
    if (status === "waiting") waitingCount += 1;
    else if (status === "unlinked") unlinkedCount += 1;
  }

  return {
    confirmedFieldCount,
    confirmedAreaHa: confirmedAreaSqm / 10_000,
    confirmedMeasuredDamageHa: confirmedMeasuredDamageSqm / 10_000,
    hasMeasuredDamage,
    waitingCount,
    overlapPairCount: crossCaseOverlaps.length,
    unlinkedCount,
  };
}
