import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AxiosError } from "axios";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/ApiError";
import { env } from "../config/env";
import { apiEndpointDetail } from "../lib/serviceMessages";
import { ZodError } from "zod";
import { FIELD_SURVEYS_MAX_LIMIT, type FieldSurveyBoundariesData, type FieldSurveyBoundaryFeature } from "../domain/fieldSurvey.types";
import type { DiseaseReport } from "../domain/report.types";
import { createReturnContext, readReturnContext, withReturnContext } from "../components/navigation/mapNavigationContext";
import { useFieldSurveyById, useFieldSurveys, useFieldSurveysByIds } from "../hooks/fieldSurveys";
import { useReport, useReports, useUpdateReportAffectedFields } from "../hooks/useReports";
import { BoundariesPage } from "./BoundariesPage";

vi.mock("../hooks/fieldSurveys", () => ({
  useFieldSurveys: vi.fn(),
  useFieldSurveyById: vi.fn(),
  useFieldSurveysByIds: vi.fn(),
}));
vi.mock("../hooks/useReports", () => ({
  useReport: vi.fn(),
  useReports: vi.fn(),
  useUpdateReportAffectedFields: vi.fn(),
}));
vi.mock("../components/boundaries/BoundariesMap", () => ({
  BoundariesMap: ({
    data,
    selectedBoundaryId,
    hoveredBoundaryId = null,
    highlightedBoundaryIds = [],
    focusedCaseLocation = null,
    showDamage = true,
    showCasePins = true,
    isolateSelected = false,
    onSelect,
    onClearSelection,
  }: {
    data: FieldSurveyBoundariesData;
    selectedBoundaryId: string | null;
    hoveredBoundaryId?: string | null;
    highlightedBoundaryIds?: string[];
    focusedCaseLocation?: { longitude: number; latitude: number; referenceCode: string } | null;
    showDamage?: boolean;
    showCasePins?: boolean;
    isolateSelected?: boolean;
    onSelect: (id: string, coordinates: [number, number]) => void;
    onClearSelection: () => void;
  }) => (
    <div
      role="region"
      aria-label="Map provider boundary"
      data-map-feature-ids={data.features.map((f) => f.properties.id).join(",")}
      data-hovered-id={hoveredBoundaryId ?? ""}
      data-highlighted-ids={highlightedBoundaryIds.join(",")}
      data-focused-location={focusedCaseLocation ? `${focusedCaseLocation.referenceCode}:${focusedCaseLocation.longitude},${focusedCaseLocation.latitude}` : ""}
      data-show-damage={String(showDamage)}
      data-show-case-pins={String(showCasePins)}
      data-isolate-selected={String(isolateSelected)}
    >
      <output data-testid="map-selection">{selectedBoundaryId ?? "none"}</output>
      <button type="button" onClick={() => onSelect("123", [122.9505, 10.7005])}>Select boundary from map</button>
      <button type="button" onClick={onClearSelection}>Clear map selection</button>
    </div>
  ),
}));

const oneBoundary: FieldSurveyBoundariesData = {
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
      cases: [{ uuid: "case-123", referenceCode: "CG-0123", link: "confirmed" }],
      inspector: { uuid: "inspector-1", name: "Maria Santos" },
    },
  }],
  metadata: { totalCount: 1, returnedCount: 1, limit: FIELD_SURVEYS_MAX_LIMIT, truncated: false, page: 1, pageCount: 1 },
};

const olderBoundary = {
  ...oneBoundary.features[0],
  id: "7",
  properties: { ...oneBoundary.features[0].properties, id: 7 },
};

function queryResult(data: FieldSurveyBoundariesData | undefined, overrides: Record<string, unknown> = {}) {
  return {
    data,
    error: null,
    isError: false,
    isFetching: false,
    isPending: false,
    isRefetchError: false,
    isSuccess: data !== undefined,
    refetch: vi.fn(),
    ...overrides,
  } as never;
}

function lookupResult(feature: FieldSurveyBoundariesData["features"][number] | null, overrides: Record<string, unknown> = {}) {
  return {
    feature,
    query: { isError: false, isFetching: false, isSuccess: true, ...overrides },
  } as never;
}

function lookupManyResult(features: FieldSurveyBoundaryFeature[] = [], overrides: Record<string, unknown> = {}) {
  const featuresById = new Map(features.map((f) => [String(f.properties.id), f]));
  return {
    queries: features.map(() => ({ isError: false, isFetching: false, isSuccess: true })),
    featuresById,
    features,
    isFetching: false,
    isPending: false,
    isError: false,
    ...overrides,
  } as never;
}

function reportQueryResult(data: DiseaseReport | undefined, overrides: Record<string, unknown> = {}) {
  return {
    data,
    error: null,
    isError: false,
    isFetching: false,
    isPending: false,
    isSuccess: data !== undefined,
    ...overrides,
  } as never;
}

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}</output>;
}

function ReturnDestinationProbe() {
  const location = useLocation();
  const ctx = readReturnContext(location.state);
  return (
    <output data-testid="destination">
      {location.pathname}{location.search}|{ctx ? `${ctx.label}:${ctx.to}` : "no-ctx"}
    </output>
  );
}

