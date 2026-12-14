import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mapReportDetail } from "../data/api/mappers/report.mapper";
import { reportDetailResponseSchema } from "../data/api/schemas/report.schema";
import type { DiseaseReport, ReportDetailRequest } from "../domain/report.types";
import { reportDetailDto } from "../test/fixtures";
import { useFieldSurveys } from "../hooks/fieldSurveys";
import {
  useAdvisories,
  useLinkDuplicateReport,
  usePossibleRecentMatches,
  useReports,
  useUnlinkDuplicateReport,
  useReport,
  useUpdateReportReview,
  useUpdateReportAffectedFields,
} from "../hooks/useReports";
import { CaseReviewPage } from "./CaseReviewPage";

vi.mock("../hooks/useReviewClaim", () => ({
  useReviewClaim: () => ({ refused: false, takeOver: () => Promise.resolve(), release: () => Promise.resolve() }),
}));
vi.mock("../hooks/useReports", () => ({
  useAdvisories: vi.fn(),
  useCreateAdvisory: vi.fn(() => ({ mutateAsync: vi.fn() })),
  useUpdateAdvisory: vi.fn(() => ({ mutateAsync: vi.fn() })),
  useDeleteAdvisory: vi.fn(() => ({ mutateAsync: vi.fn() })),
  useAddAerialAnalysis: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  useRemoveAerialAnalysis: vi.fn(() => ({ mutate: vi.fn(), isPending: false, isError: false })),
  useRestoreAerialAnalysis: vi.fn(() => ({ mutate: vi.fn(), isPending: false, isError: false })),
  useAerialMask: vi.fn(() => ({ data: undefined, isPending: false, isError: false })),
  useLinkDuplicateReport: vi.fn(),
  usePossibleRecentMatches: vi.fn(),
  useReports: vi.fn(),
  useUnlinkDuplicateReport: vi.fn(),
  useOpenCase: vi.fn(() => ({ mutate: vi.fn() })),
  useReport: vi.fn(),
  useUpdateReportReview: vi.fn(),
  useUpdateReportAffectedFields: vi.fn(),
  useFarmerSuggestions: vi.fn(() => ({ data: [], isPending: false })),
  useFarmerSearch: vi.fn(() => ({ data: [], isPending: false, isError: false })),
  useLinkFarmer: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  useUnlinkFarmer: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  useCreateDetailRequest: vi.fn(() => ({ mutateAsync: vi.fn(), reset: vi.fn(), isPending: false, isError: false })),
  useWithdrawDetailRequest: vi.fn(() => ({ mutate: vi.fn(), isPending: false, isError: false })),
}));

vi.mock("../hooks/fieldSurveys", () => ({ useFieldSurveys: vi.fn() }));

vi.mock("../hooks/useFieldReporters", () => ({
  useFieldReporters: vi.fn(() => ({ data: [], isError: false })),
}));

const baseReport = mapReportDetail(
  reportDetailResponseSchema.parse({ data: reportDetailDto }).data,
);

