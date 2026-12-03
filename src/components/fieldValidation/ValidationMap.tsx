import { useEffect, useRef, useState } from "react";
import {
  Layer,
  Map,
  NavigationControl,
  Source,
  type MapLayerMouseEvent,
  type MapRef,
} from "react-map-gl/maplibre";
import type { ExpressionSpecification, FilterSpecification, GeoJSONSource } from "maplibre-gl";
import "../../lib/mapLibreWorker";
import { LOCATION_MAP_MAX_ZOOM, locationGroupKey, locationGroupMembers, radialLocationOffsets } from "./locationGroups";
import type { FieldValidationMapData, FieldValidationMapFeature } from "../../domain/fieldValidation.types";
import { reviewStatusLabels } from "../../domain/report.metadata";
import type { ReviewStatus } from "../../domain/report.types";
import { env } from "../../config/env";
import { reportCount } from "../dashboard/countUnits";
import { useMapPaint, type MapPaint } from "../../theme/mapTheme";
import { useTheme } from "../../theme/useTheme";
import { resolveBasemapStyle } from "./localBasemap";

import "maplibre-gl/dist/maplibre-gl.css";

/**
 * CaneGuard's operating area replaces the superseded world-level fallback so
 * the interface never implies coverage outside the study area.
 */
const OPERATING_AREA_VIEW = {
  longitude: 120.65,
  latitude: 14.09,
  zoom: 9,
} as const;

type MapProviderState = "loading" | "ready" | "error";

/**
 * Quiet field pins: every case is ink, and amber is reserved for a real Note —
 * a case a person should look at before relying on it — which on the map is an
 * "Unable to determine" review or a reporter mismatch. MapLibre paint
 * expressions cannot read CSS custom properties, so the ink and note fills
 * come from `useMapPaint` (`src/theme/mapTheme.ts`), which reads the token
 * roles at render and follows the appearance change. The glyphs carry the
 * state, so meaning never depends on colour.
 */
function statusColorExpression(paint: MapPaint): ExpressionSpecification {
  return [
    "case",
    [
      "any",
      ["==", ["get", "review_status"], "unable_to_verify"],
      ["==", ["get", "mismatchReported"], true],
    ],
    paint.note,
    paint.ink,
  ] as ExpressionSpecification;
}

/**
 * Every operational state carries its own glyph so meaning never depends on
 * colour alone and distinct states are not shown as identical markers.
 */
const statusSymbolExpression = [
  "match",
  ["get", "review_status"],
  "submitted_unverified",
  "○",
  "for_field_validation",
  "!",
  "verified_by_staff",
  "✓",
  "unable_to_verify",
  "?",
  "resolved",
  "•",
  "!",
] as ExpressionSpecification;

const pointFilter: FilterSpecification = ["!", ["has", "point_count"]];

export interface ValidationMapSelection {
  kind: "case" | "cluster";
  caseUuid?: string | null;
  clusterKeys?: string[];
  coordinates: [number, number];
}

function MapLegend() {
  const entries: Array<{ status: ReviewStatus; marker: string }> = [
    { status: "submitted_unverified", marker: "○" },
    { status: "for_field_validation", marker: "!" },
    { status: "verified_by_staff", marker: "✓" },
    { status: "unable_to_verify", marker: "?" },
    { status: "resolved", marker: "•" },
  ];

  return (
    <div className="validation-map__legend" aria-label="Case status legend">
      <p className="map-legend__title">Case Status</p>
      <ul>
        {entries.map(({ status, marker }) => (
          <li key={status}>
            <span className={`map-marker map-marker--${status}`} aria-hidden="true">{marker}</span>
            <span>{reviewStatusLabels[status]}</span>
          </li>
        ))}
        <li className="validation-map__legend-note">
          <span className="map-marker map-marker--note" aria-hidden="true" />
          <span>Note: reporter mismatch</span>
        </li>
      </ul>
    </div>
  );
}

