// @vitest-environment jsdom
// jsdom fallback (D1): the shared-location list and marker assertions fail under happy-dom (observed: text and marker props not found).
import { createElement, useEffect, useMemo, useRef, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReportLocationMap } from "./ReportLocationMap";
import {
  DASHBOARD_PREFERENCES_STORAGE_KEY,
  DASHBOARD_PREFERENCES_VERSION,
} from "./dashboardPreferences";
import { mockReports } from "../../data/mock/mockReports";
import { useFieldValidationMap } from "../../hooks/useFieldValidation";
import { reportsRepository } from "../../services/reports.service";
import type { FieldValidationMapData } from "../../domain/fieldValidation.types";

vi.mock("../../hooks/useFieldValidation", () => ({
  useFieldValidationMap: vi.fn(),
}));

const mapState = vi.hoisted(() => ({
  mapTilerKey: "test-map-key",
  sources: [] as Array<{ id: string; features: number }>,
  sourceFeatures: {} as Record<string, Array<{ properties?: Record<string, unknown>; geometry?: { coordinates?: unknown } }>>,
  layers: [] as Array<{ id: string; filter?: unknown; paint?: Record<string, unknown>; layout?: Record<string, unknown> }>,
  /** Recorded MapLibre map click event replayed by the canvas stand-in. */
  mapClickEvent: undefined as unknown,
  /** Recorded MapLibre map hover event replayed by the canvas stand-in. */
  mapHoverEvent: undefined as unknown,
  missingImageListener: undefined as ((event: { id: string }) => void) | undefined,
  addImage: vi.fn(),
}));

// The real map only mounts when a MapTiler key is configured.
vi.mock("../../config/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../config/env")>();
  return {
    ...actual,
    env: {
      ...actual.env,
      get mapTilerKey() {
        return mapState.mapTilerKey;
      },
    },
  };
});

/**
 * Stand-in for `@vis.gl/react-maplibre`'s <Source> and <Layer> that keeps the
 * two behaviours the dashboard map depends on:
 *
 * 1. <Source> pins its id at mount (`useMemo(..., [])`) and asserts the prop
 *    never changes, throwing "source id changed" — a conditional <Source>
 *    swap without a `key` therefore crashes the real map into a blank canvas.
 * 2. <Layer> mounts once per id.
 */
vi.mock("react-map-gl/maplibre", () => {
  const Boundary = ({
    children,
    onClick,
    onMouseMove,
    onMouseLeave,
    onLoad,
  }: {
    children?: ReactNode;
    onClick?: (event: unknown) => void;
    onMouseMove?: (event: unknown) => void;
    onMouseLeave?: (event: unknown) => void;
    onLoad?: (event: {
      target: {
        on: (name: string, callback: (event: { id: string }) => void) => void;
        hasImage: (id: string) => boolean;
        addImage: (id: string, image: { width: number; height: number; data: Uint8Array }) => void;
      };
    }) => void;
  }) => {
    useEffect(() => {
      onLoad?.({
        target: {
          on: (_name: string, callback: (event: { id: string }) => void) => {
            mapState.missingImageListener = callback;
          },
          hasImage: () => false,
          addImage: mapState.addImage,
        },
      });
    }, [onLoad]);
    return createElement(
      "div",
      { "data-testid": "map-canvas" },
      children,
      // MapLibre clicks and hovers land on the canvas, not on a DOM node per dot,
      // so the stand-in exposes triggers that replay recorded map events.
      onClick
        ? createElement("button", {
            type: "button",
            "data-testid": "map-click",
            "aria-label": "Simulate a click on the map canvas",
            onClick: () => onClick(mapState.mapClickEvent),
          })
        : null,
      onMouseMove
        ? createElement("button", {
            type: "button",
            "data-testid": "map-hover",
            "aria-label": "Simulate hovering a feature on the map canvas",
            onClick: () => onMouseMove(mapState.mapHoverEvent),
          })
        : null,
      onMouseLeave
        ? createElement("button", {
            type: "button",
            "data-testid": "map-leave",
            "aria-label": "Simulate leaving the map canvas",
            onClick: () => onMouseLeave({ target: { getCanvas: () => ({ style: { cursor: "" } }) } }),
          })
        : null,
    );
  };

  const Source = ({ id, data, children }: {
    id?: string;
    data?: { features?: Array<{ properties?: Record<string, unknown>; geometry?: { coordinates?: unknown } }> };
    children?: ReactNode;
  }) => {
    // Mirrors the library exactly: the id is pinned at mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const mountedId = useMemo(() => id, []);
    // One record per mount, with the data present at that moment.
    const dataRef = useRef(data);
    useEffect(() => {
      dataRef.current = data;
      if (mountedId) {
        mapState.sourceFeatures[mountedId] = data?.features ?? [];
      }
    });
    useEffect(() => {
      if (mountedId) {
        mapState.sources.push({
          id: mountedId,
          features: dataRef.current?.features?.length ?? 0,
        });
      }
    }, [mountedId]);
    if (mountedId !== id) throw new Error("source id changed");
    return createElement("div", { "data-source": id }, children);
  };

  const Layer = ({ id, filter, paint, layout }: {
    id?: string;
    filter?: unknown;
    paint?: Record<string, unknown>;
    layout?: Record<string, unknown>;
  }) => {
    const propsRef = useRef({ filter, paint, layout });
    useEffect(() => {
      propsRef.current = { filter, paint, layout };
    });
    useEffect(() => {
      if (id) mapState.layers.push({ id, ...propsRef.current });
    }, [id]);
    return null;
  };

  const Popup = ({ children }: { children?: ReactNode }) =>
    createElement("div", { "data-testid": "map-popup" }, children);

  return {
    Layer,
    Map: Boundary,
    NavigationControl: () => null,
    Popup,
    Source,
  };
});

const rows = [
  {
    barangay: "Balaytigui",
    submitted: 8,
    open: 5,
    pastTargetDate: 2,
    scheduled: 2,
    unscheduled: 1,
  },
  {
    barangay: "Bucana",
    submitted: 4,
    open: 2,
    pastTargetDate: 0,
    scheduled: 1,
    unscheduled: 1,
  },
];