function renderPage(initialEntry: string | { pathname: string; search?: string; state?: unknown } = "/monitoring?view=boundaries", embedded = true) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route
          path="/monitoring"
          element={(
            <>
              <BoundariesPage embedded={embedded} />
              <LocationProbe />
            </>
          )}
        />
        <Route path="/reports/:reportId" element={<ReturnDestinationProbe />} />
        <Route path="/dashboard" element={<ReturnDestinationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(useFieldSurveys).mockReturnValue(queryResult(oneBoundary));
  vi.mocked(useFieldSurveyById).mockReturnValue(lookupResult(null));
  vi.mocked(useFieldSurveysByIds).mockReturnValue(lookupManyResult());
  vi.mocked(useReport).mockReturnValue(reportQueryResult(undefined));
  vi.mocked(useReports).mockReturnValue({
    data: { reports: [], meta: { currentPage: 1, from: null, lastPage: 1, perPage: 10, to: null, total: 0 } },
    isPending: false,
    isError: false,
  } as never);
  vi.mocked(useUpdateReportAffectedFields).mockReturnValue({
    mutateAsync: vi.fn(),
    reset: vi.fn(),
    isPending: false,
    isError: false,
    error: null,
  } as never);
});

describe("BoundariesPage", () => {
  it("keeps the embedded view free of a page heading and exposes refresh in the records card", async () => {
    const refetch = vi.fn();
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult(oneBoundary, { refetch }));
    const user = userEvent.setup();
    renderPage();

    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    const refresh = screen.getByRole("button", { name: "Refresh field maps" });
    expect(screen.getByRole("heading", { name: "Field map records" }).parentElement).toContainElement(refresh);
    await user.click(refresh);
    expect(refetch).toHaveBeenCalledOnce();
  });

  it("keeps the page heading and refresh action when rendered standalone", () => {
    renderPage("/monitoring", false);

    expect(screen.getByRole("heading", { level: 1, name: "Field maps" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh field maps" })).toBeInTheDocument();
  });

  it("shows the loading state without claiming a deep-linked boundary is unavailable", () => {
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult(undefined, { isPending: true }));
    renderPage("/monitoring?view=boundaries&boundary=999");
    expect(screen.getByText("Loading field boundaries...")).toBeInTheDocument();
    expect(screen.queryByText(/was not found/)).not.toBeInTheDocument();
  });

  it("shows the honest empty state when no field boundaries have synced", () => {
    const empty: FieldSurveyBoundariesData = {
      type: "FeatureCollection",
      features: [],
      metadata: { totalCount: 0, returnedCount: 0, limit: FIELD_SURVEYS_MAX_LIMIT, truncated: false, page: 1, pageCount: 1 },
    };
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult(empty));
    renderPage();
    expect(screen.getByText("No field maps recorded yet.")).toBeInTheDocument();
  });

  it("shows an API error with a retry action without claiming a deep-linked boundary is unavailable", async () => {
    const refetch = vi.fn();
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult(undefined, {
      error: new ApiError("No access", { status: 403 }),
      isError: true,
      refetch,
    }));
    const user = userEvent.setup();
    renderPage("/monitoring?view=boundaries&boundary=999");

    expect(screen.getByRole("alert")).toHaveTextContent("Your account does not have access to field boundaries.");
    expect(screen.queryByText(/was not found/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it("uses staff-facing connection guidance and keeps endpoint diagnostics collapsed", () => {
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult(undefined, {
      error: new ApiError("Network Error", { cause: new AxiosError("Network Error") }),
      isError: true,
    }));
    renderPage();

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("CaneGuard cannot be reached right now.");
    expect(alert).toHaveTextContent("contact your office administrator");
    expect(alert).not.toHaveTextContent("Verify the API is reachable");
    const details = within(alert).getByText("Technical details").closest("details");
    expect(details).not.toHaveAttribute("open");
    expect(within(details as HTMLElement).getByText(apiEndpointDetail(env.apiBaseUrl))).toBeInTheDocument();
  });

  it("uses staff recovery guidance when a refresh fails but cached boundaries remain", () => {
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult(oneBoundary, {
      error: new ApiError("Network Error", { cause: new AxiosError("Network Error") }),
      isError: true,
      isRefetchError: true,
    }));
    renderPage();

    const warning = screen.getByRole("alert");
    expect(warning).toHaveTextContent("CaneGuard cannot be reached right now.");
    expect(warning).toHaveTextContent("last loaded data stays visible and may be stale");
    expect(warning).toHaveTextContent("contact your office administrator");
    expect(warning).not.toHaveTextContent(env.apiBaseUrl);
  });

  it("asks the office user to sign in again after an expired session", () => {
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult(undefined, {
      error: new ApiError("Session expired", { status: 401 }),
      isError: true,
    }));
    renderPage();
    expect(screen.getByRole("alert")).toHaveTextContent("Your office session has expired. Sign in to view field boundaries.");
  });

  it("uses the malformed-data message for an unexpected contract", () => {
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult(undefined, {
      error: new ZodError([]),
      isError: true,
    }));
    renderPage();
    expect(screen.getByRole("alert")).toHaveTextContent("CaneGuard returned an unexpected boundary format.");
  });

  it("keeps the table and warns when a refresh fails without claiming a pending deep-linked boundary is unavailable", () => {
    vi.mocked(useFieldSurveyById).mockReturnValue(lookupResult(null, { isSuccess: false, isFetching: true }));
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult(oneBoundary, {
      error: new Error("refresh failed"),
      isError: true,
      isRefetchError: true,
    }));
    renderPage("/monitoring?view=boundaries&boundary=999");
    expect(screen.getByRole("alert")).toHaveTextContent("most recently loaded boundaries are still shown and may be stale");
    expect(screen.getByRole("cell", { name: "Maria Santos" })).toBeInTheDocument();
    expect(screen.queryByText(/could not be loaded/)).not.toBeInTheDocument();
  });

  it("does not imply the raced total is complete when the truncated count is not greater", () => {
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult({
      ...oneBoundary,
      features: Array.from({ length: FIELD_SURVEYS_MAX_LIMIT }, (_, index) => ({
        ...oneBoundary.features[0],
        id: String(index + 1),
        properties: { ...oneBoundary.features[0].properties, id: index + 1 },
      })),
      metadata: {
        totalCount: FIELD_SURVEYS_MAX_LIMIT,
        returnedCount: FIELD_SURVEYS_MAX_LIMIT,
        limit: FIELD_SURVEYS_MAX_LIMIT,
        truncated: true,
        page: 1,
        pageCount: 2,
      },
    }));
    renderPage();

    const notice = screen.getByText(`Showing the newest ${FIELD_SURVEYS_MAX_LIMIT} field maps. More exist beyond this view.`);
    expect(notice).toHaveAttribute("role", "status");
    expect(notice).not.toHaveTextContent(`of ${FIELD_SURVEYS_MAX_LIMIT}`);
  });

  it("shows the truncated status, Manila time, area provenance, and accessible row actions", () => {
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult({
      ...oneBoundary,
      features: Array.from({ length: FIELD_SURVEYS_MAX_LIMIT }, (_, index) => ({
        ...oneBoundary.features[0],
        id: String(index + 1),
        properties: {
          ...oneBoundary.features[0].properties,
          id: index + 1,
          areaSqm: oneBoundary.features[0].properties.areaSqm + index,
        },
      })),
      metadata: {
        totalCount: FIELD_SURVEYS_MAX_LIMIT + 50,
        returnedCount: FIELD_SURVEYS_MAX_LIMIT,
        limit: FIELD_SURVEYS_MAX_LIMIT,
        truncated: true,
        page: 1,
        pageCount: 2,
      },
    }));
    renderPage();

    expect(screen.getByText(new RegExp(`Showing the newest ${FIELD_SURVEYS_MAX_LIMIT} of ${FIELD_SURVEYS_MAX_LIMIT + 50} field maps\\. The rest are not on this map\\.`))).toHaveAttribute("role", "status");
    expect(screen.getByRole("columnheader", { name: /Area, device-reported/ })).toBeInTheDocument();
    expect(screen.getAllByText("Oct 4, 2026, 10:30 AM")).toHaveLength(FIELD_SURVEYS_MAX_LIMIT);
    expect(screen.getAllByText("0.61 ha").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /^Show boundary 1 captured Oct 4, 2026, 10:30 AM by Maria Santos on map$/ })).toBeInTheDocument();
  });

  it("says the separately opened boundary is also on the map", () => {
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult({
      ...oneBoundary,
      features: Array.from({ length: FIELD_SURVEYS_MAX_LIMIT }, (_, index) => ({
        ...oneBoundary.features[0],
        id: String(index + 101),
        properties: { ...oneBoundary.features[0].properties, id: index + 101 },
      })),
      metadata: {
        totalCount: FIELD_SURVEYS_MAX_LIMIT + 50,
        returnedCount: FIELD_SURVEYS_MAX_LIMIT,
        limit: FIELD_SURVEYS_MAX_LIMIT,
        truncated: true,
        page: 1,
        pageCount: 2,
      },
    }));
    vi.mocked(useFieldSurveyById).mockReturnValue(lookupResult(olderBoundary));
    renderPage("/monitoring?view=boundaries&boundary=7");

    expect(useFieldSurveyById).toHaveBeenCalledWith("7");
    expect(screen.getByText(`${FIELD_SURVEYS_MAX_LIMIT} shown`)).toBeInTheDocument();
    expect(screen.getByText(`Showing the newest ${FIELD_SURVEYS_MAX_LIMIT} of ${FIELD_SURVEYS_MAX_LIMIT + 50} field maps. The selected map is also shown; the rest are not.`)).toHaveAttribute("role", "status");
  });

  it("selects a row in the map and replaces only the boundary URL state", async () => {
    const user = userEvent.setup();
    renderPage("/monitoring?view=boundaries&sort=newest");

    await user.click(screen.getByRole("button", { name: /^Show boundary 123 captured Oct 4, 2026, 10:30 AM by Maria Santos on map$/ }));

    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/monitoring?view=boundaries&sort=newest&boundary=123"));
    expect(screen.getByTestId("map-selection")).toHaveTextContent("123");
    expect(screen.getByRole("button", { name: /Selected boundary 123 captured/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("restores selection from a deep link among records 101 through 250", () => {
    const features = Array.from({ length: FIELD_SURVEYS_MAX_LIMIT }, (_, index) => ({
      ...oneBoundary.features[0],
      id: String(index + 1),
      properties: { ...oneBoundary.features[0].properties, id: index + 1 },
    }));
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult({
      ...oneBoundary,
      features,
      metadata: {
        totalCount: FIELD_SURVEYS_MAX_LIMIT + 50,
        returnedCount: FIELD_SURVEYS_MAX_LIMIT,
        limit: FIELD_SURVEYS_MAX_LIMIT,
        truncated: true,
        page: 1,
        pageCount: 2,
      },
    }));

    renderPage("/monitoring?view=boundaries&boundary=150");

    expect(useFieldSurveys).toHaveBeenCalledWith(FIELD_SURVEYS_MAX_LIMIT);
    expect(screen.getByTestId("map-selection")).toHaveTextContent("150");
    expect(screen.getByRole("button", { name: /Selected boundary 150 captured/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText(/was not found/)).not.toBeInTheDocument();
  });

  it("announces an unavailable deep-linked boundary after a successful lookup", () => {
    renderPage("/monitoring?view=boundaries&boundary=999");

    expect(screen.getByText("Boundary 999 was not found.")).toHaveAttribute("role", "status");
    expect(screen.getByTestId("map-selection")).toHaveTextContent("none");
    expect(document.querySelector(".boundaries-workspace")).toHaveAttribute("data-selection-state", "missing");
  });

  it("opens a boundary older than the loaded page by fetching it by its number", () => {
    vi.mocked(useFieldSurveyById).mockReturnValue(lookupResult(olderBoundary));
    renderPage("/monitoring?view=boundaries&boundary=7");

    expect(useFieldSurveyById).toHaveBeenCalledWith("7");
    expect(screen.getByTestId("map-selection")).toHaveTextContent("7");
    expect(screen.queryByText(/was not found/)).not.toBeInTheDocument();
    expect(document.querySelector(".boundaries-workspace")).toHaveAttribute("data-selection-state", "list");
  });

  it("does not look up a boundary that the loaded page already holds", () => {
    renderPage("/monitoring?view=boundaries&boundary=123");

    expect(useFieldSurveyById).toHaveBeenCalledWith(null);
    expect(document.querySelector(".boundaries-workspace")).toHaveAttribute("data-selection-state", "list");
  });

  it("says a looked-up boundary is loading rather than missing, and reports a failed lookup", () => {
    vi.mocked(useFieldSurveyById).mockReturnValue(lookupResult(null, { isSuccess: false, isFetching: true }));
    const { unmount } = renderPage("/monitoring?view=boundaries&boundary=7");
    expect(screen.queryByText(/was not found/)).not.toBeInTheDocument();
    expect(document.querySelector(".boundaries-workspace")).toHaveAttribute("data-selection-state", "loading");
    unmount();

    vi.mocked(useFieldSurveyById).mockReturnValue(lookupResult(null, { isError: true, isSuccess: false }));
    renderPage("/monitoring?view=boundaries&boundary=7");
    expect(screen.getByText("Boundary 7 could not be loaded. Try again in a moment.")).toHaveAttribute("role", "alert");
    expect(document.querySelector(".boundaries-workspace")).toHaveAttribute("data-selection-state", "unavailable");
  });

  it("treats a boundary that is not a number as not found without a lookup", () => {
    renderPage("/monitoring?view=boundaries&boundary=abc");

    expect(useFieldSurveyById).toHaveBeenCalledWith(null);
    expect(screen.getByText("Boundary abc was not found.")).toBeInTheDocument();
  });

  it("keeps an older boundary open while the newest page refreshes", () => {
    vi.mocked(useFieldSurveyById).mockReturnValue(lookupResult(olderBoundary));
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult(oneBoundary, { isFetching: true }));
    renderPage("/monitoring?view=boundaries&boundary=7");

    expect(useFieldSurveyById).toHaveBeenCalledWith("7");
    expect(screen.getByTestId("map-selection")).toHaveTextContent("7");
    expect(document.querySelector(".boundaries-workspace")).toHaveAttribute("data-selection-state", "list");
  });

  it("keeps an older boundary open when a refresh fails", () => {
    vi.mocked(useFieldSurveyById).mockReturnValue(lookupResult(olderBoundary));
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult(oneBoundary, {
      error: new Error("refresh failed"),
      isError: true,
      isRefetchError: true,
    }));
    renderPage("/monitoring?view=boundaries&boundary=7");

    expect(useFieldSurveyById).toHaveBeenCalledWith("7");
    expect(screen.getByTestId("map-selection")).toHaveTextContent("7");
    expect(screen.getByRole("alert")).toHaveTextContent("most recently loaded boundaries are still shown and may be stale");
  });

  it("restores selection from a deep link and clears the boundary parameter from the map", async () => {
    const user = userEvent.setup();
    renderPage("/monitoring?view=boundaries&boundary=123");

    expect(screen.getByTestId("map-selection")).toHaveTextContent("123");
    expect(screen.getByRole("button", { name: /Selected boundary 123 captured/ })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Clear map selection" }));
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/monitoring?view=boundaries"));
    expect(screen.getByTestId("map-selection")).toHaveTextContent("none");
  });

  it("writes the selected polygon URL when a map feature is clicked", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("button", { name: "Select boundary from map" }));
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("boundary=123"));
  });
});