function MapProviderStatus({
  state,
  hasLocatedReports,
  hasMatchingReports,
  onRetry,
}: {
  state: MapProviderState;
  hasLocatedReports: boolean;
  hasMatchingReports: boolean;
  onRetry: () => void;
}) {
  if (state === "ready" && hasLocatedReports) return null;

  if (state === "error") {
    return (
      <div className="validation-map__provider-status validation-map__provider-status--error" role="alert">
        <strong>Map unavailable.</strong>
        <p>Case information and Reports Without Location remain available.</p>
        <button type="button" className="button button--secondary button--small" onClick={onRetry}>Retry map</button>
      </div>
    );
  }

  if (state === "loading") {
    return (
      <div className="validation-map__provider-status" role="status">
        <strong>Loading map...</strong>
        <p>Case information remains available while the basemap loads.</p>
      </div>
    );
  }

  return (
    <div className="validation-map__provider-status" role="status">
      <strong>{hasMatchingReports ? "No located cases" : "No matching cases"}</strong>
      <p>
        {hasMatchingReports
          ? "Matching cases exist, but none has a usable coordinate pair. They remain accessible through Reports Without Location."
          : "Try changing or clearing the applied filters."}
      </p>
    </div>
  );
}

export function ValidationMap({
  data,
  frameKey = "default",
  isPlaceholderData = false,
  selection = null,
  onSelect,
  onClearSelection,
}: {
  data: FieldValidationMapData;
  frameKey?: string;
  isPlaceholderData?: boolean;
  selection?: ValidationMapSelection | null;
  onSelect?: (selection: ValidationMapSelection) => void;
  onClearSelection?: () => void;
}) {
  const [expanded, setExpanded] = useState<{ keys: string; features: FieldValidationMapFeature[] } | null>(null);
  const [clickError, setClickError] = useState(false);
  const clickSequence = useRef(0);
  const [providerState, setProviderState] = useState<MapProviderState>("loading");
  // Remounting the map is the only way to ask the basemap provider again.
  const [mapAttempt, setMapAttempt] = useState(0);
  const mapRef = useRef<MapRef | null>(null);
  const fittedFrameKey = useRef<string | null>(null);
  const lastFocusedCaseUuid = useRef<string | null>(null);
  // Resolved per render so tests, runtime configuration and the appearance
  // choice can all change the basemap without reloading the module.
  const theme = useTheme();
  const paint = useMapPaint();
  const basemapStyle = resolveBasemapStyle(env.mapTilerKey, import.meta.env.DEV, theme);
  const pinColor = statusColorExpression(paint);

  const expandedFeatures = selection?.kind === "cluster" && expanded
    && expanded.keys === (selection.clusterKeys ?? []).join("|")
    ? expanded.features
    : [];

  const sourceData = {
    ...data,
    features: data.features.map((feature) => ({
      ...feature,
      geometry: {
        ...feature.geometry,
        coordinates: feature.properties.locationGroupCoordinates ?? feature.geometry.coordinates,
      },
      properties: {
        uuid: feature.properties.uuid,
        review_status: feature.properties.reviewStatus,
        mismatchReported: feature.properties.mismatchReported === true,
      },
    })),
  };

  useEffect(() => {
    const map = mapRef.current;
    if (
      providerState !== "ready" ||
      !map ||
      isPlaceholderData ||
      fittedFrameKey.current === frameKey
    ) {
      return;
    }

    if (selection?.kind === "case" && selection.coordinates) {
      fittedFrameKey.current = frameKey;
      return;
    }

    if (data.features.length === 0) {
      map.easeTo({ center: [OPERATING_AREA_VIEW.longitude, OPERATING_AREA_VIEW.latitude], zoom: OPERATING_AREA_VIEW.zoom });
    } else if (data.features.length === 1) {
      const [longitude, latitude] = data.features[0].geometry.coordinates;
      map.easeTo({ center: [longitude, latitude], zoom: 13 });
    } else {
      const bounds = data.features.reduce(
        (currentBounds, feature) => {
          const [longitude, latitude] = feature.geometry.coordinates;
          return [
            [Math.min(currentBounds[0][0], longitude), Math.min(currentBounds[0][1], latitude)],
            [Math.max(currentBounds[1][0], longitude), Math.max(currentBounds[1][1], latitude)],
          ] as [[number, number], [number, number]];
        },
        [
          [...data.features[0].geometry.coordinates],
          [...data.features[0].geometry.coordinates],
        ] as [[number, number], [number, number]],
      );
      map.fitBounds(bounds, { padding: 60, maxZoom: 14 });
    }

    fittedFrameKey.current = frameKey;
  }, [data.features, frameKey, isPlaceholderData, providerState, selection]);

  useEffect(() => {
    const map = mapRef.current;
    if (providerState !== "ready" || !map) return;
    if (selection?.kind !== "case" || !selection.coordinates) {
      lastFocusedCaseUuid.current = null;
      return;
    }
    const caseUuid = selection.caseUuid ?? null;
    if (!caseUuid || lastFocusedCaseUuid.current === caseUuid) return;
    lastFocusedCaseUuid.current = caseUuid;
    const currentZoom = typeof map.getZoom === "function" ? map.getZoom() : 0;
    map.easeTo({
      center: selection.coordinates,
      zoom: Math.max(currentZoom, 14),
    });
  }, [providerState, selection]);

  const handleMapLoad = (event: { target: unknown }) => {
    mapRef.current = event.target as MapRef;
    setProviderState("ready");
  };

  const handleClick = async (event: MapLayerMouseEvent) => {
    const feature = event.features?.[0];
    if (!feature) {
      onClearSelection?.();
      return;
    }
    const sequence = ++clickSequence.current;
    setClickError(false);

    if (feature.properties?.point_count) {
      const map = event.target as unknown as MapRef;
      const source = map.getSource("validation-reports") as GeoJSONSource | undefined;
      if (!source) return;
      try {
        const clusterId = Number(feature.properties.cluster_id);
        const zoom = await source.getClusterExpansionZoom(clusterId);
        if (sequence !== clickSequence.current) return;
        if (zoom > map.getZoom() && zoom < LOCATION_MAP_MAX_ZOOM) {
          onClearSelection?.();
          map.easeTo({ center: event.lngLat, zoom });
          return;
        }
        const leaves = await source.getClusterLeaves(clusterId, data.features.length, 0);
        if (sequence !== clickSequence.current) return;
        const uuids = new Set(leaves.map((leaf) => leaf.properties?.uuid));
        const keys = [...new Set(data.features.filter((item) => uuids.has(item.properties.uuid)).map(locationGroupKey))].sort();
        const members = keys.flatMap((key) => locationGroupMembers(data.features, key));
        if (!members.length) return;
        // Fan the members into stable pixel offsets so the selected cluster
        // stays visually identifiable while its queue is reviewed.
        const center = map.project(event.lngLat);
        const offsets = radialLocationOffsets(members.length);
        setExpanded({
          keys: keys.join("|"),
          features: members.map((item, index) => {
            const point = map.unproject([center.x + offsets[index][0], center.y + offsets[index][1]]);
            return { ...item, geometry: { type: "Point" as const, coordinates: [point.lng, point.lat] as [number, number] } };
          }),
        });
        onSelect?.({ kind: "cluster", clusterKeys: keys, coordinates: [event.lngLat.lng, event.lngLat.lat] });
      } catch {
        if (sequence === clickSequence.current) setClickError(true);
      }
      return;
    }

    const matchingFeature = data.features.find(
      (item) => item.properties.uuid === feature.properties?.uuid,
    );
    if (matchingFeature) {
      onSelect?.({
        kind: "case",
        caseUuid: matchingFeature.properties.uuid,
        coordinates: matchingFeature.properties.locationGroupCoordinates ?? matchingFeature.geometry.coordinates,
      });
    }
  };

  return (
    <div className="validation-map-card">
      <div className="validation-map-card__heading">
        <div>
          <h2 id="validation-map-heading">Cases</h2>
        </div>
        <span>{reportCount(data.metadata.returnedCount)} shown</span>
      </div>
      <div className="validation-map" aria-label="Map of submitted report locations">
        {basemapStyle ? (
          <>
            <Map
              key={mapAttempt}
              ref={mapRef}
              initialViewState={OPERATING_AREA_VIEW}
              mapStyle={basemapStyle}
              maxZoom={LOCATION_MAP_MAX_ZOOM}
              interactiveLayerIds={["validation-clusters", "validation-points", "validation-expanded-points"]}
              onClick={handleClick}
              onLoad={handleMapLoad}
              onError={() => setProviderState("error")}
              reuseMaps
            >
              <NavigationControl position="top-right" showCompass={false} />
              <Source
                id="validation-reports"
                type="geojson"
                data={sourceData}
                cluster
                maxzoom={24}
                clusterMaxZoom={LOCATION_MAP_MAX_ZOOM}
                clusterRadius={48}
              >
                <Layer
                  id="validation-clusters"
                  type="circle"
                  filter={["has", "point_count"]}
                  paint={{
                    "circle-color": paint.ink,
                    "circle-opacity": 0.92,
                    "circle-radius": ["step", ["get", "point_count"], 18, 10, 24, 50, 31],
                    "circle-stroke-color": paint.halo,
                    "circle-stroke-width": 2,
                  }}
                />
                <Layer
                  id="validation-cluster-count"
                  type="symbol"
                  filter={["has", "point_count"]}
                  layout={{
                    "text-field": ["get", "point_count_abbreviated"],
                    "text-size": 12,
                    "text-allow-overlap": true,
                  }}
                  paint={{ "text-color": paint.onPin }}
                />
                <Layer
                  id="validation-points"
                  type="circle"
                  filter={pointFilter}
                  paint={{
                    "circle-color": pinColor,
                    "circle-opacity": 0.95,
                    "circle-radius": 9,
                    "circle-stroke-color": paint.halo,
                    "circle-stroke-opacity": 1,
                    "circle-stroke-width": 2,
                  }}
                />
                <Layer
                  id="validation-point-symbol"
                  type="symbol"
                  filter={pointFilter}
                  layout={{
                    "text-field": statusSymbolExpression,
                    "text-size": 12,
                    "text-allow-overlap": true,
                  }}
                  paint={{ "text-color": paint.onPin }}
                />
              </Source>
              <Source id="validation-expanded" type="geojson" data={{
                type: "FeatureCollection",
                features: expandedFeatures.map((item) => ({
                  ...item,
                  properties: {
                    uuid: item.properties.uuid,
                    review_status: item.properties.reviewStatus,
                    mismatchReported: item.properties.mismatchReported === true,
                  },
                })),
              }}>
                <Layer id="validation-expanded-points" type="circle" paint={{
                  "circle-color": pinColor,
                  "circle-radius": 7,
                  "circle-stroke-color": paint.halo,
                  "circle-stroke-width": 2,
                }} />
              </Source>
              {selection?.kind === "case" ? (
                <Source id="validation-selected" type="geojson" data={{
                  type: "FeatureCollection",
                  features: [{
                    type: "Feature" as const,
                    geometry: { type: "Point" as const, coordinates: selection.coordinates },
                    properties: {},
                  }],
                }}>
                  <Layer id="validation-selected-ring" type="circle" paint={{
                    "circle-color": paint.ink,
                    "circle-opacity": 0.25,
                    "circle-radius": 16,
                    "circle-stroke-color": paint.ink,
                    "circle-stroke-width": 3,
                  }} />
                </Source>
              ) : null}
            </Map>
            <MapProviderStatus
              state={providerState}
              hasLocatedReports={data.features.length > 0}
              hasMatchingReports={data.metadata.totalCount > 0}
              onRetry={() => { setProviderState("loading"); setMapAttempt((attempt) => attempt + 1); }}
            />
          </>
        ) : (
          <div className="validation-map__unavailable" role="alert">
            <strong>Map unavailable.</strong>
            <p>Case information and Reports Without Location remain available.</p>
          </div>
        )}
      </div>
      {clickError ? <p role="status">This area could not be expanded. Open cases from Reports Without Location or View all cases.</p> : null}
      <MapLegend />
    </div>
  );
}