function gpsData(): FieldValidationMapData {
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        id: "report-1",
        geometry: { type: "Point", coordinates: [120.6, 14.07] },
        properties: {
          uuid: "00000000-0000-4000-8000-000000000001",
          referenceCode: "CG-2026-0718",
          barangay: "Balaytigui",
          province: "Batangas",
          municipality: "Nasugbu",
          observedAt: "2026-09-01T02:00:00.000Z",
          submittedAt: "2026-09-01T03:00:00.000Z",
          predictedDisease: "rust",
          confidence: 0.8,
          reviewStatus: "submitted_unverified",
          lifecycle: { caseState: "open", verificationOutcome: "not_determined", fieldValidationState: "unassigned", referralState: "not_referred" },
          locationSource: "gps",
          gpsAccuracy: 6,
          affectedAreaHectares: 1.5,
          affectedPortionPercent: 20,
        },
      },
      {
        type: "Feature",
        id: "report-2",
        geometry: { type: "Point", coordinates: [120.61, 14.08] },
        properties: {
          uuid: "00000000-0000-4000-8000-000000000002",
          referenceCode: "CG-2026-0719",
          barangay: "Bucana",
          province: "Batangas",
          municipality: "Nasugbu",
          observedAt: "2026-09-02T02:00:00.000Z",
          submittedAt: "2026-09-02T03:00:00.000Z",
          predictedDisease: "mosaic",
          confidence: 0.7,
          reviewStatus: "for_field_validation",
          lifecycle: { caseState: "open", verificationOutcome: "not_determined", fieldValidationState: "assigned", referralState: "not_referred" },
          locationSource: "gps",
          gpsAccuracy: 8,
          affectedAreaHectares: 2,
          affectedPortionPercent: 30,
        },
      },
    ],
    metadata: {
      totalCount: 2,
      locatedCount: 2,
      unlocatedCount: 0,
      limit: 100,
      returnedCount: 2,
      truncated: false,
    },
  };
}

function renderMap() {
  return render(
    <MemoryRouter>
      <ReportLocationMap
        rows={rows}
        scopeLabel="1–24 Sep 2026"
        from="2026-09-01"
        to="2026-09-24"
      />
    </MemoryRouter>,
  );
}

function LocationProbe() {
  const location = useLocation();
  return (
    <>
      <output data-testid="location">{location.pathname}{location.search}</output>
      <output data-testid="location-state">{JSON.stringify(location.state ?? null)}</output>
    </>
  );
}

function renderMapWithQuery() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/dashboard?tab=trends"]}>
        <ReportLocationMap
          rows={rows}
          scopeLabel="1–24 Sep 2026"
          from="2026-09-01"
          to="2026-09-24"
        />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  mapState.mapTilerKey = "test-map-key";
  mapState.sources.length = 0;
  mapState.sourceFeatures = {};
  mapState.layers.length = 0;
  mapState.mapClickEvent = undefined;
  mapState.mapHoverEvent = undefined;
  mapState.missingImageListener = undefined;
  mapState.addImage.mockClear();
  vi.mocked(useFieldValidationMap).mockReturnValue({
    data: gpsData(),
    isPending: false,
    isPlaceholderData: false,
    isError: false,
  } as unknown as ReturnType<typeof useFieldValidationMap>);
});