function queryResult(reportData = baseReport) {
  return {
    data: reportData,
    error: null,
    isError: false,
    isPending: false,
    isRefetchError: false,
    isSuccess: true,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useReport>;
}

function renderPage(reportData = baseReport) {
  vi.mocked(useReport).mockReturnValue(queryResult(reportData));
  const result = render(
    <MemoryRouter initialEntries={[`/reports/${reportData.uuid}`]}>
      <Routes>
        <Route path="/reports/:reportId" element={<CaseReviewPage />} />
      </Routes>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("tab", { name: /Details & Planter/ }));
  return result;
}

function mockAffectedFieldHooks() {
  vi.mocked(useFieldSurveys).mockReturnValue({
    data: { type: "FeatureCollection", features: [], metadata: { totalCount: 0, returnedCount: 0, limit: 250, truncated: false } },
    error: null, isError: false, isPending: false, isFetching: false, isRefetchError: false, refetch: vi.fn(),
  } as unknown as ReturnType<typeof useFieldSurveys>);
  vi.mocked(useUpdateReportAffectedFields).mockReturnValue({
    error: null, isError: false, isPending: false, mutateAsync: vi.fn(), reset: vi.fn(),
  } as unknown as ReturnType<typeof useUpdateReportAffectedFields>);
}


const openRequest: ReportDetailRequest = {
  uuid: "r1", fields: ["crop_age", "sugarcane_variety"], message: null, status: "open", answers: {}, ignoredFields: [],
  requestedBy: { uuid: "u", name: "Ana" }, answeredBy: null, requestedAt: "2026-11-28T06:14:00Z", answeredAt: null, closedAt: null,
};
const missing = { ...baseReport, cropAge: undefined, sugarcaneVariety: undefined } as DiseaseReport;

describe("Detail requests in the Crop group", () => {
  beforeEach(() => {
    mockAffectedFieldHooks();
    vi.mocked(useAdvisories).mockReturnValue({ data: [], isError: false } as unknown as ReturnType<typeof useAdvisories>);
    vi.mocked(usePossibleRecentMatches).mockReturnValue({
      data: { matches: [], message: "", possibleMatch: false, canSubmit: true }, isPending: false, isError: false,
    } as unknown as ReturnType<typeof usePossibleRecentMatches>);
    vi.mocked(useReports).mockReturnValue({ data: { reports: [], meta: { currentPage: 1, from: null, lastPage: 1, perPage: 8, to: null, total: 0 } }, error: null, isError: false, isPending: false, isFetching: false } as unknown as ReturnType<typeof useReports>);
    vi.mocked(useLinkDuplicateReport).mockReturnValue({ mutateAsync: vi.fn(), reset: vi.fn() } as unknown as ReturnType<typeof useLinkDuplicateReport>);
    vi.mocked(useUnlinkDuplicateReport).mockReturnValue({ mutateAsync: vi.fn(), reset: vi.fn() } as unknown as ReturnType<typeof useUnlinkDuplicateReport>);
    vi.mocked(useUpdateReportReview).mockReturnValue({ mutateAsync: vi.fn(), reset: vi.fn() } as unknown as ReturnType<typeof useUpdateReportReview>);
  });

  const crop = () => screen.getByRole("region", { name: "Crop" });

  it("offers Ask reporter when a field is missing and opens the modal", async () => {
    renderPage(missing);
    await userEvent.click(within(crop()).getByRole("button", { name: "Ask reporter" }));
    expect(screen.getByRole("dialog", { name: /for missing details/ })).toBeInTheDocument();
  });

  it("hides Ask reporter on an office-made case and on an unrecognised role", () => {
    const { unmount } = renderPage({ ...missing, submitterRole: "reviewer" });
    expect(screen.queryByRole("button", { name: "Ask reporter" })).not.toBeInTheDocument();
    unmount();
    renderPage({ ...missing, submitterRole: "unknown" });
    expect(screen.queryByRole("button", { name: "Ask reporter" })).not.toBeInTheDocument();
  });

  it("hides Ask reporter when nothing is missing", () => {
    renderPage(baseReport);
    expect(screen.queryByRole("button", { name: "Ask reporter" })).not.toBeInTheDocument();
  });

  it("hides Ask reporter on a closed case", () => {
    renderPage({ ...missing, lifecycle: { ...missing.lifecycle!, caseState: "closed" } });
    expect(screen.queryByRole("button", { name: "Ask reporter" })).not.toBeInTheDocument();
  });

  it("shows the waiting state instead of Ask reporter while a request is open", () => {
    renderPage({ ...missing, detailRequests: [openRequest] });
    expect(screen.queryByRole("button", { name: "Ask reporter" })).not.toBeInTheDocument();
    expect(within(crop()).getByText("Waiting for reporter")).toBeInTheDocument();
    expect(within(crop()).getByRole("button", { name: "Withdraw request" })).toBeInTheDocument();
  });

  it("renders an open request on a closed case as closed", () => {
    renderPage({ ...missing, lifecycle: { ...missing.lifecycle!, caseState: "closed" }, detailRequests: [openRequest] });
    expect(screen.queryByText("Waiting for reporter")).not.toBeInTheDocument();
  });

  it("shows no chip for a withdrawn request", () => {
    renderPage({ ...missing, detailRequests: [{ ...openRequest, status: "withdrawn", closedAt: "2026-11-28T07:00:00Z" }] });
    expect(screen.queryByText("Waiting for reporter")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ask reporter" })).toBeInTheDocument();
  });

  it("labels reporter answers, unknown answers and kept office corrections", () => {
    const answered: ReportDetailRequest = {
      ...openRequest, status: "answered", answeredAt: "2026-11-29T01:02:00Z",
      fields: ["crop_age", "sugarcane_variety", "cane_class"],
      answers: { crop_age: { value: "7 months" }, sugarcane_variety: { unknown: true }, cane_class: { value: "Class B" } },
      ignoredFields: ["cane_class"],
    };
    renderPage({ ...baseReport, cropAge: "7 months", sugarcaneVariety: undefined, caneClass: "Class A", detailRequests: [answered] });
    expect(within(crop()).getByText(/Added by reporter · .*9:02 AM/)).toBeInTheDocument();
    expect(within(crop()).getByText(/Planter doesn't know · .*9:02 AM/)).toBeInTheDocument();
    expect(within(crop()).getByText("Kept office correction")).toBeInTheDocument();
  });

  it("renders detail_request history entries and a Details filter", async () => {
    const history = {
      available: true,
      sources: { reviewEvents: true, corrections: true, assignments: true, consults: true },
      entries: [
        { id: "details-received-r1", type: "detail_request" as const, typeLabel: "Details received", timestamp: "2026-11-29T01:02:00Z", actor: "Juan", fields: [{ label: "Crop age", value: "7 months" }] },
        { id: "details-requested-r1", type: "detail_request" as const, typeLabel: "Details requested", timestamp: "2026-11-28T06:14:00Z", actor: "Ana", fields: [{ label: "Details", value: "Crop age" }] },
      ],
    };
    renderPage({ ...baseReport, caseHistory: history });
    await userEvent.click(screen.getByRole("tab", { name: /History/ }));
    await userEvent.click(screen.getByRole("button", { name: "Details (2)" }));
    expect(screen.getByText("Details received")).toBeInTheDocument();
    expect(screen.getByText("Details requested")).toBeInTheDocument();
  });
});