describe("BoundariesPage field map filters", () => {
  function twoInspectors(): FieldSurveyBoundariesData {
    const base = oneBoundary.features[0];
    const other = {
      ...base,
      id: "124",
      properties: {
        ...base.properties,
        id: 124,
        inspector: { uuid: "inspector-2", name: "Ben Cruz" },
        cases: [{ uuid: "case-9", referenceCode: "CG-0009", link: "attached" as const }],
      },
    };
    return { ...oneBoundary, features: [base, other] };
  }

  beforeEach(() => {
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult(twoInspectors()));
  });

  it("defaults to confirmed plots on initial load and hides waiting/unlinked until switched", async () => {
    const user = userEvent.setup();
    renderPage();

    expect(screen.getByLabelText("Status")).toHaveValue("confirmed");
    expect(screen.getByText("1 of 2 loaded maps")).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Maria Santos" })).toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: "Ben Cruz" })).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Status"), "all");
    expect(screen.getByText("2 of 2 loaded maps")).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Ben Cruz" })).toBeInTheDocument();
  });

  it("narrows the list and the map by inspector and says how many of the loaded maps match", async () => {
    const user = userEvent.setup();
    renderPage("/monitoring?view=boundaries&fm_status=all");

    await user.selectOptions(screen.getByLabelText("Inspector"), "Ben Cruz");

    expect(screen.getByText("1 of 2 loaded maps")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review CG-0009" })).toHaveAttribute("href", "/reports/case-9");
    expect(screen.queryByRole("cell", { name: "Maria Santos" })).not.toBeInTheDocument();
  });

  it("filters by status and tells the truth when nothing matches", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.selectOptions(screen.getByLabelText("Status"), "unlinked");

    expect(screen.getByText("No field maps match these filters.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByLabelText("Status")).toHaveValue("confirmed");
    expect(screen.getByText("1 of 2 loaded maps")).toBeInTheDocument();
  });

  it("keeps a map opened by number visible even when the filters would hide it", async () => {
    const user = userEvent.setup();
    renderPage("/monitoring?view=boundaries&boundary=124");

    expect(screen.getByTestId("map-selection")).toHaveTextContent("124");
    // Ben's waiting map (124) is kept visible because it was deep-linked by number, alongside Maria's confirmed map.
    expect(screen.getByRole("cell", { name: "Maria Santos" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Ben Cruz" })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Inspector"), "Maria Santos");
    expect(screen.getByRole("cell", { name: "Ben Cruz" })).toBeInTheDocument();
  });

  it("persists Inspector, Status, and Measured filters in URL params and clears them back to clean defaults", async () => {
    const user = userEvent.setup();
    renderPage("/monitoring?view=boundaries&fm_inspector=inspector-2&fm_status=waiting&fm_period=30");

    expect(screen.getByLabelText("Inspector")).toHaveValue("inspector-2");
    expect(screen.getByLabelText("Status")).toHaveValue("waiting");
    expect(screen.getByLabelText("Measured")).toHaveValue("30");
    expect(screen.getByText("1 of 2 loaded maps")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Status"), "confirmed");
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("fm_inspector=inspector-2"));
    expect(screen.getByTestId("location")).not.toHaveTextContent("fm_status=");

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/monitoring?view=boundaries"));
    expect(screen.getByLabelText("Status")).toHaveValue("confirmed");
  });

  it("attaches returnContext state to outbound table case links", async () => {
    const user = userEvent.setup();
    renderPage("/monitoring?view=boundaries&fm_inspector=inspector-2&fm_status=waiting");

    await user.click(screen.getByRole("link", { name: "Review CG-0009" }));
    await waitFor(() => {
      expect(screen.getByTestId("destination")).toHaveTextContent("/reports/case-9|Field maps:/monitoring?view=boundaries&fm_inspector=inspector-2&fm_status=waiting&boundary=124");
    });
  });
});

describe("BoundariesPage case-focused mode", () => {
  function makeReport(overrides: Partial<DiseaseReport> = {}): DiseaseReport {
    return {
      uuid: "case-1",
      referenceCode: "CG-2026-0101",
      barangay: "San Jose",
      submittedByName: "Ana Reyes",
      submitterRole: "field_reporter",
      capturedAt: "2026-10-04T02:00:00Z",
      submittedAt: "2026-10-04T02:05:00Z",
      predictedDisease: "rust",
      imageStatus: "available",
      symptoms: [],
      reviewStatus: "for_field_validation",
      ...overrides,
    };
  }

  function makePlot(id: number, capturedAt: string, label: string | null = null) {
    return {
      fieldSurveyId: id,
      label,
      outlineFromSurveyId: null,
      geometry: oneBoundary.features[0].geometry,
      capturedAt,
      areaSqm: 5000,
      areaSource: "device_reported" as const,
      inspector: { uuid: "inspector-1", name: "Maria Santos" },
      affectedAreaSqm: 500,
      affectedPercent: 10,
      lossRatePercent: null,
    };
  }

  it("shows multi-plot case context newest-first, flags newer waiting plots, auto-selects primary, and fetches older-than-250 plots", async () => {
    const user = userEvent.setup();
    const olderConfirmedFeature: FieldSurveyBoundaryFeature = {
      ...oneBoundary.features[0],
      id: "42",
      properties: {
        ...oneBoundary.features[0].properties,
        id: 42,
        label: "North Block",
        capturedAt: "2026-09-01T01:00:00Z",
      },
    };
    const newerWaitingFeature: FieldSurveyBoundaryFeature = {
      ...oneBoundary.features[0],
      id: "88",
      properties: {
        ...oneBoundary.features[0].properties,
        id: 88,
        label: "North Block Re-check",
        capturedAt: "2026-10-10T04:15:00Z",
      },
    };
    const report = makeReport({
      affectedFields: [makePlot(42, "2026-09-01T01:00:00Z", "North Block")],
      inspectorAttachment: {
        clientUuid: "att-1",
        arrived: true,
        confirmed: false,
        boundary: makePlot(88, "2026-10-10T04:15:00Z", "North Block Re-check"),
      },
    });
    vi.mocked(useReport).mockReturnValue(reportQueryResult(report));
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult(oneBoundary, {
      dataUpdatedAt: Date.parse("2026-10-10T05:00:00Z"),
    }));
    vi.mocked(useFieldSurveysByIds).mockReturnValue(lookupManyResult([olderConfirmedFeature, newerWaitingFeature]));

    renderPage("/monitoring?view=boundaries&report=case-1");

    expect(useReport).toHaveBeenCalledWith("case-1");
    expect(useFieldSurveysByIds).toHaveBeenCalledWith(["88", "42"]);

    const strip = screen.getByRole("region", { name: "Focused case context" });
    expect(within(strip).getByText("CG-2026-0101")).toBeInTheDocument();
    expect(within(strip).getByText("San Jose")).toBeInTheDocument();
    expect(within(strip).getByRole("link", { name: "Back to Case CG-2026-0101" })).toHaveAttribute("href", "/reports/case-1");
    expect(within(strip).getByText("Newer measurement waiting for confirmation")).toBeInTheDocument();

    // Auto-selects newest confirmed plot (42) when ?boundary= is not explicitly set.
    expect(screen.getByTestId("map-selection")).toHaveTextContent("42");

    // Both older-than-250 plots are merged into mapData and highlighted.
    const mapRegion = screen.getByRole("region", { name: "Map provider boundary" });
    expect(mapRegion).toHaveAttribute("data-map-feature-ids", "123,42,88");
    expect(mapRegion).toHaveAttribute("data-highlighted-ids", "88,42");

    // Quick switcher buttons are newest-first with Latest badge on the newest plot.
    const switcher = within(strip).getByRole("group", { name: "Case field map plots" });
    const buttons = within(switcher).getAllByRole("button");
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toHaveTextContent("North Block Re-check");
    expect(buttons[0]).toHaveTextContent("Latest");
    expect(buttons[0]).toHaveTextContent("Oct 10, 2026, 12:15 PM");
    expect(buttons[0]).toHaveTextContent("Waiting");
    expect(buttons[1]).toHaveTextContent("North Block");
    expect(buttons[1]).toHaveTextContent("Sep 1, 2026, 9:00 AM");
    expect(buttons[1]).toHaveTextContent("Confirmed");
    expect(buttons[1]).toHaveAttribute("aria-pressed", "true");

    // WorkspaceFreshness renders 12-hour Asia/Manila timestamp.
    expect(screen.getByText("1:00:00 PM")).toBeInTheDocument();

    // Clicking the newer waiting plot switches selection.
    await user.click(buttons[0]);
    await waitFor(() => expect(screen.getByTestId("map-selection")).toHaveTextContent("88"));
    expect(screen.getByTestId("location")).toHaveTextContent("boundary=88");
  });

  it("respects an explicit ?boundary= parameter over primaryBoundaryId auto-selection", () => {
    const report = makeReport({
      affectedFields: [makePlot(123, "2026-10-04T02:30:12.123456Z", "Primary")],
      inspectorAttachment: {
        clientUuid: "att-1",
        arrived: true,
        confirmed: false,
        boundary: makePlot(7, "2026-10-05T02:30:00Z", "Newer"),
      },
    });
    vi.mocked(useReport).mockReturnValue(reportQueryResult(report));
    vi.mocked(useFieldSurveysByIds).mockReturnValue(lookupManyResult([olderBoundary]));

    renderPage("/monitoring?view=boundaries&report=case-1&boundary=7");
    expect(screen.getByTestId("map-selection")).toHaveTextContent("7");
  });

  it("shows pending_sync notice without ever claiming Boundary not found", () => {
    const report = makeReport({
      inspectorAttachment: {
        clientUuid: "att-pending",
        arrived: false,
        confirmed: false,
        boundary: null,
      },
    });
    vi.mocked(useReport).mockReturnValue(reportQueryResult(report));

    renderPage("/monitoring?view=boundaries&report=case-1");
    expect(screen.getByText("The inspector's field map is still on their phone. It appears here once it syncs.")).toBeInTheDocument();
    expect(screen.queryByText(/was not found/)).not.toBeInTheDocument();
  });

  it("shows empty case-plot notice and passes focusedCaseLocation when coordinates exist", () => {
    const report = makeReport({
      finalLatitude: 10.7123,
      finalLongitude: 122.9612,
    });
    vi.mocked(useReport).mockReturnValue(reportQueryResult(report));

    renderPage("/monitoring?view=boundaries&report=case-1");
    expect(screen.getByText("No field map linked to this case yet.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Map provider boundary" })).toHaveAttribute(
      "data-focused-location",
      "CG-2026-0101:122.9612,10.7123",
    );
  });

  it("degrades gracefully on 403 or 404 report error without blocking Field Maps", () => {
    vi.mocked(useReport).mockReturnValue(reportQueryResult(undefined, {
      error: new ApiError("Forbidden", { status: 403 }),
      isError: true,
    }));
    const { unmount } = renderPage("/monitoring?view=boundaries&report=case-1");
    expect(screen.getByText("You do not have permission to view this case's details.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Map provider boundary" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Field map records" })).toBeInTheDocument();
    unmount();

    vi.mocked(useReport).mockReturnValue(reportQueryResult(undefined, {
      error: new ApiError("Not Found", { status: 404 }),
      isError: true,
    }));
    renderPage("/monitoring?view=boundaries&report=case-1");
    expect(screen.getByText("This case was not found.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Map provider boundary" })).toBeInTheDocument();
  });

  it("uses returnContext from router state for the Back button and clears case focus quietly", async () => {
    const user = userEvent.setup();
    vi.mocked(useReport).mockReturnValue(reportQueryResult(makeReport()));

    renderPage({
      pathname: "/monitoring",
      search: "?view=boundaries&report=case-1&boundary=42",
      state: withReturnContext(createReturnContext("/dashboard", "Home")),
    });

    const backLink = screen.getByRole("link", { name: "Back to Home" });
    expect(backLink).toHaveAttribute("href", "/dashboard");

    await user.click(screen.getByRole("button", { name: "Clear case focus" }));
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/monitoring?view=boundaries"));
    // The focused case's boundary leaves with the case.
    expect(screen.getByTestId("location")).not.toHaveTextContent("boundary=42");
    expect(screen.queryByRole("region", { name: "Focused case context" })).not.toBeInTheDocument();
  });

  it("renders clickable triage summary tiles, search filter, layer toggles, hover sync, and docked workbench", async () => {
    const user = userEvent.setup();
    const dataset: FieldSurveyBoundariesData = {
      type: "FeatureCollection",
      features: [
        {
          ...oneBoundary.features[0],
          id: "101",
          geometry: {
            type: "Polygon",
            coordinates: [[[120.64, 14.09], [120.642, 14.09], [120.642, 14.0914], [120.64, 14.0914], [120.64, 14.09]]],
          },
          properties: {
            ...oneBoundary.features[0].properties,
            id: 101,
            label: "Lot 7",
            areaSqm: 14_000,
            affectedAreaSqm: 2_520,
            affectedAreaMeasurement: "measured",
            cases: [{ uuid: "case-1", referenceCode: "CG-2026-0419", link: "confirmed" }],
          },
        },
        {
          ...oneBoundary.features[0],
          id: "102",
          geometry: {
            type: "Polygon",
            coordinates: [[[120.6415, 14.0904], [120.6435, 14.0904], [120.6435, 14.0918], [120.6415, 14.0918], [120.6415, 14.0904]]],
          },
          properties: {
            ...oneBoundary.features[0].properties,
            id: 102,
            label: "South Strip",
            areaSqm: 11_000,
            cases: [{ uuid: "case-2", referenceCode: "CG-2026-0420", link: "confirmed" }],
          },
        },
        {
          ...oneBoundary.features[0],
          id: "103",
          geometry: {
            type: "Polygon",
            coordinates: [[[120.645, 14.09], [120.646, 14.09], [120.646, 14.091], [120.645, 14.091], [120.645, 14.09]]],
          },
          properties: {
            ...oneBoundary.features[0].properties,
            id: 103,
            label: "Waiting Plot",
            cases: [{ uuid: "case-3", referenceCode: "CG-2026-0421", link: "attached" }],
          },
        },
        {
          ...oneBoundary.features[0],
          id: "104",
          geometry: {
            type: "Polygon",
            coordinates: [[[120.648, 14.09], [120.649, 14.09], [120.649, 14.091], [120.648, 14.091], [120.648, 14.09]]],
          },
          properties: {
            ...oneBoundary.features[0].properties,
            id: 104,
            label: "Unlinked Walk",
            cases: [],
          },
        },
      ],
      metadata: { totalCount: 4, returnedCount: 4, limit: FIELD_SURVEYS_MAX_LIMIT, truncated: false, page: 1, pageCount: 1 },
    };
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult(dataset));

    renderPage();

    const strip = screen.getByRole("list", { name: "Field map triage summary" });
    expect(within(strip).getByRole("button", { name: /Confirmed fields/ })).toHaveTextContent("2");
    expect(within(strip).getByRole("button", { name: /Confirmed fields/ })).toHaveTextContent("2.5 ha");
    expect(within(strip).getByRole("button", { name: /Waiting for office/ })).toHaveTextContent("1");
    expect(within(strip).getByRole("button", { name: /Overlaps to check/ })).toHaveTextContent("1");
    expect(within(strip).getByRole("button", { name: /Unlinked field maps/ })).toHaveTextContent("1");

    // Clicking Waiting tile filters map & list to waiting surveys.
    await user.click(within(strip).getByRole("button", { name: /Waiting for office/ }));
    expect(screen.getByRole("region", { name: "Map provider boundary" })).toHaveAttribute("data-map-feature-ids", "103");

    // Clicking Overlaps tile filters to the overlapping confirmed pair.
    await user.click(within(strip).getByRole("button", { name: /Overlaps to check/ }));
    expect(screen.getByRole("region", { name: "Map provider boundary" })).toHaveAttribute("data-map-feature-ids", "101,102");

    // Search filters by plot label.
    await user.type(screen.getByLabelText("Search"), "South");
    expect(screen.getByRole("region", { name: "Map provider boundary" })).toHaveAttribute("data-map-feature-ids", "102");

    // Hovering a table row syncs hoveredBoundaryId to BoundariesMap.
    const rowButton = screen.getByRole("button", { name: /Show boundary 102/ });
    await user.hover(rowButton);
    expect(screen.getByRole("region", { name: "Map provider boundary" })).toHaveAttribute("data-hovered-id", "102");

    // Selecting a plot opens the docked workbench beside the map.
    await user.click(rowButton);
    expect(screen.getByRole("complementary", { name: "South Strip" })).toBeInTheDocument();

    // Map layer toggles pass through to BoundariesMap.
    const mapRegion = screen.getByRole("region", { name: "Map provider boundary" });
    await user.click(screen.getByRole("button", { name: "Damage patches" }));
    expect(mapRegion).toHaveAttribute("data-show-damage", "false");
    await user.click(screen.getByRole("button", { name: "Case GPS pins" }));
    expect(mapRegion).toHaveAttribute("data-show-case-pins", "false");
    await user.click(screen.getByRole("button", { name: "Isolate plot" }));
    expect(mapRegion).toHaveAttribute("data-isolate-selected", "true");
  });
});

