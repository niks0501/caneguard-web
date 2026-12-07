import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/ApiError";
import type { FieldSurveyBoundaryFeature } from "../../domain/fieldSurvey.types";
import type { DiseaseReport } from "../../domain/report.types";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";
import { useReport, useReports, useUpdateReportAffectedFields } from "../../hooks/useReports";
import { createReturnContext, readReturnContext } from "../navigation/mapNavigationContext";
import { REVIEW_LOCKED_MESSAGE } from "../reports/reviewLock";
import { FieldMapWorkbench } from "./FieldMapWorkbench";

vi.mock("../../hooks/useOnlineStatus", () => ({ useOnlineStatus: vi.fn() }));
vi.mock("../../hooks/useReports", () => ({
  useReport: vi.fn(),
  useReports: vi.fn(),
  useUpdateReportAffectedFields: vi.fn(),
}));

const squareA = {
  type: "Polygon" as const,
  coordinates: [[[120.64, 14.09], [120.642, 14.09], [120.642, 14.0914], [120.64, 14.0914], [120.64, 14.09]]] as [number, number][][],
};

const squareB = {
  type: "Polygon" as const,
  coordinates: [[[120.6401, 14.0899], [120.6422, 14.0899], [120.6422, 14.0915], [120.6401, 14.0915], [120.6401, 14.0899]]] as [number, number][][],
};

const distantSquare = {
  type: "Polygon" as const,
  coordinates: [[[120.65, 14.09], [120.652, 14.09], [120.652, 14.0914], [120.65, 14.0914], [120.65, 14.09]]] as [number, number][][],
};

function makeFeature(overrides: Partial<FieldSurveyBoundaryFeature["properties"]> = {}, geometry = squareA): FieldSurveyBoundaryFeature {
  const id = overrides.id ?? 101;
  return {
    type: "Feature",
    id: String(id),
    geometry,
    properties: {
      id,
      label: "Lot 7",
      outlineFromSurveyId: null,
      capturedAt: "2026-10-03T01:30:00Z",
      areaSqm: 14_000,
      areaSource: "device_reported",
      affectedAreas: [],
      affectedAreaSqm: 2_520,
      affectedAreaMeasurement: "measured",
      cases: [{ uuid: "case-1", referenceCode: "CG-2026-0419", link: "confirmed" }],
      inspector: { uuid: "insp-1", name: "Maria Santos" },
      ...overrides,
    },
  };
}

function makeReport(overrides: Partial<DiseaseReport> = {}): DiseaseReport {
  return {
    uuid: "case-1",
    referenceCode: "CG-2026-0419",
    barangay: "Balayan Proper",
    reviewVersion: 4,
    finalLatitude: 14.0907,
    finalLongitude: 120.641,
    locationUnavailable: false,
    affectedFields: [
      {
        fieldSurveyId: 101,
        geometry: squareA,
        capturedAt: "2026-10-03T01:30:00Z",
        areaSqm: 14_000,
        areaSource: "device_reported",
        inspector: { uuid: "insp-1", name: "Maria Santos" },
        label: "Lot 7",
        outlineFromSurveyId: null,
        affectedAreaSqm: 2_520,
        affectedAreaMeasurement: "measured",
        affectedPercent: 18,
        lossRatePercent: null,
      },
      {
        fieldSurveyId: 205,
        geometry: distantSquare,
        capturedAt: "2026-10-01T01:30:00Z",
        areaSqm: 10_000,
        areaSource: "device_reported",
        inspector: { uuid: "insp-1", name: "Maria Santos" },
        label: "South Parcel",
        outlineFromSurveyId: null,
        affectedAreaSqm: null,
        affectedAreaMeasurement: "not_measured",
        affectedPercent: null,
        lossRatePercent: null,
      },
    ],
    ...overrides,
  } as DiseaseReport;
}

