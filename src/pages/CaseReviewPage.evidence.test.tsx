import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mapReportDetail } from "../data/api/mappers/report.mapper";
import { reportDetailResponseSchema } from "../data/api/schemas/report.schema";
import {
  completedFieldValidationAssignmentDto,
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
  useSetPossibleMatchDismissed: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false, error: null })),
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
const smutReport = {
  ...report,
  predictedDisease: "smut" as const,
  classScores: [
    { label: "smut" as const, score: 0.97 },
    { label: "rust" as const, score: 0.01 },
    { label: "mosaic" as const, score: 0.01 },
    { label: "healthy" as const, score: 0.01 },
  ],
};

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

function nearbyMatch(overrides: Record<string, unknown> = {}) {
  return {
    uuid: "original-report",
    referenceCode: "CG-2026-0002",
    submittedAt: "2026-07-20T10:00:00.000Z",
    condition: "rust" as const,
    distanceMeters: 24.4,
    basis: ["same_condition", "nearby_location", "recent_submission"] as const,
    message: "Possible recent match. Compare this case before deciding.",
    barangay: "Lumbangan",
    farmerOrFarmOwnerName: "Roberto Mendoza",
    submittedByName: "Elena Reyes",
    workflowStatus: "needs_review" as const,
    imageUrl: null,
    imageStatus: "none" as const,
    ...overrides,
  };
}