// Intent: the approved Field maps plan - step through the filtered list by button
// or key, review with Enter, close with Esc, and move on to the next waiting plot.
describe("BoundariesPage stepping and keys", () => {
  const base = oneBoundary.features[0];
  function plot(id: number, link: "confirmed" | "attached"): FieldSurveyBoundaryFeature {
    return {
      ...base,
      id: String(id),
      properties: { ...base.properties, id, cases: [{ uuid: `case-${id}`, referenceCode: `CG-${id}`, link }] },
    };
  }

  beforeEach(() => {
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult({
      ...oneBoundary,
      features: [plot(31, "confirmed"), plot(32, "attached"), plot(33, "confirmed")],
    }));
  });

  it("steps through the filtered list with the panel buttons and keeps focus on them", async () => {
    const user = userEvent.setup();
    renderPage("/monitoring?view=boundaries&boundary=31");

    const stepper = screen.getByRole("navigation", { name: "Step through field maps" });
    expect(stepper).toHaveTextContent("1 of 2");
    expect(within(stepper).getByRole("button", { name: "Previous plot" })).toHaveAttribute("aria-disabled", "true");

    const next = within(stepper).getByRole("button", { name: "Next plot" });
    await user.click(next);

    expect(screen.getByTestId("map-selection")).toHaveTextContent("33");
    expect(stepper).toHaveTextContent("2 of 2");
    expect(next).toHaveFocus();
  });

  it("steps with J, K and the arrow keys and closes with Esc", async () => {
    const user = userEvent.setup();
    renderPage("/monitoring?view=boundaries&fm_status=all&boundary=31");

    await user.keyboard("j");
    expect(screen.getByTestId("map-selection")).toHaveTextContent("32");
    await user.keyboard("{ArrowDown}");
    expect(screen.getByTestId("map-selection")).toHaveTextContent("33");
    await user.keyboard("k");
    expect(screen.getByTestId("map-selection")).toHaveTextContent("32");
    await user.keyboard("{ArrowUp}");
    expect(screen.getByTestId("map-selection")).toHaveTextContent("31");
    await user.keyboard("{Escape}");
    expect(screen.getByTestId("map-selection")).toHaveTextContent("none");
  });

  it("leaves the keys to a text field and a select", async () => {
    const user = userEvent.setup();
    renderPage("/monitoring?view=boundaries&fm_status=all&boundary=31");

    await user.click(screen.getByRole("searchbox"));
    await user.keyboard("j{Escape}{Enter}");
    screen.getByLabelText("Status").focus();
    await user.keyboard("j{Escape}");

    expect(screen.getByTestId("map-selection")).toHaveTextContent("31");
    expect(screen.queryByTestId("destination")).not.toBeInTheDocument();
  });

  it("reviews the selected plot's case with Enter", async () => {
    const user = userEvent.setup();
    renderPage("/monitoring?view=boundaries&boundary=33");

    await user.keyboard("{Enter}");

    expect(screen.getByTestId("destination")).toHaveTextContent(
      "/reports/case-33|Field maps:/monitoring?view=boundaries&boundary=33",
    );
  });

  it("offers the next waiting plot after a confirm even though the list shows confirmed plots", async () => {
    const user = userEvent.setup();
    vi.mocked(useReport).mockReturnValue(reportQueryResult({ reviewVersion: 2, affectedFields: [] } as unknown as DiseaseReport));
    vi.mocked(useUpdateReportAffectedFields).mockReturnValue({
      mutateAsync: vi.fn().mockResolvedValue({ affectedFields: [], version: 3 }),
      reset: vi.fn(),
      isPending: false,
      isError: false,
      error: null,
    } as never);
    vi.mocked(useFieldSurveys).mockReturnValue(queryResult({
      ...oneBoundary,
      features: [plot(41, "attached"), plot(42, "confirmed"), plot(43, "attached")],
    }));
    renderPage("/monitoring?view=boundaries&boundary=41");

    await user.click(screen.getByRole("button", { name: "Confirm field" }));
    await user.click(await screen.findByRole("button", { name: "Next waiting plot" }));

    expect(screen.getByTestId("map-selection")).toHaveTextContent("43");
  });
});
