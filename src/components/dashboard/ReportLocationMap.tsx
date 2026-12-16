import { useContext, useEffect, useId, useRef, useState } from "react";
import { QueryClientContext, useQueries } from "@tanstack/react-query";
import { Link } from "react-router";
import {
  Layer,
  Map,
  NavigationControl,
  Popup,
  Source,
} from "react-map-gl/maplibre";
import type { MapLayerMouseEvent } from "react-map-gl/maplibre";
import "../../lib/mapLibreWorker";
import { routes } from "../../app/routes";
import { summarizeCaseFieldMaps } from "../boundaries/fieldMapFreshness";
import { createReturnContext, withReturnContext } from "../navigation/mapNavigationContext";
import { locationGroupKey, locationGroupMembers } from "../fieldValidation/locationGroups";
import { formatValidationDate } from "../fieldValidation/fieldValidation.format";
import { QueueStatusCell } from "../reports/QueueRowCells";
import { env } from "../../config/env";
import type { BarangayValidationRow } from "../../domain/dashboard.types";
import type { FieldValidationMapFeature } from "../../domain/fieldValidation.types";
import type { DiseaseReport } from "../../domain/report.types";
import { workflowStatusLabels, type WorkflowStatus } from "../../domain/workflowStatus";
import { reportQueryOptions } from "../../hooks/reportQueries";
import { useFieldValidationMap } from "../../hooks/useFieldValidation";
import { useMapPaint } from "../../theme/mapTheme";
import { useTheme } from "../../theme/useTheme";
import { Skeleton } from "../ui/States";
import { dashboardChartCopy } from "./chartCopy";
import { reportCount } from "./countUnits";
import {
  readDashboardPreferences,
  saveDashboardMapLayer,
  type MapLayer,
} from "./dashboardPreferences";
import { barangayReportsPath } from "./barangayLink";
import { NASUGBU_BARANGAY_POINTS, NASUGBU_MAP_CENTER } from "./nasugbuBarangays";
import { registerMissingMapImage } from "./registerMissingMapImage";
import {
  REPORT_COUNT_STROKE_WIDTH,
  REPORT_COUNT_TEXT_HALO_WIDTH,
  reportCountFillExpression,
  reportCountLegend,
  reportCountStrokeColorExpression,
  reportCountTextColorExpression,
  reportCountTextHaloColorExpression,
} from "./reportCountScale";
import { mapTilerStyleUrl } from "../fieldValidation/localBasemap";

import "maplibre-gl/dist/maplibre-gl.css";
import "../../styles/map-sidebar-navigation.css";

const GPS_LIMIT = 100;
const GPS_POPUP_DETAIL_LIMIT = 5;

const dashboardReturnState = withReturnContext(
  createReturnContext(routes.dashboardTab("trends"), "Home"),
);

function gpsPopupFieldMapBadge(report: DiseaseReport): {
  label: string;
  tone: "ready" | "waiting" | "pending" | "none";
  primaryBoundaryId: number | null;
} {
  const summary = summarizeCaseFieldMaps(report);
  if (summary.plots.length > 1) {
    return {
      label: `${summary.plots.length} plots`,
      tone: "ready",
      primaryBoundaryId: summary.primaryBoundaryId,
    };
  }
  if (summary.plots.length === 1) {
    return summary.confirmedCount === 1
      ? { label: "Confirmed", tone: "ready", primaryBoundaryId: summary.primaryBoundaryId }
      : { label: "Waiting", tone: "waiting", primaryBoundaryId: summary.primaryBoundaryId };
  }
  if (summary.pendingSync) {
    return { label: "Syncing from phone", tone: "pending", primaryBoundaryId: null };
  }
  return { label: "No field map yet", tone: "none", primaryBoundaryId: null };
}