const mutateAsync = vi.fn();
const resetMutation = vi.fn();
const refetchReport = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useOnlineStatus).mockReturnValue(true);
  vi.mocked(useReport).mockReturnValue({
    data: makeReport(),
    isPending: false,
    isError: false,
    refetch: refetchReport,
  } as never);
  vi.mocked(useReports).mockReturnValue({
    data: {
      reports: [
        { uuid: "case-1", referenceCode: "CG-2026-0419", barangay: "Balayan Proper" },
        { uuid: "case-2", referenceCode: "CG-2026-0422", barangay: "Tuy East" },
      ],
      meta: { currentPage: 1, from: 1, lastPage: 1, perPage: 10, to: 2, total: 2 },
    },
    isPending: false,
    isError: false,
  } as never);
  vi.mocked(useUpdateReportAffectedFields).mockReturnValue({
    mutateAsync,
    reset: resetMutation,
    isPending: false,
    isError: false,
    error: null,
  } as never);
});

describe("FieldMapWorkbench", () => {
  it("shows 12-hour Manila time, GPS inside check, lineage cues, and returnContext links", async () => {
    const user = userEvent.setup();
    const v1 = makeFeature({ id: 101, capturedAt: "2026-10-03T01:30:00Z" });
    const v2 = makeFeature({
      id: 102,
      capturedAt: "2026-10-06T03:30:00Z",
      outlineFromSurveyId: 101,
      areaSqm: 15_200,
      affectedAreaSqm: 3_648,
      cases: [{ uuid: "case-1", referenceCode: "CG-2026-0419", link: "attached" }],
    }, squareB);
    const returnContext = createReturnContext("/monitoring?view=boundaries", "Field maps");

    function Probe() {
      const location = useLocation();
      const ctx = readReturnContext(location.state);
      return <output data-testid="nav-probe">{location.pathname}|{ctx ? `${ctx.label}:${ctx.to}` : "none"}</output>;
    }

    render(
      <MemoryRouter initialEntries={["/monitoring?view=boundaries"]}>
        <Routes>
          <Route
            path="/monitoring"
            element={(
              <FieldMapWorkbench
                feature={v2}
                allFeatures={[v2, v1]}
                groupMembers={[v2, v1]}
                crossCaseOverlaps={[]}
                compareTargetId={null}
                returnContext={returnContext}
                onSelectBoundary={vi.fn()}
                onChangeCompareTarget={vi.fn()}
                onClose={vi.fn()}
              />
            )}
          />
          <Route path="/reports/:reportId" element={<Probe />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getAllByText("Oct 6, 2026, 11:30 AM").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Case location is inside this plot")).toBeInTheDocument();
    expect(screen.getByText("Reused plot outline from Map 101")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Show on Monitoring Map" })).toHaveAttribute(
      "href",
      "/monitoring?view=map&report=case-1",
    );

    await user.click(screen.getByRole("link", { name: "CG-2026-0419" }));
    expect(screen.getByTestId("nav-probe")).toHaveTextContent("/reports/case-1|Field maps:/monitoring?view=boundaries");
  });

  it("displays compare deltas for area, measured damage, overlap ratio, and GPS pin check", async () => {
    const user = userEvent.setup();
    const v1 = makeFeature({ id: 101, areaSqm: 14_000, affectedAreaSqm: 2_520 });
    const v2 = makeFeature({
      id: 102,
      outlineFromSurveyId: 101,
      areaSqm: 15_200,
      affectedAreaSqm: 3_648,
      cases: [{ uuid: "case-1", referenceCode: "CG-2026-0419", link: "attached" }],
    }, squareB);
    const onChangeCompareTarget = vi.fn();

    const { rerender } = render(
      <MemoryRouter>
        <FieldMapWorkbench
          feature={v2}
          allFeatures={[v2, v1]}
          groupMembers={[v2, v1]}
          crossCaseOverlaps={[]}
          compareTargetId={null}
          onSelectBoundary={vi.fn()}
          onChangeCompareTarget={onChangeCompareTarget}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: "Compare" }));
    expect(onChangeCompareTarget).toHaveBeenCalledWith("101");

    rerender(
      <MemoryRouter>
        <FieldMapWorkbench
          feature={v2}
          allFeatures={[v2, v1]}
          groupMembers={[v2, v1]}
          crossCaseOverlaps={[]}
          compareTargetId="101"
          onSelectBoundary={vi.fn()}
          onChangeCompareTarget={onChangeCompareTarget}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    const compareCard = screen.getByRole("region", { name: "Boundary comparison" });
    expect(within(compareCard).getByText(/1\.4 ha -> 1\.52 ha \(\+0\.12 ha\)/)).toBeInTheDocument();
    expect(within(compareCard).getByText(/18% -> 24% \(\+6%\)/)).toBeInTheDocument();
    expect(within(compareCard).getByText(/% of smaller plot/)).toBeInTheDocument();
    expect(within(compareCard).getByText(/Inside selected plot/)).toBeInTheDocument();
  });

  it("confirms a waiting survey by replacing superseded same-field version while keeping separate parcels", async () => {
    const user = userEvent.setup();
    mutateAsync.mockResolvedValue({ affectedFields: [], version: 5, updatedAt: "2026-10-06T04:00:00Z" });
    const v1 = makeFeature({ id: 101 });
    const v2 = makeFeature({
      id: 102,
      outlineFromSurveyId: 101,
      cases: [{ uuid: "case-1", referenceCode: "CG-2026-0419", link: "attached" }],
    }, squareB);

    render(
      <MemoryRouter>
        <FieldMapWorkbench
          feature={v2}
          allFeatures={[v2, v1]}
          groupMembers={[v2, v1]}
          crossCaseOverlaps={[]}
          compareTargetId={null}
          onSelectBoundary={vi.fn()}
          onChangeCompareTarget={vi.fn()}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: "Confirm & replace old version" }));

    expect(mutateAsync).toHaveBeenCalledWith({
      expectedVersion: 4,
      affectedFields: [{ fieldSurveyId: 205 }, { fieldSurveyId: 102 }],
    });
    expect(await screen.findByText("Field confirmed. Earlier version replaced.")).toBeInTheDocument();
  });

  it("removes a confirmed survey from its case while preserving other parcels", async () => {
    const user = userEvent.setup();
    mutateAsync.mockResolvedValue({ affectedFields: [], version: 5, updatedAt: "2026-10-06T04:00:00Z" });
    const v1 = makeFeature({ id: 101 });

    render(
      <MemoryRouter>
        <FieldMapWorkbench
          feature={v1}
          allFeatures={[v1]}
          groupMembers={[v1]}
          crossCaseOverlaps={[]}
          compareTargetId={null}
          onSelectBoundary={vi.fn()}
          onChangeCompareTarget={vi.fn()}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: "Remove from case" }));
    expect(mutateAsync).toHaveBeenCalledWith({
      expectedVersion: 4,
      affectedFields: [{ fieldSurveyId: 205 }],
    });
    expect(await screen.findByText("Field map removed from case.")).toBeInTheDocument();
  });

  it("links an unlinked survey to a picked case via the inline case picker", async () => {
    const user = userEvent.setup();
    mutateAsync.mockResolvedValue({ affectedFields: [], version: 2, updatedAt: "2026-10-06T04:00:00Z" });
    vi.mocked(useReport).mockImplementation((uuid: string) => ({
      data: uuid === "case-2"
        ? makeReport({ uuid: "case-2", referenceCode: "CG-2026-0422", reviewVersion: 1, affectedFields: [] })
        : undefined,
      isPending: false,
      isError: false,
      refetch: refetchReport,
    }) as never);

    const unlinked = makeFeature({ id: 105, label: "North Creek", cases: [] }, distantSquare);

    render(
      <MemoryRouter>
        <FieldMapWorkbench
          feature={unlinked}
          allFeatures={[unlinked]}
          groupMembers={[unlinked]}
          crossCaseOverlaps={[]}
          compareTargetId={null}
          onSelectBoundary={vi.fn()}
          onChangeCompareTarget={vi.fn()}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: "Link to a case" }));
    await user.click(screen.getByRole("button", { name: /CG-2026-0422/ }));
    await user.click(screen.getByRole("button", { name: "Confirm link to case" }));

    expect(mutateAsync).toHaveBeenCalledWith({
      expectedVersion: 1,
      affectedFields: [{ fieldSurveyId: 105 }],
    });
  });

  it("blocks edits on 423 active review claim and offers Refresh case on 409 conflict", async () => {
    const user = userEvent.setup();
    const v1 = makeFeature({ id: 101 });
    vi.mocked(useReport).mockReturnValue({
      data: makeReport({
        reviewClaim: {
          claimedBy: { uuid: "other-rev", name: "Other Reviewer" },
          claimedAt: "2026-10-06T03:00:00Z",
          expiresAt: "2026-10-06T03:30:00Z",
          heldByMe: false,
        },
      }),
      isPending: false,
      isError: false,
      refetch: refetchReport,
    } as never);

    const { rerender } = render(
      <MemoryRouter>
        <FieldMapWorkbench
          feature={v1}
          allFeatures={[v1]}
          groupMembers={[v1]}
          crossCaseOverlaps={[]}
          compareTargetId={null}
          onSelectBoundary={vi.fn()}
          onChangeCompareTarget={vi.fn()}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText(REVIEW_LOCKED_MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove from case" })).toBeDisabled();

    // 409 conflict displays recovery button calling reportQuery.refetch().
    vi.mocked(useReport).mockReturnValue({
      data: makeReport({ reviewClaim: null }),
      isPending: false,
      isError: false,
      refetch: refetchReport,
    } as never);
    vi.mocked(useUpdateReportAffectedFields).mockReturnValue({
      mutateAsync,
      reset: resetMutation,
      isPending: false,
      isError: true,
      error: new ApiError("Conflict", { status: 409 }),
    } as never);

    rerender(
      <MemoryRouter>
        <FieldMapWorkbench
          feature={v1}
          allFeatures={[v1]}
          groupMembers={[v1]}
          crossCaseOverlaps={[]}
          compareTargetId={null}
          onSelectBoundary={vi.fn()}
          onChangeCompareTarget={vi.fn()}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("This case changed while the field map was being saved");
    await user.click(screen.getByRole("button", { name: "Refresh case" }));
    expect(resetMutation).toHaveBeenCalled();
    expect(refetchReport).toHaveBeenCalled();
  });

  it("distinguishes unmeasured plot-only maps from confirmed zero and preserves 40 m² and <0.01% precision", () => {
    const plotOnly = makeFeature({
      id: 101,
      areaSqm: 12_000,
      affectedAreaSqm: 0,
      affectedAreaMeasurement: "not_measured",
    });
    const { rerender } = render(
      <MemoryRouter>
        <FieldMapWorkbench
          feature={plotOnly}
          allFeatures={[plotOnly]}
          groupMembers={[plotOnly]}
          crossCaseOverlaps={[]}
          compareTargetId={null}
          onSelectBoundary={vi.fn()}
          onChangeCompareTarget={vi.fn()}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    const panel = screen.getByRole("complementary", { name: "Lot 7" });
    expect(within(panel).getByText("1.2 ha")).toBeInTheDocument();
    expect(within(panel).getByText("Not measured")).toBeInTheDocument();
    expect(within(panel).queryByText("0%")).not.toBeInTheDocument();
    expect(within(panel).queryByText("0 ha")).not.toBeInTheDocument();

    const confirmedZero = makeFeature({
      id: 101,
      areaSqm: 12_000,
      affectedAreaSqm: 0,
      affectedAreaMeasurement: "measured",
    });
    rerender(
      <MemoryRouter>
        <FieldMapWorkbench
          feature={confirmedZero}
          allFeatures={[confirmedZero]}
          groupMembers={[confirmedZero]}
          crossCaseOverlaps={[]}
          compareTargetId={null}
          onSelectBoundary={vi.fn()}
          onChangeCompareTarget={vi.fn()}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(within(panel).getByText("0 ha (none found) · 0%")).toBeInTheDocument();

    const smallPatch = makeFeature({
      id: 101,
      areaSqm: 100_000,
      affectedAreaSqm: 40,
      affectedAreaMeasurement: "measured",
    });
    rerender(
      <MemoryRouter>
        <FieldMapWorkbench
          feature={smallPatch}
          allFeatures={[smallPatch]}
          groupMembers={[smallPatch]}
          crossCaseOverlaps={[]}
          compareTargetId={null}
          onSelectBoundary={vi.fn()}
          onChangeCompareTarget={vi.fn()}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(within(panel).getByText("0.004 ha")).toBeInTheDocument();
    expect(within(panel).getByText("0.04%")).toBeInTheDocument();

    const tinyPatch = makeFeature({
      id: 101,
      areaSqm: 100_000,
      affectedAreaSqm: 1,
      affectedAreaMeasurement: "measured",
    });
    rerender(
      <MemoryRouter>
        <FieldMapWorkbench
          feature={tinyPatch}
          allFeatures={[tinyPatch]}
          groupMembers={[tinyPatch]}
          crossCaseOverlaps={[]}
          compareTargetId={null}
          onSelectBoundary={vi.fn()}
          onChangeCompareTarget={vi.fn()}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(within(panel).getByText("<0.01%")).toBeInTheDocument();

    const standard = makeFeature({
      id: 101,
      areaSqm: 12_000,
      affectedAreaSqm: 3_000,
      affectedAreaMeasurement: "measured",
    });
    rerender(
      <MemoryRouter>
        <FieldMapWorkbench
          feature={standard}
          allFeatures={[standard]}
          groupMembers={[standard]}
          crossCaseOverlaps={[]}
          compareTargetId={null}
          onSelectBoundary={vi.fn()}
          onChangeCompareTarget={vi.fn()}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(within(panel).getByText("1.2 ha")).toBeInTheDocument();
    expect(within(panel).getByText("0.3 ha")).toBeInTheDocument();
    expect(within(panel).getByText("25%")).toBeInTheDocument();
  });

  it("switches versions via survey history pills newest-first", async () => {
    const user = userEvent.setup();
    const oldest = makeFeature({ id: 101, label: "Oldest Plot", capturedAt: "2026-09-20T01:00:00Z" });
    const middle = makeFeature({ id: 102, label: null, capturedAt: "2026-10-04T02:30:00Z", cases: [] });
    const newest = makeFeature({
      id: 103,
      label: "Newer Plot",
      capturedAt: "2026-10-06T03:00:00Z",
      cases: [{ uuid: "case-1", referenceCode: "CG-2026-0419", link: "attached" }],
    });
    const onSelectBoundary = vi.fn();

    render(
      <MemoryRouter>
        <FieldMapWorkbench
          feature={newest}
          allFeatures={[oldest, middle, newest]}
          groupMembers={[oldest, middle, newest]}
          crossCaseOverlaps={[]}
          compareTargetId={null}
          onSelectBoundary={onSelectBoundary}
          onChangeCompareTarget={vi.fn()}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    const history = screen.getByRole("group", { name: "Survey history" });
    expect(within(history).getByText("3 surveys (newest first)")).toBeInTheDocument();
    const pills = within(history).getAllByRole("button");
    expect(pills).toHaveLength(3);
    expect(pills[0]).toHaveTextContent("Newer Plot");
    expect(pills[0]).toHaveTextContent("Latest");
    expect(pills[1]).toHaveTextContent("Map 102");
    expect(pills[2]).toHaveTextContent("Oldest Plot");

    await user.click(pills[2]);
    expect(onSelectBoundary).toHaveBeenCalledWith("101");
  });

  it("handles cross-case overlap Compare and Inspect actions, offline state, 423 mutation errors, and case-load failures", async () => {
    const user = userEvent.setup();
    const plotA = makeFeature({ id: 101, label: "Lot 7" });
    const plotB = makeFeature({
      id: 103,
      label: "South Strip",
      cases: [{ uuid: "case-2", referenceCode: "CG-2026-0420", link: "confirmed" }],
    }, squareB);
    const onSelectBoundary = vi.fn();
    const onChangeCompareTarget = vi.fn();

    vi.mocked(useOnlineStatus).mockReturnValue(false);
    vi.mocked(useUpdateReportAffectedFields).mockReturnValue({
      mutateAsync,
      reset: resetMutation,
      isPending: false,
      isError: true,
      error: new ApiError("Locked", { status: 423 }),
    } as never);

    const { rerender } = render(
      <MemoryRouter>
        <FieldMapWorkbench
          feature={plotA}
          allFeatures={[plotA, plotB]}
          groupMembers={[plotA]}
          crossCaseOverlaps={[{ first: plotA, second: plotB, ratioOfSmaller: 0.35, intersectionRings: [] }]}
          compareTargetId={null}
          onSelectBoundary={onSelectBoundary}
          onChangeCompareTarget={onChangeCompareTarget}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Cross-case overlap detected")).toBeInTheDocument();
    expect(screen.getByText(/South Strip \(CG-2026-0420\) · 35% overlap/)).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Compare" })[0]);
    expect(onChangeCompareTarget).toHaveBeenCalledWith("103");
    await user.click(screen.getByRole("button", { name: "Inspect" }));
    expect(onSelectBoundary).toHaveBeenCalledWith("103");

    expect(screen.getByText("You are offline. Reconnect to save field map changes.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove from case" })).toBeDisabled();
    expect(screen.getByText(REVIEW_LOCKED_MESSAGE)).toBeInTheDocument();

    // Case-load error surfaces retry control instead of silently disabling buttons.
    vi.mocked(useOnlineStatus).mockReturnValue(true);
    vi.mocked(useUpdateReportAffectedFields).mockReturnValue({
      mutateAsync,
      reset: resetMutation,
      isPending: false,
      isError: false,
      error: null,
    } as never);
    vi.mocked(useReport).mockReturnValue({
      data: undefined,
      isPending: false,
      isError: true,
      refetch: refetchReport,
    } as never);

    rerender(
      <MemoryRouter>
        <FieldMapWorkbench
          feature={plotA}
          allFeatures={[plotA]}
          groupMembers={[plotA]}
          crossCaseOverlaps={[]}
          compareTargetId={null}
          onSelectBoundary={onSelectBoundary}
          onChangeCompareTarget={onChangeCompareTarget}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Case details could not be loaded right now.");
    await user.click(screen.getByRole("button", { name: "Retry case" }));
    expect(refetchReport).toHaveBeenCalled();

    // Missing reviewVersion shows explicit refresh notice.
    vi.mocked(useReport).mockReturnValue({
      data: makeReport({ reviewVersion: undefined }),
      isPending: false,
      isError: false,
      refetch: refetchReport,
    } as never);
    rerender(
      <MemoryRouter>
        <FieldMapWorkbench
          feature={plotA}
          allFeatures={[plotA]}
          groupMembers={[plotA]}
          crossCaseOverlaps={[]}
          compareTargetId={null}
          onSelectBoundary={onSelectBoundary}
          onChangeCompareTarget={onChangeCompareTarget}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Refresh this case before changing its field map.");
  });
});
