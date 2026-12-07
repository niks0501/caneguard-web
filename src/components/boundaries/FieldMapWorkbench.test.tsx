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
});
