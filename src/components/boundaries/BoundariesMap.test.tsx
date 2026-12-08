import { createElement, useEffect, type ReactNode } from "react";
import { act, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FieldSurveyBoundariesData, FieldSurveyPolygon, FieldSurveyPosition } from "../../domain/fieldSurvey.types";
import { BoundariesMap } from "./BoundariesMap";

type CapturedMapProps = {
  children?: ReactNode;
  initialViewState?: { longitude: number; latitude: number; zoom: number };
  mapStyle?: string | { version: number };
  interactiveLayerIds?: string[];
  onClick?: (event: never) => void;
  onError?: () => void;
  onLoad?: (event: never) => void;
  onSourceData?: (event: { sourceId?: string; tile?: unknown }) => void;
  onZoomEnd?: (event: { viewState: { zoom: number } }) => void;
};

const envState = vi.hoisted(() => ({ mapTilerKey: "test-map-key" }));
const styleState = vi.hoisted(() => ({ value: "test-style" as string | undefined }));
const mapTestState = vi.hoisted(() => ({
  mountCount: 0,
  controls: {
    easeTo: vi.fn(),
    fitBounds: vi.fn(),
  },
  latestProps: undefined as CapturedMapProps | undefined,
  sources: {} as Record<string, { data?: { features: unknown[] } }>,
  layers: {} as Record<string, { type?: string; paint?: Record<string, unknown> }>,
}));

vi.mock("../../config/env", () => ({ env: envState }));
vi.mock("../fieldValidation/localBasemap", () => ({ resolveBasemapStyle: () => styleState.value }));
vi.mock("react-map-gl/maplibre", () => {
  const Boundary = (props: CapturedMapProps) => {
    mapTestState.latestProps = props;
    useEffect(() => {
      mapTestState.mountCount += 1;
    }, []);
    return createElement("div", { "data-testid": "map-boundary" }, props.children);
  };
  const Child = ({ children }: { children?: ReactNode }) => createElement("div", null, children);

  return {
    Layer: (props: { id: string; type?: string; paint?: Record<string, unknown> }) => {
      mapTestState.layers[props.id] = props;
      return null;
    },
    Map: Boundary,
    Marker: Child,
    NavigationControl: () => null,
    Popup: Child,
    Source: (props: { id: string; children?: ReactNode; data?: { features: unknown[] } }) => {
      mapTestState.sources[props.id] = props;
      return createElement("div", null, props.children);
    },
  };
});

function boundaryData(): FieldSurveyBoundariesData {
  return {
    type: "FeatureCollection",
    features: [{
      type: "Feature",
      id: "123",
      geometry: {
        type: "Polygon",
        coordinates: [[[122.95, 10.7], [122.951, 10.7], [122.951, 10.701], [122.95, 10.7]]],
      },
      properties: {
        id: 123,
        capturedAt: "2026-10-04T02:30:12.123456Z",
        areaSqm: 6075.123,
        areaSource: "device_reported",
        affectedAreas: [],
        affectedAreaSqm: null,
        cases: [],
        inspector: { uuid: "inspector-1", name: "Maria Santos" },
      },
    }],
    metadata: { totalCount: 1, returnedCount: 1, limit: 100, truncated: false, page: 1, pageCount: 1 },
  };
}

