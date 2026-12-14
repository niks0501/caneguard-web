import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mapReportDetail } from "../data/api/mappers/report.mapper";
import { reportDetailResponseSchema } from "../data/api/schemas/report.schema";
import { reportDetailDto } from "../test/fixtures";
import { useFieldReporters } from "../hooks/useFieldReporters";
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
  return render(
    <MemoryRouter initialEntries={[`/reports/${reportData.uuid}`]}>
      <Routes>
        <Route path="/reports/:reportId" element={<CaseReviewPage />} />
      </Routes>
    </MemoryRouter>,
  );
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

describe("Evidence declutter density rules (Phase 1 / A1-A8)", () => {
  beforeEach(() => {
    mockAffectedFieldHooks();
    vi.mocked(useAdvisories).mockReturnValue({ data: [], isError: false } as unknown as ReturnType<typeof useAdvisories>);
    vi.mocked(useFieldReporters).mockReturnValue({ data: [], isError: false } as unknown as ReturnType<typeof useFieldReporters>);
    vi.mocked(usePossibleRecentMatches).mockReturnValue({
      data: { matches: [], message: "", possibleMatch: false, canSubmit: true },
      isPending: false,
      isError: false,
    } as unknown as ReturnType<typeof usePossibleRecentMatches>);
    vi.mocked(useReports).mockReturnValue({ data: { reports: [], meta: { currentPage: 1, from: null, lastPage: 1, perPage: 8, to: null, total: 0 } }, error: null, isError: false, isPending: false, isFetching: false } as unknown as ReturnType<typeof useReports>);
    vi.mocked(useLinkDuplicateReport).mockReturnValue({ mutateAsync: vi.fn(), reset: vi.fn() } as unknown as ReturnType<typeof useLinkDuplicateReport>);
    vi.mocked(useUnlinkDuplicateReport).mockReturnValue({ mutateAsync: vi.fn(), reset: vi.fn() } as unknown as ReturnType<typeof useUnlinkDuplicateReport>);
    vi.mocked(useUpdateReportReview).mockReturnValue({ mutateAsync: vi.fn(), reset: vi.fn() } as unknown as ReturnType<typeof useUpdateReportReview>);
  });

  it("asserts that a report whose reporterObservationText exceeds 3 lines renders a Show full text control and full text is in DOM before and after toggle", async () => {
    const user = userEvent.setup({ delay: null });
    const longObservation =
      "First sentence is clearly stated and fully visible. Second sentence provides extended narrative explaining the symptom spread. Third sentence details that the farmer observed this over multiple cane rows and requested an inspection.";
    const reportWithLongText = {
      ...baseReport,
      reporterObservationText: longObservation,
    };

    renderPage(reportWithLongText);

    // Assert full text is present in the DOM before toggle
    expect(screen.getByText(longObservation)).toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: /Show full text/ });
    expect(toggle).toBeInTheDocument();

    // Click toggle to expand
    await user.click(toggle);

    // Assert toggle text switched to Show less and full text remains in DOM
    expect(screen.getByRole("button", { name: "Show less" })).toBeInTheDocument();
    expect(screen.getByText(longObservation)).toBeInTheDocument();
  });

  it("asserts that reporterObservationText of 'Not provided' never renders a clamp toggle", () => {
    const reportWithoutObservation = {
      ...baseReport,
      reporterObservationText: null,
    };

    renderPage(reportWithoutObservation);

    expect(screen.getAllByText("Not provided").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /Show full text/ })).not.toBeInTheDocument();
  });

  // Proposal (P11): proves empty case metadata folds into one "Not provided" line while filled fields keep their own cell.
  it("folds empty case metadata into one Not provided line", () => {
    renderPage({
      ...baseReport,
      cropAge: "6 months",
      sugarcaneVariety: undefined,
      caneClass: undefined,
      affectedAreaHectares: undefined,
      affectedAreaMeasurement: undefined,
      affectedPortionPercent: undefined,
      affectedPortionMeasurement: undefined,
    } as typeof baseReport);

    fireEvent.click(screen.getByRole("tab", { name: /Details & Planter/ }));
    const crop = screen.getByRole("region", { name: "Crop" });
    expect(within(crop).getByText("Crop age")).toBeInTheDocument();
    expect(within(crop).queryByText("Cane class")).not.toBeInTheDocument();
    expect(within(crop).queryByText("Sugarcane variety")).not.toBeInTheDocument();
    expect(within(crop).getByText("Not provided: variety, cane class")).toBeInTheDocument();

    // Each group folds only its own empty fields.
    const damage = screen.getByRole("region", { name: "Damage" });
    expect(within(damage).getByText("Not provided: affected area, affected portion")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Place" })).queryByText(/^Not provided/)).not.toBeInTheDocument();
    expect(within(crop).queryByText(/affected/)).not.toBeInTheDocument();
  });

  it("shows the Possible Condition with a decision-support disclaimer and no prominent confidence", () => {
    renderPage();

    const possibleCondition = screen.getByRole("region", { name: "Possible Condition" });
    expect(possibleCondition).toBeVisible();
    expect(within(possibleCondition).getByText(/From on-device AI model\./)).toBeInTheDocument();
    expect(screen.queryByText("Technical Evidence")).not.toBeInTheDocument();
    expect(within(possibleCondition).queryByText("93%")).not.toBeInTheDocument();
    expect(screen.getByText("93%")).not.toBeVisible();
  });

  it("keeps the Possible Condition visible with its badge", () => {
    renderPage();

    const possibleCondition = screen.getByRole("region", { name: "Possible Condition" });
    expect(possibleCondition).toBeVisible();
    expect(possibleCondition).toHaveTextContent("Rust");
  });

  it("groups field facts into Place, Farm, Crop and Damage with field notes after them", () => {
    renderPage({
      ...baseReport,
      farmerOrFarmOwnerName: "Juan Dela Cruz",
      farmReference: undefined,
      fieldNotes: "Leaves yellowing near the canal.",
    } as typeof baseReport);

    expect(screen.getByRole("region", { name: "Evidence Summary" })).toHaveTextContent("PlanterJuan Dela Cruz");
    fireEvent.click(screen.getByRole("tab", { name: /Details & Planter/ }));
    const evidence = screen.getByRole("region", { name: "Details and planter" });
    const groups = ["Place", "Farm", "Crop", "Damage"].map((name) => within(evidence).getByRole("region", { name }));
    groups.forEach((group, index) => {
      if (index > 0) expect(groups[index - 1].compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
    expect(within(groups[1]).getByText("Not provided: farm reference")).toBeInTheDocument();
    expect(within(groups[3]).getByText(/12.5 ha/)).toBeInTheDocument();

    const notes = within(evidence).getByRole("region", { name: "Field notes" });
    expect(notes).toHaveTextContent("Leaves yellowing near the canal.");
    expect(groups[3].compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Promoted facts are no longer inside the collapsed Record details.
    const record = screen.getByText("Record details").closest("details")!;
    expect(within(record).queryByText("Planter or farm reference")).not.toBeInTheDocument();
    expect(within(record).queryByText("Field notes")).not.toBeInTheDocument();
    expect(within(record).queryByText("Reporter")).not.toBeInTheDocument();
    expect(within(record).getByText("AI confidence")).toBeInTheDocument();
  });
});

describe("Evidence declutter bottom unification (Phase 4 / C1-C6)", () => {
  beforeEach(() => {
    mockAffectedFieldHooks();
    vi.mocked(useAdvisories).mockReturnValue({ data: [], isError: false } as unknown as ReturnType<typeof useAdvisories>);
    vi.mocked(useFieldReporters).mockReturnValue({ data: [], isError: false } as unknown as ReturnType<typeof useFieldReporters>);
    vi.mocked(usePossibleRecentMatches).mockReturnValue({
      data: { matches: [], message: "", possibleMatch: false, canSubmit: true },
      isPending: false,
      isError: false,
    } as unknown as ReturnType<typeof usePossibleRecentMatches>);
    vi.mocked(useLinkDuplicateReport).mockReturnValue({ mutateAsync: vi.fn(), reset: vi.fn() } as unknown as ReturnType<typeof useLinkDuplicateReport>);
    vi.mocked(useUnlinkDuplicateReport).mockReturnValue({ mutateAsync: vi.fn(), reset: vi.fn() } as unknown as ReturnType<typeof useUnlinkDuplicateReport>);
    vi.mocked(useUpdateReportReview).mockReturnValue({ mutateAsync: vi.fn(), reset: vi.fn() } as unknown as ReturnType<typeof useUpdateReportReview>);
  });

  it("exposes the case history filter as a pressed-state button group, not a tablist", async () => {
    const user = userEvent.setup({ delay: null });
    renderPage();

    await user.click(screen.getByRole("tab", { name: /History/ }));
    expect(screen.getAllByRole("tablist")).toHaveLength(1);
    const group = screen.getByRole("group", { name: "Filter case history" });
    expect(within(group).queryByRole("tab")).toBeNull();
    const all = within(group).getByRole("button", { name: /^All \(/ });
    const review = within(group).getByRole("button", { name: /^Review \(/ });
    expect(all).toHaveAttribute("aria-pressed", "true");
    expect(review).toHaveAttribute("aria-pressed", "false");

    await user.click(review);

    expect(review).toHaveAttribute("aria-pressed", "true");
    expect(all).toHaveAttribute("aria-pressed", "false");
  });

  it("filters the history list with the pressed chip and restores it with All", async () => {
    const user = userEvent.setup({ delay: null });
    const report = {
      ...baseReport,
      caseHistory: {
        available: true,
        sources: { reviewEvents: true, corrections: true, assignments: true, consults: true },
        entries: [
          {
            id: "review-1",
            type: "review" as const,
            typeLabel: "Review",
            timestamp: "2026-09-03T02:00:00Z",
            actor: "Reviewer Alvarez",
            fields: [{ label: "Case state", value: "Under review" }],
            notes: null,
          },
          {
            id: "correction-1",
            type: "correction" as const,
            typeLabel: "Correction",
            timestamp: "2026-09-04T02:00:00Z",
            actor: "Clerk Bautista",
            fields: [{ label: "Field", value: "barangay" }],
            notes: null,
          },
        ],
      },
    };
    renderPage(report);

    await user.click(screen.getByRole("tab", { name: /History/ }));
    const group = screen.getByRole("group", { name: "Filter case history" });
    expect(screen.getByText("Reviewer Alvarez")).toBeInTheDocument();
    expect(screen.getByText("Clerk Bautista")).toBeInTheDocument();

    await user.click(within(group).getByRole("button", { name: /^Correction \(/ }));

    expect(screen.getByText("Clerk Bautista")).toBeInTheDocument();
    expect(screen.queryByText("Reviewer Alvarez")).not.toBeInTheDocument();

    await user.click(within(group).getByRole("button", { name: /^All \(/ }));

    expect(screen.getByText("Reviewer Alvarez")).toBeInTheDocument();
    expect(screen.getByText("Clerk Bautista")).toBeInTheDocument();
  });

  it("retires the two-column split and reads evidence first: status, photo, condition, field report, office decision, history", () => {
    // The strip renders only when something needs a look, so give the case a caution.
    renderPage({ ...baseReport, locationSource: "unavailable" } as typeof baseReport);

    expect(document.querySelector(".review-layout")).toBeNull();
    expect(document.querySelector(".review-sidebar")).toBeNull();
    expect(document.querySelector(".review-main")).toBeNull();

    const flow = document.querySelector(".review-single-column");
    expect(flow).toBeInTheDocument();

    const chips = screen.getByRole("region", { name: "Case cautions" });
    const photo = screen.getByRole("heading", { name: "Submitted photo" });
    const condition = screen.getByRole("heading", { name: "Possible Condition" });
    const fieldReport = screen.getByRole("heading", { name: "Observed symptoms" });
    const decision = screen.getByRole("heading", { name: "Choose Action" });
    const historyTab = screen.getByRole("tab", { name: /History/ });

    for (const heading of [photo, condition, fieldReport, decision]) {
      expect(flow!.contains(heading)).toBe(true);
    }
    // Reading order in the DOM matches visual order, and the decision comes
    // after the submitted evidence the reviewer has to acknowledge first.
    expect(chips.compareDocumentPosition(photo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(photo.compareDocumentPosition(condition) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(condition.compareDocumentPosition(fieldReport) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(fieldReport.compareDocumentPosition(decision) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // History is now an evidence tab beside the photo, ahead of the decision column.
    expect(historyTab.compareDocumentPosition(decision) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("lays evidence out as Photo, Aerial, Field map and History tabs with count badges", async () => {
    const user = userEvent.setup({ delay: null });
    renderPage({ ...baseReport, aerialAnalyses: [] });

    const tabs = screen.getAllByRole("tab").map((tab) => tab.textContent);
    expect(tabs.slice(0, 4)).toEqual(["Evidence1", "Details & Planter0", "Aerial0", "Field map0"]);
    expect(tabs[4]).toMatch(/^History\d+$/);
    expect(screen.getByRole("tab", { name: /^Evidence/ })).toHaveAttribute("aria-selected", "true");
    const photoPanel = screen.getByRole("tabpanel", { name: /^Evidence/ });
    expect(within(photoPanel).getByRole("heading", { name: "Submitted photo" })).toBeInTheDocument();
    expect(within(photoPanel).getByText(/Decision support, not a diagnosis/)).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /Field map/ }));
    expect(screen.getByRole("tabpanel", { name: /Field map/ })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Submitted photo" })).toBeNull();
  });

  it("shows zero history counts when the history source is unavailable", async () => {
    const user = userEvent.setup({ delay: null });
    const report = {
      ...baseReport,
      caseHistory: {
        available: false,
        sources: { reviewEvents: true, corrections: false, assignments: false, consults: false },
        entries: [
          {
            id: "review-hidden",
            type: "review" as const,
            typeLabel: "Review",
            timestamp: "2026-09-03T02:00:00Z",
            actor: "Reviewer Hidden",
            fields: [],
            notes: null,
          },
        ],
      },
    };
    renderPage(report);

    expect(screen.getByRole("tab", { name: /History/ })).toHaveTextContent("History0");
    await user.click(screen.getByRole("tab", { name: /History/ }));
    expect(screen.getByRole("button", { name: "All (0)" })).toBeInTheDocument();
    expect(screen.queryByText("Reviewer Hidden")).toBeNull();
    expect(screen.getByText("Case history is not available for this older record.")).toBeVisible();
  });

  it("hides the Aerial tab when the server feature is off", async () => {
    const user = userEvent.setup({ delay: null });
    renderPage({ ...baseReport, aerialAnalyses: undefined });

    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual(["Evidence1", "Details & Planter0", "Field map0", expect.stringMatching(/^History\d+$/)]);
    expect(screen.queryByRole("tab", { name: /Aerial/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /^Evidence/ }));
    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(screen.getByRole("tab", { name: /Field map/ })).toHaveAttribute("aria-selected", "true");
  });

  it("moves selection back to Photo when a refresh turns Aerial off", async () => {
    const user = userEvent.setup({ delay: null });
    const reportWithAerial = { ...baseReport, aerialAnalyses: [] };
    const view = renderPage(reportWithAerial);

    await user.click(screen.getByRole("tab", { name: /Aerial/ }));
    expect(screen.getByRole("tab", { name: /Aerial/ })).toHaveAttribute("aria-selected", "true");

    const refreshedReport = { ...baseReport, aerialAnalyses: undefined };
    vi.mocked(useReport).mockReturnValue(queryResult(refreshedReport));
    view.rerender(
      <MemoryRouter initialEntries={[`/reports/${refreshedReport.uuid}`]}>
        <Routes>
          <Route path="/reports/:reportId" element={<CaseReviewPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const photoTab = screen.getByRole("tab", { name: /^Evidence/ });
    expect(screen.queryByRole("tab", { name: /Aerial/ })).not.toBeInTheDocument();
    expect(photoTab).toHaveAttribute("aria-selected", "true");
    expect(photoTab).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("tabpanel", { name: /^Evidence/ })).toBeVisible();

    await user.click(photoTab);
    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(screen.getByRole("tab", { name: /Field map/ })).toHaveAttribute("aria-selected", "true");
  });

  it("shows pending inspector attachments in the Field map tab", async () => {
    const user = userEvent.setup({ delay: null });
    renderPage({
      ...baseReport,
      affectedFields: [],
      inspectorAttachment: { clientUuid: "mobile-client", arrived: false, confirmed: false, boundary: null },
    });

    await user.click(screen.getByRole("tab", { name: /Field map/ }));
    expect(screen.getByRole("heading", { name: "Field measurement" })).toBeVisible();
    expect(screen.getByText(/still on their phone/)).toBeVisible();
    expect(screen.queryByText("No field map yet")).toBeNull();
  });

  it("collapses empty boundary tools to one line and opens Aerial directly in one click", async () => {
    const user = userEvent.setup({ delay: null });
    renderPage({ ...baseReport, affectedFields: [], aerialAnalyses: [] });

    await user.click(screen.getByRole("tab", { name: /Field map/ }));
    expect(screen.getByText("No field map yet")).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Field measurement" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Link one" }));
    expect(screen.getByRole("heading", { name: "Field measurement" })).toBeVisible();

    await user.click(screen.getByRole("tab", { name: /Aerial/ }));
    expect(screen.getByRole("heading", { name: "Aerial check" })).toBeVisible();
    expect(screen.queryByText("No aerial photo yet")).toBeNull();
  });

});