function GpsPopupReportsResolved({
  reports,
}: {
  reports: FieldValidationMapFeature[];
}) {
  const queries = useQueries({
    queries: reports.map((item) => reportQueryOptions(item.properties.uuid)),
  });

  return (
    <ul className="location-group-reports">
      {reports.map(({ properties }, index) => {
        const reportData = queries[index]?.data;
        const badge = reportData ? gpsPopupFieldMapBadge(reportData) : null;
        return (
          <li key={properties.uuid}>
            <div className="gps-report-row__links">
              <Link
                className="decision-map__popup-link"
                to={routes.reportDetail(properties.uuid)}
                state={dashboardReturnState}
                aria-label={`Open ${properties.referenceCode}`}
              >
                {properties.referenceCode}
              </Link>
              <Link
                className="decision-map__popup-link"
                to={routes.fieldMapForCase(properties.uuid, badge?.primaryBoundaryId)}
                state={dashboardReturnState}
              >
                View Field Map
              </Link>
            </div>
            <div className="gps-report-row__meta">
              <QueueStatusCell row={properties} showIcon />
              {badge ? (
                <span className={`gps-report-row__plot-badge gps-report-row__plot-badge--${badge.tone}`}>
                  {badge.label}
                </span>
              ) : null}
            </div>
            <time>{formatValidationDate(properties.observedAt)}</time>
          </li>
        );
      })}
    </ul>
  );
}

function GpsPopupReportList({
  reports,
}: {
  reports: FieldValidationMapFeature[];
}) {
  const queryClient = useContext(QueryClientContext);
  if (queryClient && reports.length > 0 && reports.length <= GPS_POPUP_DETAIL_LIMIT) {
    return <GpsPopupReportsResolved reports={reports} />;
  }

  return (
    <ul className="location-group-reports">
      {reports.map(({ properties }) => (
        <li key={properties.uuid}>
          <div className="gps-report-row__links">
            <Link
              className="decision-map__popup-link"
              to={routes.reportDetail(properties.uuid)}
              state={dashboardReturnState}
              aria-label={`Open ${properties.referenceCode}`}
            >
              {properties.referenceCode}
            </Link>
            <Link
              className="decision-map__popup-link"
              to={routes.fieldMapForCase(properties.uuid)}
              state={dashboardReturnState}
            >
              View Field Map
            </Link>
          </div>
          <QueueStatusCell row={properties} showIcon />
          <time>{formatValidationDate(properties.observedAt)}</time>
        </li>
      ))}
    </ul>
  );
}

/** Layer ids whose dots answer clicks (the map-wide handlers filter on these). */
const INTERACTIVE_LAYER_IDS = [
  "dashboard-barangay-circle",
  "dashboard-gps-point",
];

/** The dot whose summary popup or hover tooltip is active, pinned to its filter scope. */
type DotTarget =
  | {
      layer: "barangay";
      scopeKey: string;
      longitude: number;
      latitude: number;
      barangay: string;
    }
  | {
      layer: "gps";
      scopeKey: string;
      longitude: number;
      latitude: number;
      groupKey: string;
    };

function isSameDot(first: DotTarget | null, second: DotTarget | null): boolean {
  if (!first || !second || first.layer !== second.layer || first.scopeKey !== second.scopeKey) {
    return false;
  }
  if (first.layer === "barangay" && second.layer === "barangay") {
    return first.barangay === second.barangay;
  }
  if (first.layer === "gps" && second.layer === "gps") {
    return first.groupKey === second.groupKey;
  }
  return false;
}

function readString(properties: unknown, key: string): string {
  if (!properties || typeof properties !== "object") return "";
  const value = (properties as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

/** Mount the map only when scrolled into view (overhaul §6). */
function useInView(): [React.RefObject<HTMLDivElement | null>, boolean] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(
    () => typeof IntersectionObserver === "undefined",
  );
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, visible];
}