function loadMap() {
  act(() => {
    mapTestState.latestProps?.onLoad?.({ target: mapTestState.controls } as never);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  envState.mapTilerKey = "test-map-key";
  styleState.value = "test-style";
  mapTestState.latestProps = undefined;
  mapTestState.mountCount = 0;
  mapTestState.sources = {};
  mapTestState.layers = {};
});

describe("BoundariesMap", () => {
  it("counts the boundaries it draws, including one opened outside the newest page", () => {
    const data = boundaryData();
    data.features.push({
      ...data.features[0],
      id: "7",
      properties: { ...data.features[0].properties, id: 7 },
    });
    data.metadata = { ...data.metadata, returnedCount: 1 };
    render(<BoundariesMap data={data} />);

    expect(screen.getByText("1 fields · 2 surveys")).toBeInTheDocument();
  });

  it("draws stored polygon geometry with the specified fill and outline layers", () => {
    const data = boundaryData();
    render(<BoundariesMap data={data} />);

    expect(mapTestState.sources["field-boundaries"].data?.features[0]).toMatchObject({
      geometry: data.features[0].geometry,
      properties: { boundary_id: "123", status: "unlinked" },
    });
    // Flat solids by status: confirmed green, waiting gold, not on a case grey with a dashed outline.
    expect(mapTestState.layers["field-boundaries-fill"]).toMatchObject({
      type: "fill",
      paint: {
        "fill-color": ["match", ["get", "status"], "confirmed", "#2d6b40", "waiting", "#ae8a1b", "#4a5650"],
        "fill-opacity": ["case", ["boolean", ["get", "dimmed"], false], 0.04, 0.16],
      },
    });
    expect(mapTestState.layers["field-boundaries-outline"]).toMatchObject({
      type: "line",
      paint: { "line-color": ["match", ["get", "status"], "waiting", "#45370b", "#1e452a"], "line-width": 1.5 },
    });
    expect(mapTestState.layers["field-boundaries-outline-unlinked"]).toMatchObject({
      type: "line",
      paint: { "line-color": "#4a5650", "line-width": 1.5, "line-dasharray": [2, 2] },
    });
    expect(mapTestState.latestProps?.interactiveLayerIds).toEqual([
      "field-boundaries-fill",
      "field-boundaries-outline",
      "field-boundaries-outline-unlinked",
      "field-boundaries-damage-fill",
      "field-boundaries-clusters",
      "field-boundaries-dots",
    ]);
  });

  it("marks each map confirmed, waiting or not on a case for the paint", () => {
    const data = boundaryData();
    data.features[0].properties.cases = [{ uuid: "case-1", referenceCode: "CG-1", link: "attached" }];
    const { rerender } = render(<BoundariesMap data={data} />);
    expect(mapTestState.sources["field-boundaries"].data?.features[0]).toMatchObject({ properties: { status: "waiting" } });

    data.features[0].properties.cases = [{ uuid: "case-1", referenceCode: "CG-1", link: "confirmed" }];
    rerender(<BoundariesMap data={{ ...data, features: [...data.features] }} />);
    expect(mapTestState.sources["field-boundaries"].data?.features[0]).toMatchObject({ properties: { status: "confirmed" } });
  });

  it("draws the damage areas inside a boundary as their own layer that selects the boundary", () => {
    const data = boundaryData();
    const damage: FieldSurveyPolygon = {
      type: "Polygon",
      coordinates: [[[122.9502, 10.7002], [122.9504, 10.7002], [122.9504, 10.7004], [122.9502, 10.7002]]],
    };
    data.features[0].properties.affectedAreas = [damage];
    render(<BoundariesMap data={data} />);

    expect(mapTestState.sources["field-boundaries-damage"].data?.features).toEqual([
      { type: "Feature", geometry: damage, properties: { boundary_id: "123", dimmed: false } },
    ]);
    expect(mapTestState.layers["field-boundaries-damage-fill"]).toMatchObject({
      type: "fill",
      paint: { "fill-color": "#8a4a06" },
    });
    expect(mapTestState.layers["field-boundaries-damage-line"]).toMatchObject({ type: "line" });
  });

  it("labels each map with its case and size once the map is close enough", () => {
    const data = boundaryData();
    data.features[0].properties.cases = [
      { uuid: "case-1", referenceCode: "CG-1", link: "confirmed" },
      { uuid: "case-2", referenceCode: "CG-2", link: "attached" },
    ];
    render(<MemoryRouter><BoundariesMap data={data} /></MemoryRouter>);
    expect(mapTestState.sources["field-boundaries-points"].data?.features[0]).toMatchObject({
      properties: { boundary_id: "123", label: "CG-1\n0.61 ha · 1 survey", priority: 0 },
    });
    expect(mapTestState.layers["field-boundaries-labels"]).toMatchObject({ type: "symbol" });
  });

  it("adds the selected boundary outline without rendering a blocking popup dialog", () => {
    render(<BoundariesMap data={boundaryData()} selectedBoundaryId="123" />);

    expect(mapTestState.sources["field-boundaries-selected"].data?.features).toHaveLength(1);
    expect(mapTestState.layers["field-boundaries-selected-line"]).toMatchObject({
      type: "line",
      paint: { "line-color": "#b8ad73", "line-width": 3 },
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("supports hover highlight, damage/pin toggles, isolate dimming, and compare overlay layers", () => {
    const data = boundaryData();
    const damage: FieldSurveyPolygon = {
      type: "Polygon",
      coordinates: [[[122.9502, 10.7002], [122.9504, 10.7002], [122.9504, 10.7004], [122.9502, 10.7002]]],
    };
    data.features[0].properties.affectedAreas = [damage];
    data.features.push({
      ...data.features[0],
      id: "125",
      geometry: {
        type: "Polygon",
        coordinates: [[[122.9505, 10.7], [122.9515, 10.7], [122.9515, 10.701], [122.9505, 10.701], [122.9505, 10.7]]],
      },
      properties: {
        ...data.features[0].properties,
        id: 125,
        affectedAreas: [damage],
        cases: [{ uuid: "case-2", referenceCode: "CG-2", link: "confirmed" }],
      },
    });
    data.features[0].properties.cases = [{ uuid: "case-1", referenceCode: "CG-1", link: "confirmed" }];
    const location = { longitude: 122.9505, latitude: 10.7005, referenceCode: "CG-1" };

    const { rerender } = render(
      <BoundariesMap
        data={data}
        selectedBoundaryId="123"
        hoveredBoundaryId="125"
        compareFeature={data.features[1]}
        focusedCaseLocation={location}
        showDamage={false}
        showCasePins={false}
        isolateSelected
      />,
    );

    expect(mapTestState.sources["field-boundaries-damage"].data?.features).toHaveLength(0);
    expect(screen.queryByLabelText("Case location CG-1")).not.toBeInTheDocument();
    expect(mapTestState.sources["field-boundaries-hovered"].data?.features).toHaveLength(1);
    expect(mapTestState.sources["field-boundaries-compare"].data?.features).toHaveLength(1);
    expect(mapTestState.sources["field-boundaries-compare-overlap"].data?.features.length).toBeGreaterThan(0);

    // Without compareFeature, non-selected plot 125 is marked dimmed when isolateSelected is true.
    rerender(
      <BoundariesMap
        data={data}
        selectedBoundaryId="123"
        focusedCaseLocation={location}
        showDamage
        showCasePins
        isolateSelected
      />,
    );
    expect(mapTestState.sources["field-boundaries-damage"].data?.features).toHaveLength(2);
    const damageFeatures = mapTestState.sources["field-boundaries-damage"].data?.features as Array<{ properties: { boundary_id: string; dimmed: boolean } }>;
    expect(damageFeatures.find((f) => f.properties.boundary_id === "123")?.properties.dimmed).toBe(false);
    expect(damageFeatures.find((f) => f.properties.boundary_id === "125")?.properties.dimmed).toBe(true);
    expect(screen.getByLabelText("Case location CG-1")).toBeInTheDocument();
    const baseFeatures = mapTestState.sources["field-boundaries"].data?.features as Array<{ properties: { boundary_id: string; dimmed: boolean } }>;
    expect(baseFeatures.find((f) => f.properties.boundary_id === "123")?.properties.dimmed).toBe(false);
    expect(baseFeatures.find((f) => f.properties.boundary_id === "125")?.properties.dimmed).toBe(true);
  });

  it("selects a clicked polygon at the click coordinate", () => {
    const onSelect = vi.fn<(id: string, coordinates: FieldSurveyPosition) => void>();
    render(<BoundariesMap data={boundaryData()} onSelect={onSelect} />);

    act(() => {
      mapTestState.latestProps?.onClick?.({
        features: [{ properties: { boundary_id: "123" } }],
        lngLat: { lng: 122.9505, lat: 10.7005 },
      } as never);
    });

    expect(onSelect).toHaveBeenCalledWith("123", [122.9505, 10.7005]);
  });

  it("fits all boundaries on first load", () => {
    render(<BoundariesMap data={boundaryData()} />);
    loadMap();
    expect(mapTestState.controls.fitBounds).toHaveBeenCalledWith(
      [[122.95, 10.7], [122.951, 10.701]],
      { padding: 60, maxZoom: 14 },
    );
  });

  it("fits the selected boundary after the initial all-boundary frame", () => {
    render(<BoundariesMap data={boundaryData()} selectedBoundaryId="123" />);
    loadMap();
    expect(mapTestState.controls.fitBounds.mock.calls.at(-1)?.[1]).toEqual({ padding: 80, maxZoom: 15 });
  });

  it("uses the operating area when there are no boundaries", () => {
    const empty: FieldSurveyBoundariesData = {
      type: "FeatureCollection",
      features: [],
      metadata: { totalCount: 0, returnedCount: 0, limit: 100, truncated: false, page: 1, pageCount: 1 },
    };
    render(<BoundariesMap data={empty} />);
    loadMap();
    expect(mapTestState.controls.easeTo).toHaveBeenCalledWith({ center: [120.65, 14.09], zoom: 9 });
    expect(mapTestState.controls.fitBounds).not.toHaveBeenCalled();
  });

  it("keeps the map region and boundary legend when the basemap is unavailable", () => {
    styleState.value = undefined;
    render(<BoundariesMap data={boundaryData()} />);

    expect(screen.getByRole("region", { name: "Map of recorded field maps" })).toHaveTextContent("Map unavailable.");
    const legend = screen.getByRole("group", { name: "Field map legend" });
    for (const entry of ["Confirmed", "Waiting for office", "Unlinked field map", "Damage area", "Selected map"]) {
      expect(within(legend).getByText(entry)).toBeInTheDocument();
    }
  });

  it("keeps a loaded map interactive until a successful basemap tile arrives", () => {
    const data = boundaryData();
    const onSelect = vi.fn();
    const { rerender } = render(<BoundariesMap data={data} onSelect={onSelect} />);
    loadMap();

    act(() => {
      mapTestState.latestProps?.onError?.();
    });

    expect(screen.getByRole("status")).toHaveTextContent("Map tiles are temporarily unavailable.");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry map" })).toBeInTheDocument();

    rerender(<BoundariesMap data={data} selectedBoundaryId="123" onSelect={onSelect} />);
    expect(mapTestState.controls.fitBounds).toHaveBeenLastCalledWith(
      [[122.95, 10.7], [122.951, 10.701]],
      { padding: 80, maxZoom: 15 },
    );

    act(() => {
      mapTestState.latestProps?.onClick?.({
        features: [{ properties: { boundary_id: "123" } }],
        lngLat: { lng: 122.9505, lat: 10.7005 },
      } as never);
    });
    expect(onSelect).toHaveBeenCalledWith("123", [122.9505, 10.7005]);

    act(() => {
      mapTestState.latestProps?.onSourceData?.({ sourceId: "basemap", tile: undefined });
      mapTestState.latestProps?.onSourceData?.({ sourceId: "field-boundaries", tile: {} });
      mapTestState.latestProps?.onSourceData?.({ sourceId: "field-boundaries-selected", tile: {} });
    });
    expect(screen.getByRole("status")).toHaveTextContent("Map tiles are temporarily unavailable.");

    act(() => {
      mapTestState.latestProps?.onSourceData?.({ sourceId: "basemap", tile: {} });
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("retries the map by loading a fresh instance", () => {
    render(<BoundariesMap data={boundaryData()} />);
    loadMap();
    const mountCount = mapTestState.mountCount;

    act(() => {
      mapTestState.latestProps?.onError?.();
    });
    act(() => {
      screen.getByRole("button", { name: "Retry map" }).click();
    });

    expect(mapTestState.mountCount).toBe(mountCount + 1);
    expect(screen.getByRole("status")).toHaveTextContent("Loading map...");
    loadMap();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(mapTestState.controls.fitBounds).toHaveBeenCalledTimes(2);
  });

  it("shows a pre-load map failure until the style successfully loads", () => {
    render(<BoundariesMap data={boundaryData()} />);

    act(() => {
      mapTestState.latestProps?.onError?.();
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Map unavailable.");

    loadMap();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("highlights companion case plots while keeping bold stroke on the selected plot", () => {
    const data = boundaryData();
    data.features.push({
      ...data.features[0],
      id: "124",
      properties: { ...data.features[0].properties, id: 124 },
    });

    render(<BoundariesMap data={data} selectedBoundaryId="123" highlightedBoundaryIds={["123", "124"]} />);

    expect(mapTestState.sources["field-boundaries-highlighted"].data?.features).toHaveLength(1);
    expect(mapTestState.sources["field-boundaries-highlighted"].data?.features[0]).toMatchObject({
      properties: { boundary_id: "124" },
    });
    expect(mapTestState.layers["field-boundaries-highlighted-line"]).toMatchObject({
      type: "line",
      paint: { "line-color": "#b8ad73", "line-width": 2, "line-dasharray": [3, 2] },
    });
    expect(mapTestState.sources["field-boundaries-selected"].data?.features).toHaveLength(1);
  });

  it("renders a pin for focusedCaseLocation and eases camera once when no plots are focused", () => {
    const empty: FieldSurveyBoundariesData = {
      type: "FeatureCollection",
      features: [],
      metadata: { totalCount: 0, returnedCount: 0, limit: 100, truncated: false, page: 1, pageCount: 1 },
    };
    const location = { longitude: 122.96, latitude: 10.71, referenceCode: "CG-2026-0101" };

    const { rerender } = render(<BoundariesMap data={empty} focusedCaseLocation={location} />);
    loadMap();

    expect(screen.getByLabelText("Case location CG-2026-0101")).toBeInTheDocument();
    expect(mapTestState.controls.easeTo).toHaveBeenCalledTimes(1);
    expect(mapTestState.controls.easeTo).toHaveBeenCalledWith({ center: [122.96, 10.71], zoom: 15 });

    // Refetches with the same focused location must not re-ease and fight user panning.
    rerender(<BoundariesMap data={{ ...empty }} focusedCaseLocation={{ ...location }} />);
    expect(mapTestState.controls.easeTo).toHaveBeenCalledTimes(1);
  });

  it("selects the newest overlapping polygon on map click", () => {
    const data = boundaryData();
    data.features.push(
      {
        ...data.features[0],
        id: "124",
        properties: {
          ...data.features[0].properties,
          id: 124,
          label: "Newer Plot",
          capturedAt: "2026-10-06T03:00:00Z",
          cases: [{ uuid: "case-2", referenceCode: "CG-2", link: "attached" }],
        },
      },
      {
        ...data.features[0],
        id: "122",
        properties: {
          ...data.features[0].properties,
          id: 122,
          label: "Oldest Plot",
          capturedAt: "2026-09-20T01:00:00Z",
          cases: [{ uuid: "case-1", referenceCode: "CG-1", link: "confirmed" }],
        },
      },
    );

    const onSelect = vi.fn();
    render(<BoundariesMap data={data} onSelect={onSelect} />);

    act(() => {
      mapTestState.latestProps?.onClick?.({
        features: [
          { properties: { boundary_id: "122" } },
          { properties: { boundary_id: "124" } },
          { properties: { boundary_id: "123" } },
        ],
        lngLat: { lng: 122.9505, lat: 10.7005 },
      } as never);
    });

    expect(onSelect).toHaveBeenCalledWith("124", [122.9505, 10.7005]);
  });

  it("does not stack superseded versions when highlightedBoundaryIds includes historical plots", () => {
    const data = boundaryData();
    data.features[0].properties.cases = [{ uuid: "case-1", referenceCode: "CG-1", link: "confirmed" }];
    data.features.push({
      ...data.features[0],
      id: "124",
      properties: {
        ...data.features[0].properties,
        id: 124,
        capturedAt: "2026-10-05T02:30:00Z",
        outlineFromSurveyId: 123,
        cases: [{ uuid: "case-1", referenceCode: "CG-1", link: "confirmed" }],
      },
    });

    render(
      <MemoryRouter>
        <BoundariesMap data={data} highlightedBoundaryIds={["124", "123"]} />
      </MemoryRouter>,
    );

    const boundariesSource = mapTestState.sources["field-boundaries"].data as { features: Array<{ properties: { boundary_id: string } }> };
    expect(boundariesSource.features.map((f) => f.properties.boundary_id)).toEqual(["124"]);

    const highlightedSource = mapTestState.sources["field-boundaries-highlighted"].data as { features: Array<{ properties: { boundary_id: string } }> };
    expect(highlightedSource.features.map((f) => f.properties.boundary_id)).toEqual(["124"]);
  });

  it("highlights partial intersections between two different confirmed cases and shows overlap count", () => {
    const data = boundaryData();
    data.features[0].properties.cases = [{ uuid: "case-1", referenceCode: "CG-1", link: "confirmed" }];
    data.features[0].geometry = {
      type: "Polygon",
      coordinates: [[[122.95, 10.7], [122.951, 10.7], [122.951, 10.701], [122.95, 10.701], [122.95, 10.7]]],
    };
    data.features.push({
      ...data.features[0],
      id: "125",
      geometry: {
        type: "Polygon",
        coordinates: [[[122.9507, 10.7], [122.9517, 10.7], [122.9517, 10.701], [122.9507, 10.701], [122.9507, 10.7]]],
      },
      properties: {
        ...data.features[0].properties,
        id: 125,
        capturedAt: "2026-10-06T02:30:00Z",
        cases: [{ uuid: "case-2", referenceCode: "CG-2", link: "confirmed" }],
      },
    });

    render(<MemoryRouter><BoundariesMap data={data} /></MemoryRouter>);

    expect(screen.getByText(/2 fields · 2 surveys · 1 overlap/)).toBeInTheDocument();
    const overlapSource = mapTestState.sources["field-boundaries-cross-case-overlaps"].data as { features: unknown[] };
    expect(overlapSource.features.length).toBeGreaterThan(0);
  });
});

// Intent: the approved Field maps plan - a map hover label with name, case and status.
describe("BoundariesMap hover label", () => {
  it("names the plot, its case and its status while hovered, and hides after the pointer leaves", () => {
    const data = boundaryData();
    data.features[0].properties.label = "North block 7";
    data.features[0].properties.cases = [{ uuid: "a", referenceCode: "CG-2026-0419", link: "attached" }];
    render(<MemoryRouter><BoundariesMap data={data} /></MemoryRouter>);
    const props = () => mapTestState.latestProps as unknown as {
      onMouseMove: (event: unknown) => void;
      onMouseOut: () => void;
    };

    act(() => props().onMouseMove({ features: [{ properties: { boundary_id: "123" } }] }));

    expect(screen.getByText("North block 7")).toBeInTheDocument();
    expect(screen.getByText("CG-2026-0419")).toBeInTheDocument();
    expect(screen.getAllByText("Waiting for office")).toHaveLength(2);

    act(() => props().onMouseOut());
    expect(screen.queryByText("North block 7")).not.toBeInTheDocument();
  });
});