describe("ReportLocationMap layer toggle", () => {
  it("offers keyboard-accessible links to every report at a shared GPS location", async () => {
    const data = gpsData();
    data.features.forEach((feature) => Object.assign(feature.properties, {
      locationGroupKey: "shared", locationGroupSize: 2, locationGroupCoordinates: [120.6, 14.07],
    }));
    vi.mocked(useFieldValidationMap).mockReturnValue({ data, isPending: false, isError: false } as unknown as ReturnType<typeof useFieldValidationMap>);
    const user = userEvent.setup();
    renderMap();
    await user.click(screen.getByRole("button", { name: "GPS points" }));
    await user.click(screen.getByText("Reports shown on the GPS map"));
    const list = screen.getByText("Reports shown on the GPS map").closest("details") as HTMLElement;
    const awaitingRow = screen.getByRole("link", { name: "CG-2026-0718" }).closest("li") as HTMLElement;
    const assignedRow = screen.getByRole("link", { name: "CG-2026-0719" }).closest("li") as HTMLElement;
    expect(within(awaitingRow).getByText("Waiting for your decision", { exact: true })).toBeInTheDocument();
    expect(within(assignedRow).getByText("Field visit assigned", { exact: true })).toBeInTheDocument();
    expect(within(awaitingRow).getByRole("list", { name: "Case progress" })).toBeInTheDocument();
    expect(within(assignedRow).getByRole("list", { name: "Case progress" })).toBeInTheDocument();
    for (const feature of data.features) {
      expect(within(list).getByRole("link", { name: feature.properties.referenceCode })).toHaveAttribute("href", `/reports/${feature.properties.uuid}`);
    }
  });

  it("plots one counted server-group marker and links every member on click", async () => {
    const data = gpsData();
    data.features.forEach((feature) => Object.assign(feature.properties, {
      locationGroupKey: "server-group", locationGroupSize: 2, locationGroupCoordinates: [120.6, 14.07],
    }));
    data.metadata.truncated = true;
    vi.mocked(useFieldValidationMap).mockReturnValue({ data, isPending: false, isError: false } as unknown as ReturnType<typeof useFieldValidationMap>);
    const user = userEvent.setup();
    renderMap();
    await user.click(screen.getByRole("button", { name: "GPS points" }));
    expect(mapState.sources.at(-1)).toEqual({ id: "dashboard-gps-points", features: 1 });
    mapState.mapClickEvent = {
      features: [{ layer: { id: "dashboard-gps-point" }, properties: { groupKey: "server-group" } }],
      lngLat: { lng: 120.6, lat: 14.07 },
    };
    await user.click(screen.getByTestId("map-click"));
    expect(screen.getByText("2 reports at this point")).toBeInTheDocument();
    expect(screen.getByText("Within the returned map slice.")).toBeInTheDocument();
    const popup = screen.getByRole("group", { name: "Reports at this location" });
    expect(within(popup).getByText("Waiting for your decision", { exact: true })).toBeInTheDocument();
    expect(within(popup).getByText("Field visit assigned", { exact: true })).toBeInTheDocument();
    expect(within(popup).getAllByRole("list", { name: "Case progress" })).toHaveLength(2);
    for (const feature of data.features) expect(screen.getByRole("link", { name: `Open ${feature.properties.referenceCode}` })).toHaveAttribute("href", `/reports/${feature.properties.uuid}`);
  });

  it("pluralizes the report and location counts for a single-point scope", async () => {
    const data = gpsData();
    data.features = data.features.slice(0, 1);
    data.metadata.returnedCount = 1;
    data.metadata.totalCount = 1;
    data.metadata.locatedCount = 1;
    vi.mocked(useFieldValidationMap).mockReturnValue({ data, isPending: false, isError: false } as unknown as ReturnType<typeof useFieldValidationMap>);
    const user = userEvent.setup();
    renderMap();
    await user.click(screen.getByRole("button", { name: "GPS points" }));
    expect(screen.getByText("1 report shown at 1 location (limit 100).")).toBeInTheDocument();
  });

  it("registers an image fallback when the map style requests an absent sprite", async () => {
    renderMap();

    await vi.waitFor(() => expect(mapState.missingImageListener).toBeDefined());
    mapState.missingImageListener?.({ id: "missing-marker" });

    expect(mapState.addImage).toHaveBeenCalledWith("missing-marker", {
      width: 1,
      height: 1,
      data: new Uint8Array([45, 107, 64, 255]),
    });
  });

  it("remounts the map source per layer so the GPS toggle plots real points", async () => {
    const user = userEvent.setup();
    renderMap();

    expect(mapState.sources).toEqual([
      { id: "dashboard-barangay-circles", features: 2 },
    ]);

    await user.click(screen.getByRole("button", { name: "GPS points" }));

    // A mounted <Source> may never change its id: the swap has to be a
    // remount, otherwise react-map-gl throws and the canvas goes blank.
    expect(screen.getByRole("button", { name: "GPS points" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(mapState.sources).toEqual([
      { id: "dashboard-barangay-circles", features: 2 },
      { id: "dashboard-gps-points", features: 2 },
    ]);
    expect(screen.getByText("2 reports shown at 2 locations (limit 100).")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Barangay circles" }));

    expect(mapState.sources).toEqual([
      { id: "dashboard-barangay-circles", features: 2 },
      { id: "dashboard-gps-points", features: 2 },
      { id: "dashboard-barangay-circles", features: 2 },
    ]);
    expect(
      screen.getByRole("button", { name: "Barangay circles" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("names the active layer on the map frame and keeps the barangay links", async () => {
    const user = userEvent.setup();
    renderMap();

    expect(screen.getByLabelText("Map of field-report locations: Barangay circles")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Balaytigui 8 reports submitted/ }),
    ).toHaveAttribute("href", expect.stringMatching(/^\/reports\?barangay=Balaytigui&date_from=/));

    await user.click(screen.getByRole("button", { name: "GPS points" }));

    expect(screen.getByLabelText("Map of field-report locations: GPS points")).toBeInTheDocument();
  });

  it("announces a failed GPS load instead of leaving the canvas silently blank", async () => {
    vi.mocked(useFieldValidationMap).mockReturnValue({
      data: undefined,
      isPending: false,
      isError: true,
    } as unknown as ReturnType<typeof useFieldValidationMap>);
    const user = userEvent.setup();
    renderMap();

    await user.click(screen.getByRole("button", { name: "GPS points" }));

    expect(screen.getByText(/GPS points could not be loaded/)).toBeInTheDocument();
  });

  it("keeps the circle-radius interpolate stops strictly ascending", () => {
    // A period where every barangay holds one report used to produce stops
    // [1, 10, 1, 30]. MapLibre rejects that expression, so the whole circle
    // layer disappeared and the canvas looked blank.
    render(
      <MemoryRouter>
        <ReportLocationMap
          rows={[
            {
              barangay: "Balaytigui",
              submitted: 1,
              open: 1,
              pastTargetDate: 1,
              scheduled: 0,
              unscheduled: 0,
            },
          ]}
          scopeLabel="1–24 Sep 2026"
          from="2026-09-01"
          to="2026-09-24"
        />
      </MemoryRouter>,
    );

    const circle = mapState.layers.find(
      (entry) => entry.id === "dashboard-barangay-circle",
    );
    expect(circle).toBeDefined();
    const radius = circle?.paint?.["circle-radius"] as unknown[];
    expect(radius.slice(0, 3)).toEqual([
      "interpolate",
      ["linear"],
      ["sqrt", ["get", "submitted"]],
    ]);
    const stops = radius.slice(3) as number[];
    for (let index = 0; index < stops.length; index += 2) {
      if (index > 0) expect(stops[index]).toBeGreaterThan(stops[index - 2]);
    }
    expect(stops).toEqual([1, 10, 2, 30]);
    // A one-report scope prints the singular unit on the list and on the map
    // label MapLibre draws for the dot.
    expect(
      screen.getByText("1 report submitted · 1 report in open validation"),
    ).toBeInTheDocument();
    const label = mapState.layers.find(
      (entry) => entry.id === "dashboard-barangay-label",
    );
    expect(label?.layout?.["text-field"]).toEqual([
      "concat",
      ["get", "barangay"],
      " (",
      ["to-string", ["get", "submitted"]],
      ["case", ["==", ["get", "submitted"], 1], " report)", " reports)"],
    ]);
  });

  it("prints a one-report dot summary with a singular unit", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ReportLocationMap
          rows={[
            {
              barangay: "Balaytigui",
              submitted: 1,
              open: 1,
              pastTargetDate: 1,
              scheduled: 0,
              unscheduled: 0,
            },
          ]}
          scopeLabel="1–24 Sep 2026"
          from="2026-09-01"
          to="2026-09-24"
        />
      </MemoryRouter>,
    );
    mapState.mapClickEvent = {
      features: [
        {
          layer: { id: "dashboard-barangay-circle" },
          properties: { barangay: "Balaytigui", submitted: 1, open: 1 },
        },
      ],
      lngLat: { lng: 120.6, lat: 14.07 },
    };
    await user.click(screen.getByTestId("map-click"));

    expect(
      screen.getByRole("group", { name: "Balaytigui report summary" }),
    ).toHaveTextContent("1 report submitted · 1 report in open validation");
  });

  it("opens a dot summary popup with the counts and a link through", async () => {
    const user = userEvent.setup();
    renderMap();

    mapState.mapClickEvent = {
      features: [
        {
          layer: { id: "dashboard-barangay-circle" },
          properties: { barangay: "Balaytigui", submitted: 8, open: 5 },
        },
      ],
      lngLat: { lng: 120.6, lat: 14.07 },
    };
    await user.click(screen.getByTestId("map-click"));
    const barangayPopup = screen.getByRole("group", {
      name: "Balaytigui report summary",
    });
    expect(barangayPopup).toHaveTextContent("Balaytigui");
    expect(barangayPopup).toHaveTextContent("8 reports submitted · 5 reports in open validation");
    expect(
      within(barangayPopup).getByRole("link", {
        name: "Open Balaytigui reports register",
      }),
    ).toHaveAttribute("href", expect.stringMatching(/^\/reports\?barangay=Balaytigui&date_from=/));

    // The GPS dot reaches the single report instead, and switching layers
    // clears the previous popup.
    await user.click(screen.getByRole("button", { name: "GPS points" }));
    expect(barangayPopup).not.toBeInTheDocument();
    mapState.mapClickEvent = {
      features: [
        {
          layer: { id: "dashboard-gps-point" },
          properties: {
            groupKey: "00000000-0000-4000-8000-000000000001",
            referenceCode: "CG-2026-0718",
            barangay: "Balaytigui",
          },
        },
      ],
      lngLat: { lng: 120.6, lat: 14.07 },
    };
    await user.click(screen.getByTestId("map-click"));
    const gpsPopup = screen.getByRole("group", {
      name: "Reports at this location",
    });
    expect(gpsPopup).toHaveTextContent("CG-2026-0718");
    expect(
      within(gpsPopup).getByRole("link", { name: "Open CG-2026-0718" }),
    ).toHaveAttribute(
      "href",
      "/reports/00000000-0000-4000-8000-000000000001",
    );
  });

  it("keeps the barangay list as the keyboard route to the same destinations", () => {
    renderMap();

    // The list links stay focusable and unchanged while the map dots now open
    // their own popups, so a keyboard user keeps every destination the dots
    // offer (the register for a barangay, the report for a GPS point).
    const listLink = screen.getByRole("link", {
      name: /Balaytigui 8 reports submitted/,
    });
    expect(listLink).toHaveAttribute("href", expect.stringMatching(/^\/reports\?barangay=Balaytigui&date_from=/));
    listLink.focus();
    expect(listLink).toHaveFocus();
  });
});

describe("ReportLocationMap layer memory", () => {
  function stored(): Record<string, unknown> {
    return JSON.parse(
      window.localStorage.getItem(DASHBOARD_PREFERENCES_STORAGE_KEY) ?? "null",
    ) as Record<string, unknown>;
  }

  it("brings back the chosen layer after the page is left and reopened", async () => {
    const user = userEvent.setup();
    const { unmount } = renderMap();
    expect(
      screen.getByRole("button", { name: "Barangay circles" }),
    ).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "GPS points" }));
    unmount();

    // A later visit starts from the stored layer instead of the default.
    mapState.sources.length = 0;
    renderMap();

    expect(screen.getByRole("button", { name: "GPS points" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByLabelText("Map of field-report locations: GPS points")).toBeInTheDocument();
    expect(mapState.sources).toEqual([
      { id: "dashboard-gps-points", features: 2 },
    ]);
    // The restored layer still drives the GPS query for the current scope.
    expect(useFieldValidationMap).toHaveBeenLastCalledWith(
      { dateFrom: "2026-09-01", dateTo: "2026-09-24", limit: 100 },
      { enabled: true },
    );
  });

  it("brings back barangay circles after that layer is chosen again", async () => {
    const user = userEvent.setup();
    const first = renderMap();
    await user.click(screen.getByRole("button", { name: "GPS points" }));
    await user.click(screen.getByRole("button", { name: "Barangay circles" }));
    first.unmount();

    mapState.sources.length = 0;
    renderMap();

    expect(
      screen.getByRole("button", { name: "Barangay circles" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(mapState.sources).toEqual([
      { id: "dashboard-barangay-circles", features: 2 },
    ]);
  });

  it("writes the chosen layer into the versioned store", async () => {
    const user = userEvent.setup();
    renderMap();
    await user.click(screen.getByRole("button", { name: "GPS points" }));

    expect(stored().version).toBe(DASHBOARD_PREFERENCES_VERSION);
    expect(stored().mapLayer).toBe("gps");
  });

  it("falls back to barangay circles when the stored layer is corrupt", () => {
    window.localStorage.setItem(DASHBOARD_PREFERENCES_STORAGE_KEY, "");

    renderMap();

    expect(
      screen.getByRole("button", { name: "Barangay circles" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(mapState.sources).toEqual([
      { id: "dashboard-barangay-circles", features: 2 },
    ]);
  });

  it("falls back to barangay circles for an unknown map layer", () => {
    window.localStorage.setItem(
      DASHBOARD_PREFERENCES_STORAGE_KEY,
      JSON.stringify({
        version: DASHBOARD_PREFERENCES_VERSION,
        selection: {
          mode: "month",
          month: "2026-09",
          from: "2026-09-01",
          to: "2026-09-24",
        },
        mapLayer: "satellite",
      }),
    );

    renderMap();

    expect(
      screen.getByRole("button", { name: "Barangay circles" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(useFieldValidationMap).toHaveBeenLastCalledWith(
      { dateFrom: "2026-09-01", dateTo: "2026-09-24", limit: 100 },
      { enabled: false },
    );
  });
});

describe("ReportLocationMap field map navigation", () => {
  function plot(fieldSurveyId: number, capturedAt = "2026-09-01T02:00:00.000Z") {
    return {
      fieldSurveyId,
      label: `Plot ${fieldSurveyId}`,
      capturedAt,
      outlineFromSurveyId: null,
      areaSqm: 1200,
      areaSource: "device_reported" as const,
      geometry: { type: "Polygon" as const, coordinates: [] },
      inspector: { uuid: "insp-1", name: "Inspector One" },
      affectedAreaSqm: 200,
      affectedPercent: 20,
      lossRatePercent: null,
    };
  }

  it("adds View Field Map links and returnContext in the GPS details list without extra API queries", async () => {
    const getReportSpy = vi.spyOn(reportsRepository, "getReportById");
    const user = userEvent.setup();
    renderMapWithQuery();

    await user.click(screen.getByRole("button", { name: "GPS points" }));
    await user.click(screen.getByText("Reports shown on the GPS map"));

    // Closed markers and opening the <details> list fire zero detail queries.
    expect(getReportSpy).not.toHaveBeenCalled();

    const list = screen.getByText("Reports shown on the GPS map").closest("details") as HTMLElement;
    const firstRow = within(list).getByRole("link", { name: "CG-2026-0718" }).closest("li") as HTMLElement;
    const fieldMapLink = within(firstRow).getByRole("link", { name: "View Field Map" });
    expect(fieldMapLink).toHaveAttribute("href", "/monitoring?view=boundaries&report=00000000-0000-4000-8000-000000000001");

    await user.click(fieldMapLink);
    expect(screen.getByTestId("location")).toHaveTextContent("/monitoring?view=boundaries&report=00000000-0000-4000-8000-000000000001");
    expect(JSON.parse(screen.getByTestId("location-state").textContent ?? "null")).toEqual({
      returnContext: { to: "/dashboard?tab=trends", label: "Home" },
    });
  });

  it("lazily resolves plot badges and boundary links for opened small GPS popups with returnContext", async () => {
    const data = gpsData();
    data.features.forEach((feature) => Object.assign(feature.properties, {
      locationGroupKey: "shared",
      locationGroupSize: 2,
      locationGroupCoordinates: [120.6, 14.07],
    }));
    vi.mocked(useFieldValidationMap).mockReturnValue({ data, isPending: false, isError: false } as unknown as ReturnType<typeof useFieldValidationMap>);

    const getReportSpy = vi.spyOn(reportsRepository, "getReportById").mockImplementation(async (uuid) => {
      if (uuid === "00000000-0000-4000-8000-000000000001") {
        return {
          ...mockReports[0],
          uuid,
          affectedFields: [plot(11)],
          inspectorAttachment: null,
        };
      }
      return {
        ...mockReports[1],
        uuid,
        affectedFields: [],
        inspectorAttachment: { clientUuid: "att-1", arrived: true, confirmed: false, boundary: plot(22) },
      };
    });

    const user = userEvent.setup();
    renderMapWithQuery();
    await user.click(screen.getByRole("button", { name: "GPS points" }));
    expect(getReportSpy).not.toHaveBeenCalled();

    mapState.mapClickEvent = {
      features: [{ layer: { id: "dashboard-gps-point" }, properties: { groupKey: "shared" } }],
      lngLat: { lng: 120.6, lat: 14.07 },
    };
    await user.click(screen.getByTestId("map-click"));

    expect(getReportSpy).toHaveBeenCalledTimes(2);
    const popup = screen.getByRole("group", { name: "Reports at this location" });
    expect(await within(popup).findByText("Confirmed")).toBeInTheDocument();
    expect(within(popup).getByText("Waiting")).toBeInTheDocument();

    const popupLinks = within(popup).getAllByRole("link", { name: "View Field Map" });
    expect(popupLinks[0]).toHaveAttribute("href", "/monitoring?view=boundaries&report=00000000-0000-4000-8000-000000000001&boundary=11");
    expect(popupLinks[1]).toHaveAttribute("href", "/monitoring?view=boundaries&report=00000000-0000-4000-8000-000000000002&boundary=22");

    await user.click(within(popup).getByRole("link", { name: "Open CG-2026-0718" }));
    expect(JSON.parse(screen.getByTestId("location-state").textContent ?? "null")).toEqual({
      returnContext: { to: "/dashboard?tab=trends", label: "Home" },
    });
  });

  it("renders multi-plot, syncing, and no-plot badges and skips detail queries above 5 reports", async () => {
    const base = gpsData();
    const sixFeatures = Array.from({ length: 6 }, (_, index) => ({
      ...base.features[0],
      id: `report-${index + 1}`,
      properties: {
        ...base.features[0].properties,
        uuid: `00000000-0000-4000-8000-00000000000${index + 1}`,
        referenceCode: `CG-2026-071${index + 1}`,
        locationGroupKey: "crowded",
        locationGroupSize: 6,
        locationGroupCoordinates: [120.6, 14.07] as [number, number],
      },
    }));
    const getReportSpy = vi.spyOn(reportsRepository, "getReportById").mockImplementation(async (uuid) => {
      if (uuid.endsWith("1")) {
        return {
          ...mockReports[0],
          uuid,
          affectedFields: [plot(31, "2026-09-01T01:00:00.000Z")],
          inspectorAttachment: { clientUuid: "a1", arrived: true, confirmed: false, boundary: plot(32, "2026-09-02T01:00:00.000Z") },
        };
      }
      if (uuid.endsWith("2")) {
        return {
          ...mockReports[0],
          uuid,
          affectedFields: [],
          inspectorAttachment: { clientUuid: "a2", arrived: false, confirmed: false, boundary: null },
        };
      }
      return { ...mockReports[0], uuid, affectedFields: [], inspectorAttachment: null };
    });

    const trioAndSix: FieldValidationMapData = {
      ...base,
      features: [
        ...sixFeatures.slice(0, 3).map((f) => ({
          ...f,
          properties: { ...f.properties, locationGroupKey: "trio", locationGroupSize: 3 },
        })),
        ...sixFeatures.map((f, idx) => ({
          ...f,
          id: `six-${idx + 1}`,
          properties: {
            ...f.properties,
            uuid: `10000000-0000-4000-8000-00000000000${idx + 1}`,
            referenceCode: `CG-2026-080${idx + 1}`,
            locationGroupKey: "six",
            locationGroupSize: 6,
          },
        })),
      ],
      metadata: { ...base.metadata, returnedCount: 9, totalCount: 9, locatedCount: 9 },
    };
    vi.mocked(useFieldValidationMap).mockReturnValue({ data: trioAndSix, isPending: false, isError: false } as unknown as ReturnType<typeof useFieldValidationMap>);

    const user = userEvent.setup();
    renderMapWithQuery();
    await user.click(screen.getByRole("button", { name: "GPS points" }));

    mapState.mapClickEvent = {
      features: [{ layer: { id: "dashboard-gps-point" }, properties: { groupKey: "trio" } }],
      lngLat: { lng: 120.6, lat: 14.07 },
    };
    await user.click(screen.getByTestId("map-click"));
    const popup = screen.getByRole("group", { name: "Reports at this location" });
    expect(await within(popup).findByText("2 plots")).toBeInTheDocument();
    expect(within(popup).getByText("Syncing from phone")).toBeInTheDocument();
    expect(within(popup).getByText("No field map yet")).toBeInTheDocument();
    expect(getReportSpy).toHaveBeenCalledTimes(3);

    getReportSpy.mockClear();
    mapState.mapClickEvent = {
      features: [{ layer: { id: "dashboard-gps-point" }, properties: { groupKey: "six" } }],
      lngLat: { lng: 120.6, lat: 14.07 },
    };
    await user.click(screen.getByTestId("map-click"));
    expect(screen.getByText("6 reports at this point")).toBeInTheDocument();
    expect(getReportSpy).not.toHaveBeenCalled();
    expect(within(screen.getByRole("group", { name: "Reports at this location" })).getAllByRole("link", { name: "View Field Map" })).toHaveLength(6);
  });
});

describe("ReportLocationMap report-count gradient and legend", () => {
  it("encodes only filtered barangay submissions (8, never 13), omits zero-submission rows from circles, and keeps unmapped rows list-only", () => {
    const mixedRows = [
      ...rows,
      {
        barangay: "Calayo",
        submitted: 0,
        open: 3,
        pastTargetDate: 1,
        scheduled: 1,
        unscheduled: 1,
      },
      {
        barangay: "Unmapped Sitio",
        submitted: 7,
        open: 2,
        pastTargetDate: 0,
        scheduled: 2,
        unscheduled: 0,
      },
    ];

    render(
      <MemoryRouter>
        <ReportLocationMap
          rows={mixedRows}
          scopeLabel="1–24 Sep 2026"
          from="2026-09-01"
          to="2026-09-24"
        />
      </MemoryRouter>,
    );

    const circleFeatures = mapState.sourceFeatures["dashboard-barangay-circles"] ?? [];
    expect(circleFeatures.map((feature) => feature.properties)).toEqual([
      { barangay: "Balaytigui", submitted: 8, open: 5 },
      { barangay: "Bucana", submitted: 4, open: 2 },
    ]);

    // Zero-submission open-only rows and unmapped rows stay accessible in the list below.
    expect(screen.getByRole("link", { name: /Calayo 0 reports submitted/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Unmapped Sitio 7 reports submitted/ })).toBeInTheDocument();

    const circleLayer = mapState.layers.find((entry) => entry.id === "dashboard-barangay-circle");
    expect(circleLayer?.filter).toEqual([">", ["get", "submitted"], 0]);
    expect(circleLayer?.paint?.["circle-opacity"]).toBe(1);
    expect(circleLayer?.paint?.["circle-color"]).toEqual([
      "interpolate",
      ["linear"],
      ["get", "submitted"],
      1,
      "#fde047",
      4.5,
      "#f59e0b",
      8,
      "#c2410c",
    ]);
    expect(circleLayer?.paint?.["circle-stroke-color"]).toEqual([
      "step",
      ["get", "submitted"],
      "#b45309",
      2,
      "#ffffff",
    ]);
    expect(circleLayer?.paint?.["circle-stroke-width"]).toBe(2);

    const labelLayer = mapState.layers.find((entry) => entry.id === "dashboard-barangay-label");
    expect(labelLayer?.paint?.["text-halo-color"]).toBe("#ffffff");
    expect(labelLayer?.paint?.["text-halo-width"]).toBe(1.5);

    // Accessible low-to-high yellow-to-orange gradient legend sits between layer toggle and map canvas.
    const legend = screen.getByRole("group", { name: "Reports submitted per barangay" });
    const toggle = screen.getByRole("group", { name: "Map layer" });
    const mapFrame = screen.getByLabelText("Map of field-report locations: Barangay circles");
    expect(toggle.compareDocumentPosition(legend) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(legend.compareDocumentPosition(mapFrame) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mapFrame).toHaveAttribute("aria-describedby", legend.id);
    expect(within(legend).getByText("Low (1 report)")).toBeInTheDocument();
    expect(within(legend).getByText("High (8 reports)")).toBeInTheDocument();
  });

  it("hides the report-count legend when the map is empty, unmapped-only, or tiles are unavailable", () => {
    const { rerender } = render(
      <MemoryRouter>
        <ReportLocationMap
          rows={[]}
          scopeLabel="1–24 Sep 2026"
          from="2026-09-01"
          to="2026-09-24"
        />
      </MemoryRouter>,
    );
    expect(screen.queryByText("Low (1 report)")).not.toBeInTheDocument();
    expect(screen.getByText("No located reports in this period.")).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <ReportLocationMap
          rows={[
            {
              barangay: "Unmapped Sitio",
              submitted: 4,
              open: 1,
              pastTargetDate: 0,
              scheduled: 1,
              unscheduled: 0,
            },
          ]}
          scopeLabel="1–24 Sep 2026"
          from="2026-09-01"
          to="2026-09-24"
        />
      </MemoryRouter>,
    );
    expect(screen.queryByText("Low (1 report)")).not.toBeInTheDocument();
    expect(screen.getByText("These barangays have no map point yet. Use the list below.")).toBeInTheDocument();

    mapState.mapTilerKey = "";
    rerender(
      <MemoryRouter>
        <ReportLocationMap
          rows={rows}
          scopeLabel="1–24 Sep 2026"
          from="2026-09-01"
          to="2026-09-24"
        />
      </MemoryRouter>,
    );
    expect(screen.queryByText("Low (1 report)")).not.toBeInTheDocument();
    expect(screen.getByText("Map tiles are not configured.")).toBeInTheDocument();
  });

  it("aggregates GPS groups once per server key, sums to returnedCount, labels keyboard rows, and marks truncated samples", async () => {
    const base = gpsData();
    const singleton = {
      ...base.features[0],
      id: "singleton-1",
      geometry: { type: "Point" as const, coordinates: [120.6141, 14.1461] as [number, number] },
      properties: {
        ...base.features[0].properties,
        uuid: "20000000-0000-4000-8000-000000000001",
        referenceCode: "CG-2026-0901",
      },
    };
    const sharedPair = [0, 1].map((idx) => ({
      ...base.features[1],
      id: `pair-${idx + 1}`,
      geometry: { type: "Point" as const, coordinates: [120.6267, 14.0678] as [number, number] },
      properties: {
        ...base.features[1].properties,
        uuid: `20000000-0000-4000-8000-00000000001${idx + 1}`,
        referenceCode: `CG-2026-091${idx + 1}`,
        locationGroupKey: "pair-group",
        locationGroupSize: 2,
        locationGroupCoordinates: [120.6267, 14.0678] as [number, number],
      },
    }));
    const sixGroup = Array.from({ length: 6 }, (_, idx) => ({
      ...base.features[0],
      id: `six-${idx + 1}`,
      geometry: { type: "Point" as const, coordinates: [120.6039, 14.126] as [number, number] },
      properties: {
        ...base.features[0].properties,
        uuid: `20000000-0000-4000-8000-00000000002${idx + 1}`,
        referenceCode: `CG-2026-092${idx + 1}`,
        locationGroupKey: "six-group",
        locationGroupSize: 6,
        locationGroupCoordinates: [120.6039, 14.126] as [number, number],
      },
    }));

    const truncatedMixed: FieldValidationMapData = {
      type: "FeatureCollection",
      features: [singleton, ...sharedPair, ...sixGroup],
      metadata: {
        totalCount: 25,
        locatedCount: 25,
        unlocatedCount: 0,
        limit: 100,
        returnedCount: 9,
        truncated: true,
      },
    };
    vi.mocked(useFieldValidationMap).mockReturnValue({
      data: truncatedMixed,
      isPending: false,
      isPlaceholderData: false,
      isError: false,
    } as unknown as ReturnType<typeof useFieldValidationMap>);

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ReportLocationMap
          rows={rows}
          scopeLabel="1–24 Sep 2026"
          from="2026-09-01"
          to="2026-09-24"
          workflowStatus="field_validation"
        />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: "GPS points" }));

    // Two members with size 2 produce one marker with count 2 (never 4), and total counts equal returnedCount (9), never totalCount (25).
    const plotted = mapState.sourceFeatures["dashboard-gps-points"] ?? [];
    expect(plotted.map((feature) => feature.properties)).toEqual([
      { groupKey: "20000000-0000-4000-8000-000000000001", count: 1 },
      { groupKey: "pair-group", count: 2 },
      { groupKey: "six-group", count: 6 },
    ]);
    const summed = plotted.reduce((total, feature) => total + Number(feature.properties?.count ?? 0), 0);
    expect(summed).toBe(truncatedMixed.metadata.returnedCount);
    expect(summed).not.toBe(truncatedMixed.metadata.totalCount);

    const pointLayer = mapState.layers.find((entry) => entry.id === "dashboard-gps-point");
    expect(pointLayer?.paint?.["circle-opacity"]).toBe(1);
    expect(pointLayer?.paint?.["circle-color"]).toEqual([
      "interpolate",
      ["linear"],
      ["get", "count"],
      1,
      "#fde047",
      3.5,
      "#f59e0b",
      6,
      "#c2410c",
    ]);
    const countLayer = mapState.layers.find((entry) => entry.id === "dashboard-gps-count");
    expect(countLayer?.paint?.["text-halo-color"]).toEqual([
      "step",
      ["get", "count"],
      "#fde047",
      6,
      "#c2410c",
    ]);
    expect(countLayer?.paint?.["text-halo-width"]).toBe(1);

    const legend = screen.getByRole("group", {
      name: /Reports shown per location · observation date · Field Validation/,
    });
    expect(within(legend).getByText("Low (1 report)")).toBeInTheDocument();
    expect(within(legend).getByText("High (6+ reports)")).toBeInTheDocument();
    expect(within(legend).getByText("Sample only")).toBeInTheDocument();
    expect(screen.getByText("9 reports shown at 3 locations (limit 100); a sample only.")).toBeInTheDocument();

    // Keyboard list shows the location count alongside every report link.
    await user.click(screen.getByText("Reports shown on the GPS map"));
    const singletonRow = screen.getByRole("link", { name: "CG-2026-0901" }).closest("li") as HTMLElement;
    const pairRow = screen.getByRole("link", { name: "CG-2026-0911" }).closest("li") as HTMLElement;
    const sixRow = screen.getByRole("link", { name: "CG-2026-0921" }).closest("li") as HTMLElement;
    expect(within(singletonRow).getByText("1 report at this location")).toBeInTheDocument();
    expect(within(pairRow).getByText("2 reports at this location")).toBeInTheDocument();
    expect(within(sixRow).getByText("6 reports at this location")).toBeInTheDocument();
  });

  it("ignores previous-query GPS placeholder data and clears or updates open popups on filter change and refresh", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <MemoryRouter>
        <ReportLocationMap
          rows={rows}
          scopeLabel="1–24 Sep 2026"
          from="2026-09-01"
          to="2026-09-24"
        />
      </MemoryRouter>,
    );

    // Open Balaytigui popup, then refresh with updated counts -> popup reflects fresh numbers.
    mapState.mapClickEvent = {
      features: [{ layer: { id: "dashboard-barangay-circle" }, properties: { barangay: "Balaytigui" } }],
      lngLat: { lng: 120.6039, lat: 14.126 },
    };
    await user.click(screen.getByTestId("map-click"));
    expect(screen.getByRole("group", { name: "Balaytigui report summary" })).toHaveTextContent(
      "8 reports submitted · 5 reports in open validation",
    );

    rerender(
      <MemoryRouter>
        <ReportLocationMap
          rows={[{ ...rows[0], submitted: 11, open: 4 }, rows[1]]}
          scopeLabel="1–24 Sep 2026"
          from="2026-09-01"
          to="2026-09-24"
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("group", { name: "Balaytigui report summary" })).toHaveTextContent(
      "11 reports submitted · 4 reports in open validation",
    );

    // Changing a filter immediately clears the previous selection.
    rerender(
      <MemoryRouter>
        <ReportLocationMap
          rows={[{ ...rows[0], submitted: 11, open: 4 }, rows[1]]}
          scopeLabel="1–31 Aug 2026"
          from="2026-08-01"
          to="2026-08-31"
        />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("group", { name: "Balaytigui report summary" })).not.toBeInTheDocument();

    // Switching to GPS while previous-query placeholder data is loading hides stale markers and legend.
    vi.mocked(useFieldValidationMap).mockReturnValue({
      data: gpsData(),
      isPending: false,
      isPlaceholderData: true,
      isError: false,
    } as unknown as ReturnType<typeof useFieldValidationMap>);
    await user.click(screen.getByRole("button", { name: "GPS points" }));
    expect(screen.getByText("Loading GPS points…")).toBeInTheDocument();
    expect(mapState.sourceFeatures["dashboard-gps-points"]).toEqual([]);
    expect(screen.queryByText("Low (1 report)")).not.toBeInTheDocument();
    expect(screen.queryByText("Reports shown on the GPS map")).not.toBeInTheDocument();
  });

  it("shows exact report counts on hover for barangay circles and GPS points, and clears on leave or click", async () => {
    const base = gpsData();
    const singleton = {
      ...base.features[0],
      id: "singleton-hover",
      geometry: { type: "Point" as const, coordinates: [120.6141, 14.1461] as [number, number] },
      properties: {
        ...base.features[0].properties,
        uuid: "30000000-0000-4000-8000-000000000001",
        referenceCode: "CG-2026-0951",
        barangay: "Bucana",
      },
    };
    const cluster = Array.from({ length: 4 }, (_, idx) => ({
      ...base.features[0],
      id: `cluster-hover-${idx + 1}`,
      geometry: { type: "Point" as const, coordinates: [120.6039, 14.126] as [number, number] },
      properties: {
        ...base.features[0].properties,
        uuid: `30000000-0000-4000-8000-00000000001${idx + 1}`,
        referenceCode: `CG-2026-096${idx + 1}`,
        barangay: "Balaytigui",
        locationGroupKey: "balaytigui-cluster",
        locationGroupSize: 4,
        locationGroupCoordinates: [120.6039, 14.126] as [number, number],
      },
    }));
    vi.mocked(useFieldValidationMap).mockReturnValue({
      data: {
        type: "FeatureCollection",
        features: [singleton, ...cluster],
        metadata: {
          totalCount: 5,
          locatedCount: 5,
          unlocatedCount: 0,
          limit: 100,
          returnedCount: 5,
          truncated: false,
        },
      },
      isPending: false,
      isPlaceholderData: false,
      isError: false,
    } as unknown as ReturnType<typeof useFieldValidationMap>);

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ReportLocationMap
          rows={[
            ...rows,
            {
              barangay: "Wawa",
              submitted: 1,
              open: 0,
              pastTargetDate: 0,
              scheduled: 0,
              unscheduled: 0,
            },
          ]}
          scopeLabel="1–24 Sep 2026"
          from="2026-09-01"
          to="2026-09-24"
        />
      </MemoryRouter>,
    );

    // Hover a high-count barangay circle -> exact count tooltip appears.
    mapState.mapHoverEvent = {
      features: [{ layer: { id: "dashboard-barangay-circle" }, properties: { barangay: "Balaytigui", submitted: 8 } }],
      lngLat: { lng: 120.6039, lat: 14.126 },
    };
    await user.click(screen.getByTestId("map-hover"));
    const balaytiguiTooltip = screen.getByRole("tooltip");
    expect(balaytiguiTooltip).toHaveTextContent("Balaytigui");
    expect(balaytiguiTooltip).toHaveTextContent("8 reports");

    // Moving directly onto a 1-report barangay circle updates to singular exact count.
    mapState.mapHoverEvent = {
      features: [{ layer: { id: "dashboard-barangay-circle" }, properties: { barangay: "Wawa", submitted: 1 } }],
      lngLat: { lng: 120.619, lat: 14.072 },
    };
    await user.click(screen.getByTestId("map-hover"));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Wawa");
    expect(screen.getByRole("tooltip")).toHaveTextContent("1 report");

    // Clicking the hovered dot replaces the hover tooltip with the interactive summary popup.
    mapState.mapClickEvent = {
      features: [{ layer: { id: "dashboard-barangay-circle" }, properties: { barangay: "Wawa", submitted: 1 } }],
      lngLat: { lng: 120.619, lat: 14.072 },
    };
    await user.click(screen.getByTestId("map-click"));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Wawa report summary" })).toBeInTheDocument();

    // Switch to GPS layer -> hover a 4-report cluster and a 1-report singleton, then leave.
    await user.click(screen.getByRole("button", { name: "GPS points" }));
    mapState.mapHoverEvent = {
      features: [{ layer: { id: "dashboard-gps-point" }, properties: { groupKey: "balaytigui-cluster", count: 4 } }],
      lngLat: { lng: 120.6039, lat: 14.126 },
    };
    await user.click(screen.getByTestId("map-hover"));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Balaytigui");
    expect(screen.getByRole("tooltip")).toHaveTextContent("4 reports");

    mapState.mapHoverEvent = {
      features: [{ layer: { id: "dashboard-gps-point" }, properties: { groupKey: "30000000-0000-4000-8000-000000000001", count: 1 } }],
      lngLat: { lng: 120.6141, lat: 14.1461 },
    };
    await user.click(screen.getByTestId("map-hover"));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Bucana");
    expect(screen.getByRole("tooltip")).toHaveTextContent("1 report");

    await user.click(screen.getByTestId("map-leave"));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});
