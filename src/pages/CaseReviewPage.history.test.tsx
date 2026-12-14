import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/ApiError";
import { mapReportDetail } from "../data/api/mappers/report.mapper";
import { reportDetailResponseSchema } from "../data/api/schemas/report.schema";
import {
  reportDetailDto,
  } from "../test/fixtures";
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

import { useReviewClaim } from "../hooks/useReviewClaim";
vi.mock("../hooks/useReviewClaim", () => ({ useReviewClaim: vi.fn() }));
vi.mock("../hooks/useReports", () => ({
  useAdvisories: vi.fn(),
  useCreateAdvisory: vi.fn(() => ({ mutateAsync: vi.fn() })),
  useUpdateAdvisory: vi.fn(() => ({ mutateAsync: vi.fn() })),
  useDeleteAdvisory: vi.fn(() => ({ mutateAsync: vi.fn() })),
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
vi.mock("../hooks/useFieldReporters", () => ({
  useFieldReporters: vi.fn(() => ({ data: [], isError: false })),
}));
vi.mock("../hooks/fieldSurveys", () => ({ useFieldSurveys: vi.fn() }));

const report = mapReportDetail(
  reportDetailResponseSchema.parse({ data: reportDetailDto }).data,
);

function queryResult(overrides: Record<string, unknown> = {}) {
  return {
    data: report,
    error: null,
    isError: false,
    isPending: false,
    isRefetchError: false,
    isSuccess: true,
    refetch: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useReport>;
}

function mutationResult(overrides: Record<string, unknown> = {}) {
  return {
    error: null,
    isError: false,
    isPending: false,
    mutateAsync: vi.fn().mockResolvedValue(report),
    reset: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useUpdateReportReview>;
}

function duplicateMutationResult(overrides: Record<string, unknown> = {}) {
  return mutationResult(overrides) as unknown as ReturnType<typeof useLinkDuplicateReport>;
}

function duplicateUnlinkMutationResult(overrides: Record<string, unknown> = {}) {
  return mutationResult(overrides) as unknown as ReturnType<typeof useUnlinkDuplicateReport>;
}

function reportsListResult(
  reportsList: Array<Record<string, unknown>> = [],
  overrides: Record<string, unknown> = {},
) {
  return {
    data: {
      reports: reportsList,
      meta: {
        currentPage: 1,
        from: reportsList.length ? 1 : null,
        lastPage: 1,
        perPage: 8,
        to: reportsList.length || null,
        total: reportsList.length,
      },
    },
    error: null,
    isError: false,
    isPending: false,
    isFetching: false,
    isSuccess: true,
    refetch: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useReports>;
}

function possibleMatchesResult(overrides: Record<string, unknown> = {}) {
  return {
    data: {
      matches: [],
      message: "No possible recent match was found for this case.",
      possibleMatch: false,
      canSubmit: true,
      assessment: "condition_and_location",
      recentWindowHours: 72,
      locationRadiusMeters: 100,
    },
    error: null,
    isError: false,
    isPending: false,
    ...overrides,
  } as unknown as ReturnType<typeof usePossibleRecentMatches>;
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={[`/reports/${report.uuid}`]}>
      <Routes>
        <Route path="/reports/:reportId" element={<CaseReviewPage />} />
        <Route path="/reports" element={<p>Returned to report queue</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const officeAdvisory = {
  uuid: "office-advisory-001", code: "ADV-OFFICE-OPS-001", title: "Document and monitor affected rows",
  content: "Mark the affected rows and record the date and visible changes.", status: "validated" as const,
};

async function chooseAdvisory(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("radio", { name: "Provide Advisory or Assistance" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Browse advisories" }));
  await user.click(screen.getByRole("radio", { name: /Document and monitor affected rows/ }));
  await user.click(within(screen.getByRole("dialog", { name: "Advisory library" })).getByRole("button", { name: "Close" }));
}

beforeEach(() => {
  vi.mocked(useAdvisories).mockReturnValue({ data: [officeAdvisory], isError: false } as unknown as ReturnType<typeof useAdvisories>);
  vi.mocked(useFieldReporters).mockReturnValue({ data: [], isError: false } as unknown as ReturnType<typeof useFieldReporters>);
  vi.mocked(useFieldSurveys).mockReturnValue({
    data: { type: "FeatureCollection", features: [], metadata: { totalCount: 0, returnedCount: 0, limit: 250, truncated: false } },
    error: null, isError: false, isPending: false, isFetching: false, isRefetchError: false, refetch: vi.fn(),
  } as unknown as ReturnType<typeof useFieldSurveys>);
  vi.mocked(useUpdateReportAffectedFields).mockReturnValue(mutationResult() as unknown as ReturnType<typeof useUpdateReportAffectedFields>);
  vi.mocked(usePossibleRecentMatches).mockReturnValue(possibleMatchesResult());
  vi.mocked(useReport).mockReturnValue(queryResult());
  vi.mocked(useReviewClaim).mockReturnValue({ refused: false, takeOver: () => Promise.resolve(), release: () => Promise.resolve() });
  vi.mocked(useReports).mockReturnValue(reportsListResult());
  vi.mocked(useLinkDuplicateReport).mockReturnValue(duplicateMutationResult());
  vi.mocked(useUnlinkDuplicateReport).mockReturnValue(duplicateUnlinkMutationResult());
  vi.mocked(useUpdateReportReview).mockReturnValue(mutationResult());
});

describe("CaseReviewPage", () => {
  it("renders empty timeline message when there are no prior review events", () => {
    renderPage();
    expect(screen.getByText("No prior review events recorded.")).toBeInTheDocument();
  });

  it("shows server case-history visit dates as a labelled calendar day", () => {
    const reportWithServerHistory = {
      ...report,
      caseHistory: {
        available: true,
        sources: { reviewEvents: true, corrections: true, assignments: true, consults: true },
        entries: [
          {
            id: "field-validation-assign-1",
            type: "field_validation" as const,
            typeLabel: "Field validation",
            timestamp: "2026-07-18T02:00:00.000Z",
            actor: "Office reviewer",
            fields: [{ label: "Target visit", value: "2026-07-22" }],
            notes: null,
          },
        ],
      },
    };
    vi.mocked(useReport).mockReturnValue(queryResult({ data: reportWithServerHistory }));
    renderPage();

    fireEvent.click(screen.getByRole("tab", { name: /History/ }));
    const timeline = screen.getByRole("region", { name: "Case history" });
    fireEvent.click(within(timeline).getByRole("button", { name: /View Field validation details/ }));
    const details = screen.getByRole("dialog", { name: "History details" });
    expect(within(details).getByText("Visit by")).toBeInTheDocument();
    expect(within(details).getByText("Jul 22, 2026")).toBeInTheDocument();
    expect(within(details).queryByText("Target visit")).not.toBeInTheDocument();
    expect(within(details).queryByText("2026-07-22")).not.toBeInTheDocument();
  });

  it("formats visit-date correction ranges without rewriting other case-history values", () => {
    const reportWithServerHistory = {
      ...report,
      caseHistory: {
        available: true,
        sources: { reviewEvents: true, corrections: true, assignments: true, consults: true },
        entries: [
          {
            id: "correction-9",
            type: "correction" as const,
            typeLabel: "Correction",
            timestamp: "2026-07-18T02:00:00.000Z",
            actor: "Office reviewer",
            fields: [
              { label: "Field", value: "Field validation target date" },
              { label: "Correction", value: "2026-07-22 to 2026-07-23" },
              { label: "Reason", value: "Visit moved to the next day." },
            ],
            notes: null,
          },
          {
            id: "consult-9",
            type: "referral" as const,
            typeLabel: "Referral",
            timestamp: "2026-07-17T02:00:00.000Z",
            actor: "Office reviewer",
            fields: [{ label: "Tracking code", value: "2026-07-22" }],
            notes: null,
          },
          {
            id: "correction-10",
            type: "correction" as const,
            typeLabel: "Correction",
            timestamp: "2026-07-16T02:00:00.000Z",
            actor: "Office reviewer",
            fields: [
              { label: "Field", value: "Planter or farm reference" },
              { label: "Correction", value: "Owner 2026-07-22 to Owner Reyes" },
              { label: "Reason", value: "Name corrected from the field note." },
            ],
            notes: null,
          },
        ],
      },
    };
    vi.mocked(useReport).mockReturnValue(queryResult({ data: reportWithServerHistory }));
    renderPage();

    fireEvent.click(screen.getByRole("tab", { name: /History/ }));
    const timeline = screen.getByRole("region", { name: "Case history" });
    const detailButtons = within(timeline).getAllByRole("button", { name: /View .* details from/ });
    fireEvent.click(detailButtons[0]);
    expect(screen.getByRole("dialog", { name: "History details" })).toHaveTextContent("Jul 22, 2026 to Jul 23, 2026");
    fireEvent.click(within(screen.getByRole("dialog", { name: "History details" })).getByRole("button", { name: "Close" }));
    fireEvent.click(detailButtons[1]);
    expect(screen.getByRole("dialog", { name: "History details" })).toHaveTextContent("2026-07-22");
    fireEvent.click(within(screen.getByRole("dialog", { name: "History details" })).getByRole("button", { name: "Close" }));
    fireEvent.click(detailButtons[2]);
    expect(screen.getByRole("dialog", { name: "History details" })).toHaveTextContent("Owner 2026-07-22 to Owner Reyes");
  });

  it("renders review events in the timeline when present", () => {
    const reportWithEvents = {
      ...report,
      reviewEvents: [
        {
          id: 1,
          actor: {
            uuid: "00000000-0000-4000-8000-000000000100",
            name: "Maria Santos",
          },
          actionTaken: "advisory_provided" as const,
          authorityClassifiedCondition: "rust" as const,
          verificationOutcome: "verified" as const,
          notes: "Initial field observation confirmed leaf rust.",
          caseState: "open" as const,
          createdAt: "2026-07-21T14:30:00.000Z",
        },
      ],
    };
    vi.mocked(useReport).mockReturnValue(queryResult({ data: reportWithEvents }));
    renderPage();

    fireEvent.click(screen.getByRole("tab", { name: /History/ }));
    const timeline = screen.getByRole("region", { name: "Case history" });
    expect(within(timeline).getByText("Maria Santos")).toBeInTheDocument();
    fireEvent.click(within(timeline).getByRole("button", { name: /View Review details/ }));
    const details = screen.getByRole("dialog", { name: "History details" });
    expect(within(details).getByText("Advisory provided")).toBeInTheDocument();
    expect(within(details).getByText("Sugarcane Rust")).toBeInTheDocument();
    expect(within(details).getByText("Verified")).toBeInTheDocument();
    expect(within(details).getByText("Initial field observation confirmed leaf rust.")).toBeInTheDocument();
  });

  it("omits technical assistance from next-action selection while displaying it in historical review events", () => {
    const reportWithHistoricalTechnicalAssistance = {
      ...report,
      actionTaken: "technical_assistance_provided" as const,
      reviewEvents: [
        {
          id: 2,
          actor: {
            uuid: "00000000-0000-4000-8000-000000000101",
            name: "Maria Santos",
          },
          actionTaken: "technical_assistance_provided" as const,
          authorityClassifiedCondition: null,
          verificationOutcome: null,
          notes: "Provided technical assistance to the field contact.",
          caseState: "open" as const,
          createdAt: "2026-07-22T14:30:00.000Z",
        },
      ],
    };
    vi.mocked(useReport).mockReturnValue(
      queryResult({ data: reportWithHistoricalTechnicalAssistance }),
    );
    renderPage();

    const nextActionGroup = screen.getByRole("group", { name: "What should happen next?" });
    expect(
      within(nextActionGroup).queryByRole("radio", { name: /Provide technical assistance/ }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /History/ }));
    const timeline = screen.getByRole("region", { name: "Case history" });
    fireEvent.click(within(timeline).getByRole("button", { name: /View Review details/ }));
    const details = screen.getByRole("dialog", { name: "History details" });
    expect(within(details).getByText("Technical assistance provided")).toBeInTheDocument();
    expect(within(details).getByText("Provided technical assistance to the field contact.")).toBeInTheDocument();
  });

  it("keeps all three actions inline with one final confirmation", async () => {
    const user = userEvent.setup({ delay: null });
    renderPage();

    const decision = screen.getByRole("form", { name: "Report Evidence Review" });
    const actions = screen.getByRole("group", { name: "What should happen next?" });
    expect(within(actions).getAllByRole("radio")).toHaveLength(3);
    expect(screen.getAllByRole("group", { name: "What should happen next?" })).toHaveLength(1);
    await chooseAdvisory(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(within(decision).getAllByRole("button", { name: "Confirm decision" })).toHaveLength(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("radio", { name: "No Further Action" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(within(decision).getByRole("checkbox", { name: /Close this case/ })).toBeInTheDocument();
    expect(within(decision).getAllByRole("button", { name: "Confirm decision" })).toHaveLength(1);
    expect(screen.queryByRole("radio", { name: /Refer to expert/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("radio", { name: "Send someone" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(within(decision).getAllByRole("button", { name: "Next" })).toHaveLength(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows existing work status without automatically selecting a new decision", () => {
    const fieldValidationReport = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          review: { ...reportDetailDto.review, status: "for_field_validation" },
          lifecycle: {
            ...reportDetailDto.lifecycle,
            field_validation_state: "assigned",
          },
        },
      }).data,
    );
    vi.mocked(useReport).mockReturnValue(queryResult({ data: fieldValidationReport }));
    renderPage();

    expect(screen.getByText("Field visit assigned")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Send someone" })).not.toBeChecked();

  });

  it("shows a closed case without automatically selecting a new closure decision", () => {
    const closedReport = {
      ...report,
      reviewStatus: "verified_by_staff" as const,
      lifecycle: {
        ...report.lifecycle!,
        caseState: "closed" as const,
        verificationOutcome: "verified" as const,
      },
    };
    vi.mocked(useReport).mockReturnValue(queryResult({ data: closedReport }));
    renderPage();

    expect(screen.getByText("Resolved", { selector: ".status-badge__label" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "No Further Action" })).not.toBeChecked();

  });

  it("expands field validation inline and explicitly reopens the case in the same confirmation", async () => {
    const user = userEvent.setup({ delay: null });
    const mutateAsync = vi.fn().mockResolvedValue(report);
    const closedReport = {
      ...report,
      lifecycle: { ...report.lifecycle!, caseState: "closed" as const },
    };
    vi.mocked(useReport).mockReturnValue(queryResult({ data: closedReport }));
    vi.mocked(useFieldReporters).mockReturnValue({
      data: [{ uuid: "inspector-uuid", name: "Ana Inspector" }],
      isError: false,
    } as unknown as ReturnType<typeof useFieldReporters>);
    vi.mocked(useUpdateReportReview).mockReturnValue(mutationResult({ mutateAsync }));
    renderPage();

    // No office-decision step stands between the choice and its save.
    await user.click(screen.getByRole("radio", { name: "Send someone" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(
      screen.queryByRole("dialog", { name: "Record office decision" }),
    ).not.toBeInTheDocument();
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    await user.selectOptions(
      within(modal).getByLabelText("Field Inspector assignee"),
      "inspector-uuid",
    );

    // A closed case must be reopened by the same save that assigns the visit.
    await user.click(within(modal).getByRole("button", { name: "Next" }));
    expect(
      within(modal).getByText(/Reopen the case before assigning/i),
    ).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();

    await user.click(within(modal).getByRole("checkbox", { name: /Reopen this case/ }));
    await user.click(within(modal).getByRole("button", { name: "Next" }));
    await user.click(within(modal).getByRole("button", { name: "Confirm decision" }));

    expect(mutateAsync).toHaveBeenCalledTimes(1);
    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      caseState: "open",
      fieldValidationState: "assigned",
      fieldValidationAssigneeUuid: "inspector-uuid",
    }));
  });

  it("stays on the case with inline success and next-case / queue controls", async () => {
    const user = userEvent.setup({ delay: null });
    const refetch = vi.fn();
    const mutateAsync = vi.fn().mockResolvedValue(report);
    vi.mocked(useReport).mockReturnValue(queryResult({ refetch }));
    vi.mocked(useUpdateReportReview).mockReturnValue(mutationResult({ mutateAsync }));
    renderPage();

    await chooseAdvisory(user);
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    await user.click(within(modal).getByRole("button", { name: "Next" }));
    await user.click(within(modal).getByRole("button", { name: "Confirm decision" }));

    const message = `${report.referenceCode} — Review confirmed.`;
    const success = await screen.findByText(message);
    expect(success.closest(".review-save-success")).toHaveAttribute("role", "status");
    expect(screen.queryByText("Returned to report queue")).not.toBeInTheDocument();
    expect(refetch).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Review Next Case" })).toBeInTheDocument();
    // The page back link and the save receipt both name where the reviewer came from.
    expect(screen.getAllByRole("link", { name: "Back to Cases" })).toHaveLength(2);

  });

  describe("map navigation", () => {
    const plot = (id: number, capturedAt: string) => ({
      fieldSurveyId: id,
      geometry: { type: "Polygon" as const, coordinates: [[[122.95, 10.7], [122.951, 10.7], [122.951, 10.701], [122.95, 10.7]]] },
      capturedAt,
      areaSqm: 10_000,
      areaSource: "device_reported" as const,
      inspector: { uuid: "i1", name: "Inspector" },
      affectedAreaSqm: null,
      affectedPercent: null,
      lossRatePercent: null,
    });
    const withFields = (extra: Record<string, unknown>) =>
      vi.mocked(useReport).mockReturnValue(queryResult({ data: { ...report, ...extra } }));

    function RouteProbe() {
      const location = useLocation();
      return <output data-testid="probe">{`${location.pathname}${location.search}|${JSON.stringify(location.state)}`}</output>;
    }

    it("keeps Google Maps secondary and links in-app maps with return context", async () => {
      const user = userEvent.setup({ delay: null });
      withFields({ affectedFields: [plot(7, "2026-10-01T02:00:00.000Z")] });
      render(
        <MemoryRouter initialEntries={[`/reports/${report.uuid}`]}>
          <Routes>
            <Route path="/reports/:reportId" element={<CaseReviewPage />} />
            <Route path="/monitoring" element={<RouteProbe />} />
          </Routes>
        </MemoryRouter>,
      );
      await user.click(screen.getByRole("tab", { name: /Details & Planter/ }));
      const location = screen.getByRole("region", { name: "Place" });
      expect(within(location).getByRole("link", { name: "View Field Map" })).toHaveAttribute(
        "href", `/monitoring?view=boundaries&report=${report.uuid}&boundary=7`,
      );
      expect(within(location).getByRole("link", { name: "View on Monitoring Map" })).toHaveAttribute(
        "href", `/monitoring?view=map&report=${report.uuid}`,
      );
      const google = within(location).getByRole("link", { name: "Open in Google Maps" });
      expect(google).toHaveAttribute("target", "_blank");
      expect(screen.queryByRole("link", { name: "View on map" })).not.toBeInTheDocument();

      await user.click(within(location).getByRole("link", { name: "View on Monitoring Map" }));
      const [path, state] = screen.getByTestId("probe").textContent!.split("|");
      expect(path).toBe(`/monitoring?view=map&report=${report.uuid}`);
      expect(JSON.parse(state)).toEqual({ returnContext: { to: `/reports/${report.uuid}`, label: `Case ${report.referenceCode}` } });
    });

    it("labels multiple plots and waiting confirmation", () => {
      withFields({ affectedFields: [plot(7, "2026-10-01T02:00:00.000Z"), plot(8, "2026-10-02T02:00:00.000Z")] });
      const { unmount } = renderPage();
      fireEvent.click(screen.getByRole("tab", { name: /Details & Planter/ }));
      expect(screen.getByRole("link", { name: "View Field Map (2 plots)" })).toHaveAttribute(
        "href", `/monitoring?view=boundaries&report=${report.uuid}&boundary=8`,
      );
      unmount();
      const waiting = plot(9, "2026-10-03T02:00:00.000Z");
      withFields({
        affectedFields: [],
        inspectorAttachment: { clientUuid: "c", arrived: true, confirmed: false, boundary: waiting },
      });
      renderPage();
      fireEvent.click(screen.getByRole("tab", { name: /Details & Planter/ }));
      expect(screen.getByRole("link", { name: "View Field Map (waiting confirmation)" })).toBeInTheDocument();
    });

    it("shows syncing status with a boundary-free link, and a plain link with no plot", () => {
      withFields({
        affectedFields: [],
        inspectorAttachment: { clientUuid: "c", arrived: false, confirmed: false, boundary: null },
      });
      const { unmount } = renderPage();
      fireEvent.click(screen.getByRole("tab", { name: /Details & Planter/ }));
      const location = screen.getByRole("region", { name: "Place" });
      expect(within(location).getByText("Field map syncing from phone")).toBeInTheDocument();
      expect(within(location).getByRole("link", { name: "View Field Map" }).getAttribute("href")).toBe(
        `/monitoring?view=boundaries&report=${report.uuid}`,
      );
      unmount();
      withFields({ affectedFields: [], inspectorAttachment: undefined });
      renderPage();
      fireEvent.click(screen.getByRole("tab", { name: /Details & Planter/ }));
      const none = screen.getByRole("region", { name: "Place" });
      expect(within(none).queryByText("Field map syncing from phone")).not.toBeInTheDocument();
      expect(within(none).getByRole("link", { name: "View Field Map" }).getAttribute("href")).not.toContain("boundary=");
    });

    it("returns from the case to the map with its filters intact", () => {
      withFields({ affectedFields: [] });
      render(
        <MemoryRouter initialEntries={[{
          pathname: `/reports/${report.uuid}`,
          state: { returnContext: { to: "/monitoring?view=boundaries&barangay=Mabini", label: "Field maps" } },
        }]}>
          <Routes><Route path="/reports/:reportId" element={<CaseReviewPage />} /></Routes>
        </MemoryRouter>,
      );
      expect(screen.getByRole("link", { name: /Back to Field maps/ })).toHaveAttribute(
        "href", "/monitoring?view=boundaries&barangay=Mabini",
      );
    });
  });

  // Intent: "the Reopen Case button at the top of the case review page is not working" -
  // it must reopen the case itself, keep history and drafts, and show its result.
  describe("Reopen case in the Resolved banner", () => {
    const closedReport = { ...report, lifecycle: { ...report.lifecycle!, caseState: "closed" as const } };
    const bannerButton = () =>
      within(screen.getByRole("region", { name: /Resolved/ })).getByRole("button", { name: "Reopen case" });
    const arrange = (mutateAsync = vi.fn().mockResolvedValue(closedReport)) => {
      vi.mocked(useReport).mockReturnValue(queryResult({ data: closedReport }));
      vi.mocked(useUpdateReportReview).mockReturnValue(mutationResult({ mutateAsync }));
      return mutateAsync;
    };

    it("saves only the reopen, once, and shows the receipt", async () => {
      const user = userEvent.setup({ delay: null });
      const mutateAsync = arrange();
      renderPage();
      await user.click(bannerButton());
      expect(mutateAsync).toHaveBeenCalledTimes(1);
      expect(mutateAsync).toHaveBeenCalledWith({ caseState: "open", expectedVersion: closedReport.reviewVersion });
      expect(await screen.findByText(`${report.referenceCode} - Saved: Case reopened. The case is now open.`)).toBeInTheDocument();
    });

    it.each([
      [423, "Another reviewer is reviewing this case. Nothing was saved."],
      [500, "The case could not be reopened. Nothing was saved."],
      [409, "This case changed since you opened it. Nothing was saved. Reload the page, then reopen it."],
    ])("says why in the banner when the save fails with %i", async (status, message) => {
      const user = userEvent.setup({ delay: null });
      arrange(vi.fn().mockRejectedValue(new ApiError("refused", { status })));
      renderPage();
      await user.click(bannerButton());
      expect(await within(screen.getByRole("region", { name: /Resolved/ })).findByRole("alert")).toHaveTextContent(message);
    });

    it("is disabled while offline", () => {
      const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
      arrange();
      renderPage();
      expect(bannerButton()).toBeDisabled();
      onLine.mockRestore();
    });

    it("is disabled while another reviewer holds the case", () => {
      vi.mocked(useReviewClaim).mockReturnValue({ refused: true, takeOver: vi.fn(), release: vi.fn() });
      arrange();
      renderPage();
      expect(bannerButton()).toBeDisabled();
    });

    it("leaves an unsent draft unsaved instead of showing it as confirmed", async () => {
      const user = userEvent.setup({ delay: null });
      arrange();
      renderPage();
      await user.click(screen.getByRole("radio", { name: "No Further Action" }));
      await user.click(screen.getByRole("button", { name: "Next" }));
      await user.click(screen.getByRole("button", { name: "Next" }));
      await user.click(bannerButton());
      await screen.findByText(/Saved: Case reopened/);
      expect(screen.queryByText(/Review confirmed/)).not.toBeInTheDocument();
    });
  });
});