/**
 * Map · Field-report locations — Nasugbu (overhaul §3.4, decision D5).
 * Default layer: proportional circles at the barangay reference points for
 * barangays with reports in scope. Labelled toggle: indicative GPS points
 * (explicit small limit). Every dot is interactive: clicking it opens a
 * small summary popup anchored on the map with the essential counts and a
 * link through to the barangay reports register or the single report. The
 * barangay list below is a real list of links and stays the keyboard route
 * to those destinations, so the map is never the only way through. The GPS
 * layer repeats that guarantee for shared locations: its details list links
 * every returned report, so a member hidden behind a shared dot is still one
 * click away.
 */
export function ReportLocationMap({
  rows,
  scopeLabel,
  from,
  to,
  barangay,
  workflowStatus,
}: {
  rows: BarangayValidationRow[];
  scopeLabel: string;
  from: string;
  to: string;
  /** Page filters: the GPS layer plots only the matching reports. */
  barangay?: string;
  workflowStatus?: WorkflowStatus;
}) {
  const copy = dashboardChartCopy.locationMap;
  const legendId = useId();
  const legendHeadingId = useId();
  const scopeKey = `${from}|${to}|${barangay ?? ""}|${workflowStatus ?? ""}`;
  // The basemap and its marks follow the appearance choice: the dark set swaps
  // in the provider's dark streets style and the ink, halo and label roles
  // that stay legible over it.
  const theme = useTheme();
  const paint = useMapPaint();
  const mapTilerStyle = mapTilerStyleUrl(env.mapTilerKey, theme);
  // The chosen layer is dashboard control state: it survives leaving the page
  // and reloading it, and an unreadable stored value falls back to circles.
  const [layer, setLayer] = useState<MapLayer>(
    () => readDashboardPreferences().mapLayer,
  );
  const [selected, setSelected] = useState<DotTarget | null>(null);
  const [hovered, setHovered] = useState<DotTarget | null>(null);
  const [frameRef, inView] = useInView();
  const gps = useFieldValidationMap(
    { dateFrom: from, dateTo: to, limit: GPS_LIMIT, barangay, workflowStatus },
    { enabled: inView && layer === "gps" },
  );

  useEffect(() => {
    saveDashboardMapLayer(layer);
  }, [layer]);

  const counted = rows.filter((row) => row.submitted > 0 || row.open > 0);
  const submittedRows = rows.filter((row) => row.submitted > 0);
  const sortedCounted = [...counted].sort(
    (a, b) => b.submitted + b.open - (a.submitted + a.open) || a.barangay.localeCompare(b.barangay),
  );
  const TOP_BARANGAY_LIMIT = 5;
  const hasRemainder = sortedCounted.length > TOP_BARANGAY_LIMIT;
  const topBarangays = hasRemainder ? sortedCounted.slice(0, TOP_BARANGAY_LIMIT) : sortedCounted;
  const remainderBarangays = hasRemainder ? sortedCounted.slice(TOP_BARANGAY_LIMIT) : [];
  const remainderSubmitted = remainderBarangays.reduce((sum, r) => sum + r.submitted, 0);
  const remainderOpen = remainderBarangays.reduce((sum, r) => sum + r.open, 0);
  const submittedByBarangay = new globalThis.Map(submittedRows.map((row) => [row.barangay, row]));
  // Barangay circles encode positive filtered submissions only, never open validation.
  const circles = NASUGBU_BARANGAY_POINTS.flatMap((point) => {
    const row = submittedByBarangay.get(point.barangay);
    if (!row) return [];
    return [{
      type: "Feature" as const,
      properties: {
        barangay: point.barangay,
        submitted: row.submitted,
        open: row.open,
      },
      geometry: {
        type: "Point" as const,
        coordinates: [point.longitude, point.latitude],
      },
    }];
  });
  const maxSubmitted = Math.max(1, ...circles.map((circle) => circle.properties.submitted));
  // Strictly above 1: when every barangay holds a single report the interpolate
  // stops would otherwise repeat 1 and the whole circle layer is rejected as an
  // invalid expression ("strictly ascending order"), leaving a blank canvas.
  const maxRadiusStop = Math.max(2, Math.sqrt(maxSubmitted));

  // Ignore previous-query placeholder results while new filters are loading so
  // old markers, counts and shades never masquerade as the newly filtered slice.
  const gpsLoading = gps.isPending || Boolean(gps.isPlaceholderData);
  const currentGpsData = !gpsLoading && !gps.isError ? gps.data : undefined;
  const gpsRawFeatures = currentGpsData?.features ?? [];
  const gpsGroups = [...new Set(gpsRawFeatures.map(locationGroupKey))];
  const gpsGroupCountByKey = new globalThis.Map<string, number>();
  const gpsFeatures = gpsGroups.map((key) => {
    const members = locationGroupMembers(gpsRawFeatures, key);
    const feature = members[0];
    const count = feature.properties.locationGroupSize ?? members.length;
    gpsGroupCountByKey.set(key, count);
    return {
      type: "Feature" as const,
      properties: {
        groupKey: key,
        count,
      },
      geometry: {
        ...feature.geometry,
        coordinates: feature.properties.locationGroupCoordinates ?? feature.geometry.coordinates,
      },
    };
  });
  const maxGpsCount = Math.max(1, ...gpsFeatures.map((feature) => feature.properties.count));
  const legend = reportCountLegend(layer === "barangay" ? maxSubmitted : maxGpsCount);
  const activeSelected = selected?.scopeKey === scopeKey ? selected : null;
  const activeHovered = hovered?.scopeKey === scopeKey ? hovered : null;
  const selectedBarangayCircle = activeSelected?.layer === "barangay"
    ? circles.find((circle) => circle.properties.barangay === activeSelected.barangay)
    : undefined;
  const selectedReports = activeSelected?.layer === "gps"
    ? locationGroupMembers(gpsRawFeatures, activeSelected.groupKey)
    : [];
  const hoveredBarangayCircle = activeHovered?.layer === "barangay"
    ? circles.find((circle) => circle.properties.barangay === activeHovered.barangay)
    : undefined;
  const hoveredGpsCount = activeHovered?.layer === "gps"
    ? gpsGroupCountByKey.get(activeHovered.groupKey)
    : undefined;
  const hoveredGpsMembers = activeHovered?.layer === "gps"
    ? locationGroupMembers(gpsRawFeatures, activeHovered.groupKey)
    : [];
  const hoveredGpsBarangays = new Set(
    hoveredGpsMembers.map((member) => member.properties.barangay).filter(Boolean),
  );
  const hoveredGpsLabel = hoveredGpsBarangays.size === 1
    ? [...hoveredGpsBarangays][0]
    : null;
  const showHoverTooltip = Boolean(
    activeHovered &&
    !isSameDot(activeHovered, activeSelected) &&
    ((activeHovered.layer === "barangay" && hoveredBarangayCircle) ||
      (activeHovered.layer === "gps" && hoveredGpsCount !== undefined && hoveredGpsCount > 0)),
  );
  const gpsScopeLabel = workflowStatus
    ? workflowStatusLabels[workflowStatus]
    : copy.gpsDefaultScope;
  const showLegend = inView && Boolean(mapTilerStyle) && (
    layer === "barangay" ? circles.length > 0 : gpsFeatures.length > 0
  );

  const readDotTarget = (event: MapLayerMouseEvent): DotTarget | null => {
    const feature = event.features?.find(
      (candidate) => candidate.layer?.id === "dashboard-gps-point",
    ) ?? event.features?.[0];
    if (!feature) return null;
    const properties: unknown = feature.properties;
    if (feature.layer?.id === "dashboard-gps-point") {
      const groupKey = readString(properties, "groupKey");
      if (!groupKey) return null;
      const plotted = gpsFeatures.find((candidate) => candidate.properties.groupKey === groupKey);
      const coordinates = plotted?.geometry.coordinates;
      return {
        layer: "gps",
        scopeKey,
        longitude: Array.isArray(coordinates) ? Number(coordinates[0]) : event.lngLat.lng,
        latitude: Array.isArray(coordinates) ? Number(coordinates[1]) : event.lngLat.lat,
        groupKey,
      };
    }
    if (feature.layer?.id === "dashboard-barangay-circle") {
      const targetBarangay = readString(properties, "barangay");
      if (!targetBarangay) return null;
      const circle = circles.find((candidate) => candidate.properties.barangay === targetBarangay);
      const coordinates = circle?.geometry.coordinates;
      return {
        layer: "barangay",
        scopeKey,
        longitude: Array.isArray(coordinates) ? Number(coordinates[0]) : event.lngLat.lng,
        latitude: Array.isArray(coordinates) ? Number(coordinates[1]) : event.lngLat.lat,
        barangay: targetBarangay,
      };
    }
    return null;
  };

  const handleDotHover = (event: MapLayerMouseEvent) => {
    const target = readDotTarget(event);
    const canvas = event.target?.getCanvas?.();
    if (canvas) {
      canvas.style.cursor = target ? "pointer" : "";
    }
    setHovered((current) => {
      if (!target) return current === null ? current : null;
      return isSameDot(current, target) ? current : target;
    });
  };

  const handleDotLeave = (event: MapLayerMouseEvent) => {
    const canvas = event.target?.getCanvas?.();
    if (canvas) {
      canvas.style.cursor = "";
    }
    setHovered(null);
  };

  /**
   * One map-wide click handler: react-map-gl only fills `features` from the
   * layers named in `interactiveLayerIds`, and the feature carries its own
   * layer id, so a dot opens the summary for the series it belongs to.
   */
  const handleDotClick = (event: MapLayerMouseEvent) => {
    const feature = event.features?.find(
      (candidate) => candidate.layer?.id === "dashboard-gps-point",
    ) ?? event.features?.[0];
    if (!feature) return;
    setHovered(null);
    const properties: unknown = feature.properties;
    if (feature.layer?.id === "dashboard-gps-point") {
      setSelected({
        layer: "gps",
        scopeKey,
        longitude: event.lngLat.lng,
        latitude: event.lngLat.lat,
        groupKey: readString(properties, "groupKey"),
      });
      return;
    }
    setSelected({
      layer: "barangay",
      scopeKey,
      longitude: event.lngLat.lng,
      latitude: event.lngLat.lat,
      barangay: readString(properties, "barangay"),
    });
  };

  return (
    <div className="col-12">
      <section aria-labelledby="chart-location-map" className="decision-chart-card">
        <h3 id="chart-location-map" className="decision-chart-card__title">
          {copy.title}
        </h3>
        <p className="decision-chart-card__period">{scopeLabel}</p>
        <div className="decision-chart__toggle" role="group" aria-label="Map layer">
          <button
            type="button"
            aria-pressed={layer === "barangay"}
            className={layer === "barangay" ? "decision-chart__toggle-option decision-chart__toggle-option--active" : "decision-chart__toggle-option"}
            onClick={() => {
              setLayer("barangay");
              setSelected(null);
              setHovered(null);
            }}
          >
            {copy.barangayLayer}
          </button>
          <button
            type="button"
            aria-pressed={layer === "gps"}
            className={layer === "gps" ? "decision-chart__toggle-option decision-chart__toggle-option--active" : "decision-chart__toggle-option"}
            onClick={() => {
              setLayer("gps");
              setSelected(null);
              setHovered(null);
            }}
          >
            {copy.gpsLayer}
          </button>
        </div>
        {showLegend ? (
          <div
            id={legendId}
            className="decision-map__legend"
            role="group"
            aria-labelledby={legendHeadingId}
          >
            <p id={legendHeadingId} className="decision-map__legend-heading">
              <span>
                {layer === "barangay"
                  ? copy.barangayLegendTitle
                  : `${copy.gpsLegendTitle} · ${gpsScopeLabel}`}
              </span>
              {layer === "gps" && currentGpsData?.metadata.truncated ? (
                <span className="decision-map__legend-sample">
                  {copy.gpsSampleNotice}
                </span>
              ) : null}
            </p>
            <div
              className="decision-map__legend-scale"
              data-scale-min={legend.min}
              data-scale-max={legend.high}
            >
              <span className="decision-map__legend-label">{legend.lowLabel}</span>
              <span className="decision-map__legend-gradient" aria-hidden="true" />
              <span className="decision-map__legend-label">{legend.highLabel}</span>
            </div>
          </div>
        ) : null}
        <div
          ref={frameRef}
          className="decision-map"
          aria-label={`Map of field-report locations: ${layer === "barangay" ? copy.barangayLayer : copy.gpsLayer}`}
          aria-describedby={showLegend ? legendId : undefined}
        >
          {!inView ? (
            <Skeleton label="Map loads when scrolled into view" />
          ) : !mapTilerStyle ? (
            <div className="decision-map__unavailable" role="status">
              <strong>Map tiles are not configured.</strong>
            </div>
          ) : circles.length === 0 && layer === "barangay" ? (
            <div className="decision-map__unavailable" role="status">
              <strong>
                {submittedRows.length > 0
                  ? "These barangays have no map point yet. Use the list below."
                  : counted.length > 0
                    ? "No submitted reports in this period. Use the list below."
                    : "No located reports in this period."}
              </strong>
            </div>
          ) : (
            <Map
              initialViewState={NASUGBU_MAP_CENTER}
              mapStyle={mapTilerStyle}
              attributionControl={{ compact: true }}
              interactiveLayerIds={INTERACTIVE_LAYER_IDS}
              onClick={handleDotClick}
              onLoad={(event) => {
                event.target.on("styleimagemissing", (missingImage) => {
                  registerMissingMapImage(event.target, missingImage.id);
                });
              }}
              onMouseEnter={handleDotHover}
              onMouseMove={handleDotHover}
              onMouseLeave={handleDotLeave}
            >
              <NavigationControl position="top-right" showCompass={false} />
              {/* Each layer swap remounts its own <Source>: a mounted
                  react-map-gl Source pins its id and throws "source id
                  changed" when the id prop changes, which blanked the map
                  canvas on the GPS toggle. */}
              {layer === "barangay" ? (
                <Source
                  key="dashboard-barangay-circles"
                  id="dashboard-barangay-circles"
                  type="geojson"
                  data={{ type: "FeatureCollection", features: circles }}
                >
                  <Layer
                    id="dashboard-barangay-circle"
                    type="circle"
                    filter={[">", ["get", "submitted"], 0]}
                    paint={{
                      "circle-color": reportCountFillExpression("submitted", paint, maxSubmitted),
                      "circle-opacity": 1,
                      "circle-radius": [
                        "interpolate",
                        ["linear"],
                        ["sqrt", ["get", "submitted"]],
                        1,
                        10,
                        maxRadiusStop,
                        30,
                      ],
                      "circle-stroke-color": reportCountStrokeColorExpression("submitted", paint),
                      "circle-stroke-width": REPORT_COUNT_STROKE_WIDTH,
                    }}
                  />
                  <Layer
                    id="dashboard-barangay-label"
                    type="symbol"
                    filter={[">", ["get", "submitted"], 0]}
                    layout={{
                      "text-field": [
                        "concat",
                        ["get", "barangay"],
                        " (",
                        ["to-string", ["get", "submitted"]],
                        [
                          "case",
                          ["==", ["get", "submitted"], 1],
                          " report)",
                          " reports)",
                        ],
                      ],
                      "text-size": 12,
                      "text-offset": [0, 1.2],
                      "text-allow-overlap": false,
                    }}
                    paint={{
                      "text-color": paint.label,
                      "text-halo-color": paint.halo,
                      "text-halo-width": 1.5,
                      "text-halo-blur": 0,
                    }}
                  />
                </Source>
              ) : (
                <Source
                  key="dashboard-gps-points"
                  id="dashboard-gps-points"
                  type="geojson"
                  data={{ type: "FeatureCollection", features: gpsFeatures }}
                >
                  <Layer
                    id="dashboard-gps-point"
                    type="circle"
                    filter={[">", ["get", "count"], 0]}
                    paint={{
                      "circle-color": reportCountFillExpression("count", paint, maxGpsCount),
                      "circle-opacity": 1,
                      "circle-radius": ["case", [">", ["get", "count"], 1], 14, 6],
                      "circle-stroke-color": reportCountStrokeColorExpression("count", paint),
                      "circle-stroke-width": REPORT_COUNT_STROKE_WIDTH,
                    }}
                  />
                  <Layer
                    id="dashboard-gps-count"
                    type="symbol"
                    filter={[">", ["get", "count"], 1]}
                    layout={{
                      "text-field": ["get", "count"],
                      "text-size": 12,
                      "text-allow-overlap": true,
                    }}
                    paint={{
                      "text-color": reportCountTextColorExpression("count", paint, maxGpsCount),
                      "text-halo-color": reportCountTextHaloColorExpression("count", paint, maxGpsCount),
                      "text-halo-width": REPORT_COUNT_TEXT_HALO_WIDTH,
                      "text-halo-blur": 0,
                    }}
                  />
                </Source>
              )}
              {showHoverTooltip && activeHovered ? (
                <Popup
                  longitude={activeHovered.longitude}
                  latitude={activeHovered.latitude}
                  anchor="bottom"
                  offset={14}
                  closeButton={false}
                  closeOnClick={false}
                  className="decision-map__tooltip"
                >
                  <div className="decision-map__tooltip-body" role="tooltip">
                    {activeHovered.layer === "barangay" && hoveredBarangayCircle ? (
                      <>
                        <strong className="decision-map__tooltip-title">
                          {hoveredBarangayCircle.properties.barangay}
                        </strong>
                        <span className="decision-map__tooltip-count">
                          {reportCount(hoveredBarangayCircle.properties.submitted)}
                        </span>
                      </>
                    ) : hoveredGpsCount !== undefined ? (
                      <>
                        {hoveredGpsLabel ? (
                          <strong className="decision-map__tooltip-title">
                            {hoveredGpsLabel}
                          </strong>
                        ) : null}
                        <span className="decision-map__tooltip-count">
                          {reportCount(hoveredGpsCount)}
                        </span>
                      </>
                    ) : null}
                  </div>
                </Popup>
              ) : null}
              {activeSelected && (
                (activeSelected.layer === "barangay" && selectedBarangayCircle) ||
                (activeSelected.layer === "gps" && selectedReports.length > 0)
              ) ? (
                <Popup
                  longitude={activeSelected.longitude}
                  latitude={activeSelected.latitude}
                  anchor="top"
                  closeOnClick={false}
                  onClose={() => setSelected(null)}
                  className="decision-map__popup"
                >
                  <div
                    className="decision-map__popup-body"
                    role="group"
                    aria-label={
                      activeSelected.layer === "barangay"
                        ? `${selectedBarangayCircle!.properties.barangay} report summary`
                        : "Reports at this location"
                    }
                  >
                    {activeSelected.layer === "barangay" && selectedBarangayCircle ? (
                      <>
                        <strong className="decision-map__popup-title">
                          {selectedBarangayCircle.properties.barangay}
                        </strong>
                        <p className="decision-map__popup-counts">
                          {reportCount(selectedBarangayCircle.properties.submitted, "submitted")} ·{" "}
                          {reportCount(selectedBarangayCircle.properties.open, "in open validation")}
                        </p>
                        <Link
                          className="decision-map__popup-link"
                          to={barangayReportsPath(selectedBarangayCircle.properties.barangay, from, to)}
                          aria-label={`Open ${selectedBarangayCircle.properties.barangay} reports register`}
                        >
                          Open barangay reports →
                        </Link>
                      </>
                    ) : (
                      <>
                        <strong className="decision-map__popup-title">
                          {reportCount(selectedReports.length)} at this point
                        </strong>
                        {currentGpsData?.metadata.truncated ? <p>Within the returned map slice.</p> : null}
                        <GpsPopupReportList reports={selectedReports} />
                      </>
                    )}
                  </div>
                </Popup>
              ) : null}
            </Map>
          )}
        </div>
        {layer === "gps" && inView && gpsLoading ? (
          <p className="decision-chart-card__hint" role="status">
            Loading GPS points…
          </p>
        ) : null}
        {layer === "gps" && inView && gps.isError ? (
          <p className="decision-chart-card__hint" role="status">
            GPS points could not be loaded.
          </p>
        ) : null}
        {layer === "gps" && inView && currentGpsData ? (
          <p className="decision-chart-card__hint">
            {reportCount(currentGpsData.metadata.returnedCount)} shown at {gpsGroups.length} location{gpsGroups.length === 1 ? "" : "s"} (limit {GPS_LIMIT})
            {currentGpsData.metadata.truncated ? "; a sample only" : ""}.
          </p>
        ) : null}
        {layer === "gps" && inView && currentGpsData && currentGpsData.features.length > 0 ? (
          <details className="decision-chart__barangay-remainder">
            <summary>Reports shown on the GPS map</summary>
            <ul className="location-group-reports">
              {currentGpsData.features.map((feature) => {
                const { properties } = feature;
                const locationCount = gpsGroupCountByKey.get(locationGroupKey(feature)) ?? 1;
                return (
                  <li key={properties.uuid}>
                    <div className="gps-report-row__links">
                      <Link to={routes.reportDetail(properties.uuid)} state={dashboardReturnState}>{properties.referenceCode}</Link>
                      <Link
                        className="decision-map__popup-link"
                        to={routes.fieldMapForCase(properties.uuid)}
                        state={dashboardReturnState}
                      >
                        View Field Map
                      </Link>
                      <span className="gps-report-row__location-count">
                        {reportCount(locationCount, "at this location")}
                      </span>
                    </div>
                    <QueueStatusCell row={properties} showIcon />
                    <time>{formatValidationDate(properties.observedAt)}</time>
                  </li>
                );
              })}
            </ul>
          </details>
        ) : null}
        <div className="decision-chart__barangay-summary">
          <ul className="decision-chart__barangay-list" aria-label="Active barangays in scope">
            {topBarangays.map((row) => (
              <li key={row.barangay}>
                <Link
                  className="decision-chart__barangay-chip"
                  to={barangayReportsPath(row.barangay, from, to)}
                >
                  <strong className="decision-chart__barangay-name">{row.barangay}</strong>{" "}
                  <span className="decision-chart__barangay-count">
                    {reportCount(row.submitted, "submitted")} ·{" "}
                    {reportCount(row.open, "in open validation")}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {remainderBarangays.length > 0 ? (
            <details className="decision-chart__barangay-remainder">
              <summary className="decision-chart__barangay-remainder-summary">
                <span>
                  +{remainderBarangays.length} more barangays ({reportCount(remainderSubmitted, "submitted")} · {reportCount(remainderOpen, "in open validation")})
                </span>
              </summary>
              <ul className="decision-chart__barangay-list decision-chart__barangay-list--remainder">
                {remainderBarangays.map((row) => (
                  <li key={row.barangay}>
                    <Link
                      className="decision-chart__barangay-chip"
                      to={barangayReportsPath(row.barangay, from, to)}
                    >
                      <strong className="decision-chart__barangay-name">{row.barangay}</strong>{" "}
                      <span className="decision-chart__barangay-count">
                        {reportCount(row.submitted, "submitted")} ·{" "}
                        {reportCount(row.open, "in open validation")}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      </section>
    </div>
  );
}