function withNearbyMatches(matches: Array<ReturnType<typeof nearbyMatch>> = [nearbyMatch()]) {
  vi.mocked(usePossibleRecentMatches).mockReturnValue(
    possibleMatchesResult({
      data: {
        matches,
        message: "Possible recent matches found.",
        possibleMatch: matches.length > 0,
        canSubmit: true,
        assessment: "condition_and_location",
        recentWindowHours: 72,
        locationRadiusMeters: 100,
      },
    }),
  );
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
  it("renders the submitted photo, Possible Condition, observations, and review detail", async () => {
    const user = userEvent.setup({ delay: null });
    renderPage();

    const image = screen.getByRole("img", {
      name: `Submitted sugarcane photo for ${report.referenceCode}`,
    });
    expect(image).toHaveAttribute("src", report.imageUrl);
    // Technical detail stays internal: no Technical Evidence section, no model
    // version, coordinates, GPS accuracy, class scores, or machine-fact chips
    // in the normal workflow.
    expect(screen.queryByText("Technical Evidence")).not.toBeInTheDocument();
    expect(screen.queryByText(/Attention band/i)).not.toBeInTheDocument();
    expect(screen.getByText(report.modelVersion!)).not.toBeVisible();
    expect(screen.queryByText("Machine facts")).not.toBeInTheDocument();
    expect(screen.queryByText("Checklist consistency")).not.toBeInTheDocument();
    // The quick facts and farmer panel keep the submitted name available.
    expect(screen.getAllByText("Juan Dela Cruz")).toHaveLength(2);
    await user.click(screen.getByRole("tab", { name: /Details & Planter/ }));
    const locationField = screen.getByText("Location").closest(".detail-field");
    expect(locationField).toHaveTextContent("Brgy. Balaytigui, Nasugbu, Batangas");
    expect(screen.getByRole("link", { name: "Open in Google Maps" })).toHaveAttribute(
      "href",
      expect.stringContaining("google.com/maps"),
    );
    expect(screen.queryByText("14.126, 120.6039")).not.toBeInTheDocument();
    expect(screen.queryByText("GPS")).not.toBeInTheDocument();
    expect(screen.queryByText("4.25 m")).not.toBeInTheDocument();
    const caseDetails = screen.getByRole("region", { name: "Details and planter" });
    expect(within(caseDetails).getByText("PSR 86")).toBeVisible();
    expect(within(caseDetails).getByText("6 months")).toBeVisible();
    expect(within(caseDetails).getByText("12.5 ha")).toBeVisible();
    expect(within(caseDetails).getByText("42.75%")).toBeVisible();
    expect(
      screen.getByText("Rust symptoms concentrated on the eastern edge."),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("No image quality warnings were reported."),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Symptom agreement")).not.toBeInTheDocument();
    expect(screen.queryByText("Checklist responses: Consistent with the Possible Condition")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Reporter observation: Possible Condition reported as not matching"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Reporter flagged AI mismatch")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /1 caution/ }));
    expect(within(screen.getByRole("dialog", { name: "1 caution" })).getByRole("status", { name: "Caution: Observations differ from result" })).toBeInTheDocument();
    await user.click(within(screen.getByRole("dialog", { name: "1 caution" })).getByRole("button", { name: "Close" }));
    expect(screen.getByText("The reporter said the AI result does not match what they observed.")).toBeInTheDocument();
    const caseCautions = screen.getByRole("region", {
      name: "Case cautions",
    });
    expect(screen.getByText("Waiting for your decision")).toBeInTheDocument();
    expect(screen.queryByText("Needs decision")).not.toBeInTheDocument();
    expect(caseCautions).not.toHaveTextContent("Referral");
    await user.click(screen.getByText("Record details"));
    const details = screen.getByText("Record details").closest("details")!;
    expect(details).toHaveTextContent("Field validation");
    expect(details).toHaveTextContent("Unassigned");
    expect(details).toHaveTextContent("Verification");
    expect(details).toHaveTextContent("Not determined");
    expect(details).toHaveTextContent("First reviewed");
    const fieldReportHeading = screen.getByRole("heading", { name: "Field report" });
    expect(screen.getByText(/Dark whip-like growths/)).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Evidence/ }));
    await chooseAdvisory(user);
    expect(screen.getByText(/Human finding; independent of the AI Possible Condition/)).toBeInTheDocument();
    expect(screen.getByLabelText("Staff-Classified Condition")).toHaveValue("");
    expect(screen.getByText("Sugarcane Smut")).toBeInTheDocument();
    expect(screen.getByText("Observed at")).toBeInTheDocument();
    expect(screen.getByText("Submitted at")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Completed field validation" }),
    ).not.toBeInTheDocument();

    // The Possible Condition leads the review with a decision-support
    // disclaimer; confidence stays out of the normal workflow.
    const possibleCondition = screen.getByRole("region", { name: "Possible Condition" });
    expect(possibleCondition).toBeVisible();
    expect(possibleCondition).toHaveTextContent("Rust");
    expect(within(possibleCondition).getByText("From AI model")).toBeInTheDocument();
    expect(screen.getByText(/From on-device AI model\./)).toBeInTheDocument();
    expect(within(possibleCondition).queryByText("93%")).not.toBeInTheDocument();
    expect(screen.queryByText("Decision-support only.")).not.toBeInTheDocument();

    // Reading order: photo, Possible Condition, field report, office decision.
    const photoHeading = screen.getByRole("heading", { name: "Submitted photo" });
    const conditionHeading = screen.getByRole("heading", { name: "Possible Condition" });
    await user.click(screen.getByRole("button", { name: "Next" }));
    const officeDecisionHeading = screen.getByRole("heading", { name: "Review Summary" });
    expect(photoHeading.compareDocumentPosition(conditionHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(conditionHeading.compareDocumentPosition(fieldReportHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(fieldReportHeading.compareDocumentPosition(officeDecisionHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.error(image);
    expect(
      screen.getByRole("img", {
        name: "Image could not be loaded",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Image could not be loaded.")).toBeInTheDocument();
    expect(screen.queryByText("Image available")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry image" }));
    expect(
      screen.getByRole("img", {
        name: `Submitted sugarcane photo for ${report.referenceCode}`,
      }),
    ).toBeInTheDocument();
  });

  it("renders unavailable location provenance and human measurement state", () => {
    const unavailable = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          observations: {
            ...reportDetailDto.observations,
            final_latitude: null,
            final_longitude: null,
            location_source: "unavailable",
            location_unavailable_reason: "offline_no_map",
            affected_area_hectares: null,
            affected_area_measurement: "not_measured",
            affected_portion_percent: null,
            affected_portion_measurement: "not_measured",
          },
        },
      }).data,
    );
    vi.mocked(useReport).mockReturnValue(queryResult({ data: unavailable }));

    renderPage();

    expect(screen.getByText(/Location unconfirmed/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /Details & Planter/ }));
    const details = screen.getByRole("region", { name: "Details and planter" });
    expect(within(details).getByText(/Location not available — offline no map/)).toBeVisible();
    expect(screen.queryByText("GPS")).not.toBeInTheDocument();
    expect(within(details).getAllByText("Not measured")).toHaveLength(2);
  });

  it("shows total plot area, affected ground area, and affected portion separately with tri-state precision", () => {
    const separated = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          observations: {
            ...reportDetailDto.observations,
            plot_area_hectares: 1.2,
            plot_area_measurement: "measured",
            affected_area_hectares: 0.3,
            affected_area_measurement: "measured",
            affected_portion_percent: 25,
            affected_portion_measurement: "measured",
          },
        },
      }).data,
    );
    vi.mocked(useReport).mockReturnValue(queryResult({ data: separated }));

    const { unmount } = renderPage();
    fireEvent.click(screen.getByRole("tab", { name: /Details & Planter/ }));
    const details = screen.getByRole("region", { name: "Details and planter" });
    expect(screen.getByText("Total plot area")).toBeInTheDocument();
    expect(screen.getByText("1.2 ha")).toBeInTheDocument();
    expect(screen.getByText("Affected ground area")).toBeInTheDocument();
    expect(screen.getByText("0.3 ha")).toBeInTheDocument();
    expect(screen.getByText("Affected portion")).toBeInTheDocument();
    expect(within(details).getByText("25%")).toBeVisible();
    unmount();

    const confirmedZero = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          observations: {
            ...reportDetailDto.observations,
            plot_area_hectares: 1.2,
            plot_area_measurement: "measured",
            affected_area_hectares: 0,
            affected_area_measurement: "measured",
            affected_portion_percent: 0,
            affected_portion_measurement: "measured",
          },
        },
      }).data,
    );
    vi.mocked(useReport).mockReturnValue(queryResult({ data: confirmedZero }));
    const { unmount: unmountZero } = renderPage();
    fireEvent.click(screen.getByRole("tab", { name: /Details & Planter/ }));
    const zeroDetails = screen.getByRole("region", { name: "Details and planter" });
    expect(within(zeroDetails).getByText("0 ha")).toBeVisible();
    expect(within(zeroDetails).getByText("0%")).toBeVisible();
    unmountZero();

    const tinyPatch = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          observations: {
            ...reportDetailDto.observations,
            plot_area_hectares: 1.2,
            plot_area_measurement: "measured",
            affected_area_hectares: 0.004,
            affected_area_measurement: "measured",
            affected_portion_percent: 0.3,
            affected_portion_measurement: "measured",
          },
        },
      }).data,
    );
    vi.mocked(useReport).mockReturnValue(queryResult({ data: tinyPatch }));
    renderPage();
    fireEvent.click(screen.getByRole("tab", { name: /Details & Planter/ }));
    expect(screen.getByText("0.004 ha")).toBeVisible();
    expect(screen.queryByText("0.00 ha")).not.toBeInTheDocument();
  });

  it("summarises a single caution on one quiet line", () => {
    // Base review data already reports an observation mismatch, so one caution is active.
    renderPage();

    const caseCautions = screen.getByRole("region", { name: "Case cautions" });
    const line = within(caseCautions).getByRole("status");
    expect(line).toHaveTextContent("Caution: Observations differ from result");
    expect(within(line).queryByRole("link")).toBeNull();
  });

  it("names every active caution once on one line", () => {
    const everyCaution = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          observations: {
            ...reportDetailDto.observations,
            final_latitude: null,
            final_longitude: null,
            location_source: "unavailable",
            quality_warnings: ["blur"],
          },
        },
      }).data,
    );
    vi.mocked(useReport).mockReturnValue(queryResult({ data: everyCaution }));
    renderPage();

    const caseCautions = screen.getByRole("region", { name: "Case cautions" });
    const line = within(caseCautions).getByRole("status");
    expect(line).toHaveClass("review-caution-line");
    expect(line).toHaveTextContent(
      "Cautions: Location unconfirmed · Photo hard to review · Observations differ from result",
    );
    expect(line).toHaveAttribute(
      "title",
      "Cautions: Location unconfirmed · Photo hard to review · Observations differ from result",
    );
    expect(document.querySelectorAll(".review-state-summary")).toHaveLength(0);
    fireEvent.click(within(caseCautions).getByRole("button", { name: "3 cautions" }));
    fireEvent.click(screen.getByText("Review guidance"));
    expect(screen.getByText("Confirm the location with the field contact before relying on it.")).toBeInTheDocument();
    expect(screen.getByText("Weigh the written observations more heavily.")).toBeInTheDocument();
    expect(screen.getByText("Compare the photo and field observations carefully before deciding.")).toBeInTheDocument();
  });

  it("shows no caution line when the case carries no cautions", () => {
    const cleanCase = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          reporter_observation: {
            ...reportDetailDto.reporter_observation,
            mismatch_reported: false,
          },
        },
      }).data,
    );
    vi.mocked(useReport).mockReturnValue(queryResult({ data: cleanCase }));
    renderPage();

    expect(screen.queryByRole("region", { name: "Case cautions" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Observations differ from result" })).not.toBeInTheDocument();
  });

  it("leads the attention strip with the handoff note and folds duplicates and cautions into chips", async () => {
    const user = userEvent.setup({ delay: null });
    vi.mocked(useReport).mockReturnValue(queryResult({ data: {
      ...report,
      locationSource: "unavailable",
      reviewHandoff: { note: "Check farmer name.", by: { uuid: "u2", name: "Ana" }, at: "2026-11-23T06:14:00.000Z" },
    } }));
    withNearbyMatches();
    renderPage();

    const strip = screen.getByRole("region", { name: "Case cautions" });
    expect(within(strip).getByText(/Ana stepped away/)).toBeVisible();
    await user.click(within(strip).getByRole("button", { name: "Handoff note" }));
    let dialog = screen.getByRole("dialog", { name: "Handoff note" });
    expect(within(dialog).getByTestId("review-handoff-banner")).toHaveTextContent("Check farmer name.");
    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    await user.click(within(strip).getByRole("button", { name: /^\d cautions?$/ }));
    dialog = screen.getByRole("dialog", { name: /^\d cautions?$/ });
    expect(within(dialog).getByText(/Location unconfirmed/)).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    await user.click(within(strip).getByRole("button", { name: /possible duplicate/ }));
    dialog = screen.getByRole("dialog", { name: /possible duplicate/ });
    expect(within(dialog).getByRole("button", { name: "Not a duplicate" })).toBeVisible();
  });

  it("puts the read-only lock ahead of the handoff note and cautions", () => {
    vi.mocked(useReviewClaim).mockReturnValue({ refused: true, takeOver: () => Promise.resolve(), release: () => Promise.resolve() });
    vi.mocked(useReport).mockReturnValue(queryResult({ data: { ...report, locationSource: "unavailable" } }));
    renderPage();

    const strip = screen.getByRole("region", { name: "Case cautions" });
    expect(within(strip).getByTestId("review-claim-banner")).toBeInTheDocument();
    expect(within(strip).getByRole("button", { name: /^\d cautions?$/ })).toHaveAttribute("aria-haspopup", "dialog");
  });

  it("keeps the case header on two lines of facts with the record actions in More", () => {
    renderPage();
    const header = screen.getByRole("banner");
    expect(within(header).getByRole("heading", { level: 1, name: report.referenceCode })).toBeInTheDocument();
    expect(within(header).getByText(`Reported by ${report.submittedByName}`)).toBeInTheDocument();
    expect(within(header).queryByText(/more in queue|more after this one/)).not.toBeInTheDocument();
    expect(within(header).getByRole("button", { name: "More" })).toBeInTheDocument();
    expect(within(header).queryByRole("link", { name: "Print case summary" })).not.toBeInTheDocument();
  });

  it("renders RSSI reporter concern separately from the Possible Condition", () => {
    vi.mocked(useReport).mockReturnValue(
      queryResult({
        data: {
          ...report,
          reporterSuspectedCondition: "RSSI",
          reporterObservationText: "A field concern consistent with RSSI was observed.",
        },
      }),
    );
    renderPage();

    expect(screen.getByRole("heading", { name: "Possible Condition" })).toBeInTheDocument();
    expect(screen.getByText("RSSI reported as a field concern")).toBeInTheDocument();
    expect(
      screen.getByText(/reporter-observed evidence only; the AI result does not cover RSSI/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Reporter observation: RSSI field concern reported (not AI-detected)")).not.toBeInTheDocument();
    expect(screen.getByText("A field concern consistent with RSSI was observed.")).toBeInTheDocument();
  });

  it("renders completed field validation evidence in the case review", () => {
    const completedReport = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          lifecycle: {
            ...reportDetailDto.lifecycle,
            field_validation_state: "completed",
          },
          field_validation_assignment: completedFieldValidationAssignmentDto,
        },
      }).data,
    );
    vi.mocked(useReport).mockReturnValue(queryResult({ data: completedReport }));
    renderPage();

    const evidence = screen.getByRole("region", {
      name: "Completed field validation",
    });
    expect(within(evidence).getByText("Field validation")).toBeInTheDocument();
    expect(
      within(evidence).getByText(
        "Fresh observation from the assigned validation visit.",
      ),
    ).toBeInTheDocument();
    expect(
      within(evidence).getByText(
        "The field finding is preserved as separate evidence.",
      ),
    ).toBeInTheDocument();
    expect(within(evidence).getByText("Action Taken evidence")).toBeInTheDocument();
    expect(
      within(evidence).getByText("Provided field guidance and recorded the next action."),
    ).toBeInTheDocument();
    expect(within(evidence).getByText("Follow-up outcome")).toBeInTheDocument();
    expect(within(evidence).getByText("Improved")).toBeInTheDocument();
    expect(
      within(evidence).getByText(/read-only here and does not verify or close the case/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /History/ }));
    const timeline = screen.getByRole("region", { name: "Case history" });
    fireEvent.click(within(timeline).getByRole("button", { name: /View Field validation details from Ana Reporter/ }));
    const historyDetails = screen.getByRole("dialog", { name: "History details" });
    expect(within(historyDetails).getByText("Follow-up outcome")).toBeVisible();
    expect(within(historyDetails).getByText("Improved")).toBeVisible();
  });

  it("does not render field validation evidence when completion data is absent", () => {
    vi.mocked(useReport).mockReturnValue(
      queryResult({
        data: {
          ...report,
          fieldValidationAssignment: {
            uuid: "assignment-without-completion",
            assignee: { uuid: "field-reporter", name: "Field Reporter" },
            assignedBy: { uuid: "reviewer", name: "Reviewer" },
            activatedAt: "2026-08-13T12:00:00.000Z",
            updatedAt: "2026-08-13T12:00:00.000Z",
          },
        },
      }),
    );
    renderPage();

    expect(
      screen.queryByRole("heading", { name: "Completed field validation" }),
    ).not.toBeInTheDocument();
  });

  it("distinguishes an unasked mismatch state from an explicit no", () => {
    vi.mocked(useReport).mockReturnValue(
      queryResult({ data: { ...report, mismatchReported: null } }),
    );
    const { rerender } = renderPage();

    expect(
      screen.getByText("AI result agreement was not collected for this report."),
    ).toBeInTheDocument();

    vi.mocked(useReport).mockReturnValue(
      queryResult({ data: { ...report, mismatchReported: false } }),
    );
    rerender(
      <MemoryRouter initialEntries={[`/reports/${report.uuid}`]}>
        <Routes>
          <Route path="/reports/:reportId" element={<CaseReviewPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(
      screen.getByText("The reporter said the AI result matches what they observed."),
    ).toBeInTheDocument();
    // The reporter's own concern is reported independently of that agreement.
    const concernField = screen
      .getByText("Observed or suspected concern")
      .closest(".detail-field");
    expect(concernField).toHaveTextContent("smut");
  });

  it("keeps an AI Smut result separate when the authority confirms Smut", async () => {
    const user = userEvent.setup({ delay: null });
    const mutateAsync = vi.fn().mockResolvedValue(smutReport);
    vi.mocked(useReport).mockReturnValue(queryResult({ data: smutReport }));
    vi.mocked(useUpdateReportReview).mockReturnValue(mutationResult({ mutateAsync }));
    renderPage();

    expect(within(screen.getByRole("region", { name: "Possible Condition" })).getByText("Smut")).toBeVisible();
    await chooseAdvisory(user);
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    await user.selectOptions(within(modal).getByLabelText("Staff-Classified Condition"), "smut");
    await user.type(within(modal).getByLabelText(/^Review notes/), "Authority confirmed Smut.");
    await user.click(within(modal).getByRole("button", { name: "Next" }));
    await user.click(within(modal).getByRole("button", { name: "Confirm decision" }));

    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      authorityClassifiedCondition: "smut",
      expectedVersion: smutReport.reviewVersion,
    }));
  });

  it("offers every active condition but not the legacy value", async () => {
    const user = userEvent.setup({ delay: null });
    renderPage();

    await chooseAdvisory(user);
    const select = screen.getByLabelText("Staff-Classified Condition");
    expect(within(select).getAllByRole("option").map((option) => option.getAttribute("value"))).toEqual([
      "",
      "healthy",
      "smut",
      "mosaic",
      "rust",
      "rssi",
      "mixed_or_multiple",
      "unable_to_classify",
    ]);
    expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Not classified",
      "Healthy / No Selected Concern",
      "Sugarcane Smut",
      "Sugarcane Mosaic Disease",
      "Sugarcane Rust",
      "RSSI",
      "Mixed or Multiple Visible Concerns",
      "Unable to Classify",
    ]);
    expect(within(select).queryByRole("option", { name: "Outside current scope" })).not.toBeInTheDocument();
  });

  it("keeps a historical downy-mildew classification readable and preservable", async () => {
    const user = userEvent.setup({ delay: null });
    const historicalReport = {
      ...report,
      authorityClassifiedCondition: "downy_mildew" as const,
    };
    const mutateAsync = vi.fn().mockResolvedValue(historicalReport);
    vi.mocked(useReport).mockReturnValue(queryResult({ data: historicalReport }));
    vi.mocked(useUpdateReportReview).mockReturnValue(mutationResult({ mutateAsync }));
    renderPage();

    await chooseAdvisory(user);
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    const select = within(modal).getByLabelText("Staff-Classified Condition");
    expect(select).toHaveValue("downy_mildew");
    expect(
      within(select).getByRole("option", {
        name: /Outside current scope \(legacy record; not offered for new review\)/,
      }),
    ).toBeInTheDocument();
    await user.click(within(modal).getByRole("button", { name: "Next" }));
    await user.click(within(modal).getByRole("button", { name: "Confirm decision" }));

    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      authorityClassifiedCondition: "downy_mildew",
      expectedVersion: historicalReport.reviewVersion,
    }));
  });

  it("does not select a next action or verification outcome automatically", async () => {
    const user = userEvent.setup({ delay: null });
    renderPage();

    expect(
      screen
        .getAllByRole("radio")
        .every((radio) => !(radio as HTMLInputElement).checked),
    ).toBe(true);
    expect(
      screen.getByRole("group", { name: "What should happen next?" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("No office action selected")).not.toBeInTheDocument();

    await chooseAdvisory(user);
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    expect(within(modal).getByLabelText("Verification Outcome")).toHaveValue("not_determined");
  });

  it("makes the existing review notes field explicit for intervention details", async () => {
    const user = userEvent.setup({ delay: null });
    renderPage();

    await chooseAdvisory(user);
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });

    expect(within(modal).getByText(/Record treatment, pesticide, medicine, technical assistance, or other action details when applicable/i)).toBeInTheDocument();
    expect(within(modal).getByLabelText(/^Review notes/)).toHaveAttribute(
      "placeholder",
      "Describe the intervention or other action used, if applicable...",
    );
  });
});
