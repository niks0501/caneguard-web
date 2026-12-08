import { routes } from "../../app/routes";
import type { FieldSurveyBoundaryFeature, FieldSurveyCaseLink } from "../../domain/fieldSurvey.types";
import { createReturnContext, type MapReturnContext } from "../navigation/mapNavigationContext";
import type { ReviewQueueContext } from "../reports/reviewQueueContext";
import {
  filterFieldMaps,
  type FieldMapFilters,
} from "./fieldMapStatus";

export const FIELD_MAPS_FALLBACK_URL = `${routes.monitoring}?view=boundaries`;

export const CASE_LINK_LABEL: Record<FieldSurveyCaseLink["link"], string> = {
  confirmed: "Confirmed",
  attached: "Waiting",
};

/** Every case that uses the map, confirmed ones first, so the first entry is the primary case. */
export function linkedCases(feature: FieldSurveyBoundaryFeature): FieldSurveyCaseLink[] {
  const { cases } = feature.properties;
  return [
    ...cases.filter((link) => link.link === "confirmed"),
    ...cases.filter((link) => link.link !== "confirmed"),
  ];
}

/** The Field maps URL that reopens this plot's panel with the same filters. */
export function fieldMapReturnTo(currentUrl: string, boundaryId: string | number): string {
  const [path, query = ""] = currentUrl.split("?");
  const params = new URLSearchParams(query);
  params.set("boundary", String(boundaryId));
  return `${path}?${params.toString()}`;
}

/**
 * Router state for opening a linked case: a way back to this plot, and, when the
 * plot has several cases, a queue so the Case page's Next case steps through them.
 */
export function caseReviewState(
  feature: FieldSurveyBoundaryFeature,
  caseUuid: string,
  currentUrl: string,
): { returnContext: MapReturnContext; reviewQueue?: ReviewQueueContext } {
  const returnTo = fieldMapReturnTo(currentUrl, feature.properties.id);
  const returnContext = createReturnContext(returnTo, "Field maps");
  const others = linkedCases(feature)
    .map((link) => link.uuid)
    .filter((uuid) => uuid !== caseUuid);
  if (others.length === 0) return { returnContext };
  return {
    returnContext,
    reviewQueue: { returnTo, filters: {}, remainingIds: others, reviewedIds: [], snapshotOnly: true },
  };
}

/**
 * The next plot still waiting for the office after the current one, wrapping to
 * the top. The status filter is ignored (the list defaults to Confirmed); the
 * inspector, period and search filters still apply.
 */
export function nextWaitingPlotId(
  features: FieldSurveyBoundaryFeature[],
  filters: FieldMapFilters,
  now: number,
  currentId: string,
): string | null {
  const waiting = new Set(
    filterFieldMaps(features, { ...filters, status: "waiting" }, now).map((feature) => String(feature.properties.id)),
  );
  const ids = features.map((feature) => String(feature.properties.id));
  const start = ids.indexOf(currentId) + 1;
  const ordered = [...ids.slice(start), ...ids.slice(0, start)];
  return ordered.find((id) => id !== currentId && waiting.has(id)) ?? null;
}
