import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Link, MemoryRouter, Outlet, Route, RouterProvider, Routes, useLocation } from "react-router";
import { ZodError } from "zod";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/ApiError";
import { env } from "../config/env";
import { mapReportDetail } from "../data/api/mappers/report.mapper";
import { reportDetailResponseSchema } from "../data/api/schemas/report.schema";
import {
  completedFieldValidationAssignmentDto,
  reportDetailDto,
  reportReferralDto,
} from "../test/fixtures";
import { useFieldReporters } from "../hooks/useFieldReporters";
import { useFieldSurveys } from "../hooks/fieldSurveys";
import {
  useAdvisories,
  useLinkDuplicateReport,
  usePossibleRecentMatches,
  useReports,
  useUnlinkDuplicateReport,
  useOpenCase,
  useReport,
  useUpdateReportReview,
  useUpdateReportAffectedFields,
} from "../hooks/useReports";
import { UnsavedWorkProvider } from "../components/ui/UnsavedWorkGuard";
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

const referredReport = mapReportDetail(
  reportDetailResponseSchema.parse({
    data: {
      ...reportDetailDto,
      lifecycle: { ...reportDetailDto.lifecycle, referral_state: "referred" },
      review: {
        ...reportDetailDto.review,
        action_taken: "referred_for_expert_validation",
      },
      referral: reportReferralDto,
      version: 1,
    },
  }).data,
);

function reportAfterTerminalConsult(
  status: "completed" | "cancelled",
  referralState: "expert_response_received" | "not_referred",
) {
  return {
    ...referredReport,
    lifecycle: { ...referredReport.lifecycle!, referralState },
    referral: { ...referredReport.referral!, status },
    consults: [{
      id: status === "completed" ? 1 : 2,
      status,
      destination: referredReport.referral!.destination,
      reference: referredReport.referral!.reference,
      referralDate: referredReport.referral!.referralDate,
      responseDate: status === "completed" ? "2026-09-08" : null,
    }],
  };
}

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

function pickerReport(overrides: Record<string, unknown> = {}) {
  return {
    uuid: "target-report-uuid",
    referenceCode: "CG-2026-0007",
    barangay: "Mabini",
    farmerOrFarmOwnerName: "Pedro Search Farmer",
    submittedByName: "Ana Reporter",
    submittedAt: "2026-08-12T10:00:00.000Z",
    predictedDisease: "rust",
    imageStatus: "unavailable",
    reviewStatus: "submitted_unverified",
    ...overrides,
  };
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

const linkage = {
  isDuplicate: true,
  canonicalCase: {
    uuid: "original-report",
    referenceCode: "CG-2026-0002",
    submittedAt: "2026-07-20T10:00:00.000Z",
  },
  linkedBy: { uuid: "reviewer-1", name: "Maria Reviewer" },
  linkedAt: "2026-07-20T11:00:00.000Z",
  reason: "The cases may describe the same field observation.",
};

function withLinkage(overrides: Record<string, unknown> = {}) {
  vi.mocked(useReport).mockReturnValue(
    queryResult({ data: { ...report, canonicalLinkage: { ...linkage, ...overrides } } }),
  );
}

function withBlockedReason(linkBlockedReason: "closed" | "visit_completed") {
  vi.mocked(useReport).mockReturnValue(
    queryResult({
      data: {
        ...report,
        canonicalLinkage: {
          isDuplicate: false,
          canonicalCase: null,
          linkedBy: null,
          linkBlockedReason,
        },
      },
    }),
  );
}

function reportsListResult(
  reportsList: Array<ReturnType<typeof pickerReport>> = [],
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
  await user.click(screen.getByRole("radio", { name: /Document and monitor affected rows/ }));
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
  it("names the other reviewer and makes the decision form inert while they hold the case", () => {
    vi.mocked(useReviewClaim).mockReturnValue({ refused: true, takeOver: () => Promise.resolve(), release: () => Promise.resolve() });
    vi.mocked(useReport).mockReturnValue(queryResult({ data: { ...report, reviewClaim: {
      claimedBy: { uuid: "u2", name: "Maria Reviewer" }, claimedAt: "2026-11-23T06:14:00.000Z",
      expiresAt: "2026-11-23T06:19:00.000Z", heldByMe: false,
    } } }));
    renderPage();
    expect(screen.getByTestId("review-claim-banner")).toHaveTextContent("Being reviewed by Maria Reviewer since 2:14 PM");
    expect(document.getElementById("review-decision")).toHaveAttribute("inert");
    expect(screen.queryByRole("button", { name: "Take over" })).not.toBeInTheDocument();
  });

  it("shows the previous reviewer's handoff note and lets the holder step away with their own", async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useReviewClaim).mockReturnValue({ refused: false, takeOver: () => Promise.resolve(), release });
    vi.mocked(useReport).mockReturnValue(queryResult({ data: { ...report, reviewHandoff: {
      note: "Photos checked.", by: { uuid: "u2", name: "Maria Reviewer" }, at: "2026-11-23T06:14:00.000Z",
    } } }));
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={[{ pathname: `/reports/${report.uuid}`, state: { reviewQueue: {
      returnTo: "/reports", filters: {}, remainingIds: [], reviewedIds: [],
    } } }]}><Routes>
      <Route path={`/reports/${report.uuid}`} element={<CaseReviewPage />} />
      <Route path="/reports" element={<output data-testid="left-case">queue</output>} />
    </Routes></MemoryRouter>);

    expect(screen.getByTestId("review-handoff-banner")).toHaveTextContent("Maria Reviewer stepped away at 2:14 PM: Photos checked.");
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(screen.getByRole("button", { name: "Step away" }));
    await user.type(screen.getByLabelText("Note for the next reviewer"), "Waiting on the field contact.");
    await user.click(screen.getByRole("button", { name: "Release case" }));

    expect(release).toHaveBeenCalledWith("Waiting on the field contact.");
    expect(await screen.findByTestId("left-case")).toBeInTheDocument();
  });

  it("offers no step-away control to a reviewer who is locked out", async () => {
    vi.mocked(useReviewClaim).mockReturnValue({ refused: true, takeOver: () => Promise.resolve(), release: () => Promise.resolve() });
    renderPage();
    await userEvent.setup().click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByRole("link", { name: "Print case summary" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Step away" })).not.toBeInTheDocument();
  });

  it("leaves the decision form usable when nobody else holds the case", () => {
    renderPage();
    expect(screen.queryByTestId("review-claim-banner")).not.toBeInTheDocument();
    expect(document.getElementById("review-decision")).not.toHaveAttribute("inert");
  });

  it("preserves reviewed cases when navigating without confirming a decision", async () => {
    const user = userEvent.setup();
    function Destination() {
      const location = useLocation();
      return <output data-testid="next-queue">{JSON.stringify(location.state)}</output>;
    }
    render(<MemoryRouter initialEntries={[{ pathname: `/reports/${report.uuid}`, state: { reviewQueue: {
      returnTo: "/reports", filters: {}, remainingIds: ["next-a"], reviewedIds: ["already-reviewed"], loadedPosition: 3,
    } } }]}><Routes>
      <Route path={`/reports/${report.uuid}`} element={<CaseReviewPage />} />
      <Route path="/reports/next-a" element={<Destination />} />
    </Routes></MemoryRouter>);
    expect(screen.getByText(/Loaded position 3/)).toHaveTextContent("1 more in queue");
    await user.click(screen.getByRole("link", { name: "Next case" }));
    const nextQueue = JSON.parse(screen.getByTestId("next-queue").textContent!).reviewQueue;
    expect(nextQueue.reviewedIds).toEqual(["already-reviewed"]);
    expect(nextQueue.loadedPosition).toBe(4);
  });

  it.each([false, true])("does not claim an empty snapshot is an empty review queue (truncated: %s)", (snapshotTruncated) => {
    render(<MemoryRouter initialEntries={[{ pathname: `/reports/${report.uuid}`, state: { reviewQueue: {
      returnTo: "/reports", filters: {}, remainingIds: [], reviewedIds: [], snapshotTruncated,
    } } }]}><Routes><Route path="/reports/:reportId" element={<CaseReviewPage />} /></Routes></MemoryRouter>);
    expect(screen.getByText("0 more in queue")).toBeInTheDocument();
    expect(screen.queryByText(/left in Review/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Next case" })).not.toBeInTheDocument();
  });

  it("shows zero loaded cases without queue context", () => {
    renderPage();
    expect(screen.getByText("0 more in queue")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Next case" })).not.toBeInTheDocument();
  });

  it("shows the remaining queue count, Next case link, and missing fields", () => {
    vi.mocked(useReport).mockReturnValue(queryResult({ data: { ...report, cropAge: undefined, sugarcaneVariety: undefined, caneClass: undefined } }));
    render(
      <MemoryRouter initialEntries={[{ pathname: `/reports/${report.uuid}`, state: { reviewQueue: {
        returnTo: "/todo", filters: {}, remainingIds: [report.uuid, "next-a", "next-b"], reviewedIds: [],
      } } }]}>
        <Routes><Route path="/reports/:reportId" element={<CaseReviewPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText(/2 more in queue/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Next case" })).toHaveAttribute("href", "/reports/next-a");
    expect(screen.getByText("Not provided: variety, crop age, cane class")).toBeInTheDocument();
    expect(screen.queryByText("Crop age")).not.toBeInTheDocument();
  });

  it("does not carry image failures or administrative drafts into the next case", async () => {
    const user = userEvent.setup();
    const nextReport = { ...report, uuid: "next-case", referenceCode: "CG-NEXT", farmerOrFarmOwnerName: "Next farm owner" };
    vi.mocked(useReport).mockImplementation((id) => queryResult({ data: id === "next-case" ? nextReport : report }));
    const discard = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<MemoryRouter initialEntries={[`/reports/${report.uuid}`]}><Routes>
      <Route path="/reports/:reportId" element={<><CaseReviewPage /><Link to="/reports/next-case">Open other case</Link></>} />
    </Routes></MemoryRouter>);
    fireEvent.error(screen.getByRole("img", { name: `Submitted sugarcane photo for ${report.referenceCode}` }));
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(screen.getByRole("button", { name: "Correct case information" }));
    const correction = screen.getByRole("dialog", { name: "Correct case information" });
    await user.clear(within(correction).getByLabelText("Farmer or farm owner"));
    await user.type(within(correction).getByLabelText("Farmer or farm owner"), "Unsaved old-case correction");
    await user.click(within(correction).getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("link", { name: "Open other case" }));
    expect(screen.getByRole("heading", { level: 1, name: "CG-NEXT" })).toBeInTheDocument();
    expect(screen.queryByText("Image could not be loaded.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(screen.getByRole("button", { name: "Correct case information" }));
    expect(screen.getByLabelText("Farmer or farm owner")).toHaveValue("Next farm owner");
    discard.mockRestore();
  });

  it("shows when delivered advice was seen, in 12-hour Manila time", async () => {
    const user = userEvent.setup();
    const advised = (deliveryState: "delivered" | "acknowledged", acknowledgedAt: string | null) => ({
      ...report,
      advisory: { ...officeAdvisory, deliveryState, deliveredAt: "2026-09-20T01:00:00Z", acknowledgedAt },
    });
    vi.mocked(useReport).mockReturnValue(queryResult({ data: advised("acknowledged", "2026-09-20T06:30:00Z") }));
    const seen = renderPage();
    await user.click(screen.getByText("Record details"));
    expect(screen.getByText("Advice seen").parentElement).toHaveTextContent("2:30 PM");
    seen.unmount();

    vi.mocked(useReport).mockReturnValue(queryResult({ data: advised("delivered", null) }));
    renderPage();
    await user.click(screen.getByText("Record details"));
    expect(screen.getByText("Advice seen").parentElement).toHaveTextContent("Not seen yet");
  });

  it("blocks in-app navigation while the correction modal holds a dirty draft", async () => {
    const user = userEvent.setup();
    const router = createMemoryRouter([{
      element: <UnsavedWorkProvider><Outlet /></UnsavedWorkProvider>,
      children: [
        { path: "/reports/:reportId", element: <><CaseReviewPage /><Link to="/elsewhere">Leave case</Link></> },
        { path: "/elsewhere", element: <p>Elsewhere</p> },
      ],
    }], { initialEntries: [`/reports/${report.uuid}`] });
    render(<RouterProvider router={router} />);
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(screen.getByRole("button", { name: "Correct case information" }));
    const correction = screen.getByRole("dialog", { name: "Correct case information" });
    await user.type(within(correction).getByLabelText("Farmer or farm owner"), " edited");
    await user.click(screen.getByRole("link", { name: "Leave case", hidden: true }));
    expect(await screen.findByRole("dialog", { name: "Discard unsaved changes?" })).toBeInTheDocument();
    expect(screen.queryByText("Elsewhere")).not.toBeInTheDocument();
  });

  it("offers no decision jump for a Follow-Up case", () => {
    vi.mocked(useReport).mockReturnValue(queryResult({
      data: { ...report, firstReviewedAt: "2026-08-13T02:00:00.000Z", scheduledRevisit: true },
    }));
    renderPage();
    expect(screen.getByText("Follow-up planned")).toBeInTheDocument();
    expect(screen.queryByText("Needs decision")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Go to decision" })).not.toBeInTheDocument();
  });

  it("offers the decision jump for a case still under review", () => {
    vi.mocked(useReport).mockReturnValue(queryResult({
      data: { ...report, firstReviewedAt: "2026-08-13T02:00:00.000Z" },
    }));
    renderPage();
    expect(screen.getByText("Being reviewed")).toBeInTheDocument();
    expect(screen.queryByText("Needs decision")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Go to decision" })).toBeInTheDocument();
  });

  it.each(["completed", "cancelled"] as const)("shows a %s referral as read-only history without gating office review", async (status) => {
    const user = userEvent.setup();
    vi.mocked(useReport).mockReturnValue(queryResult({
      data: reportAfterTerminalConsult(status, "expert_response_received"),
    }));
    const save = vi.fn().mockResolvedValue(report);
    vi.mocked(useUpdateReportReview).mockReturnValue(mutationResult({ mutateAsync: save }));
    renderPage();
    expect(screen.getByRole("heading", { name: "Expert referral (historical)" })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /Refer to expert/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Record expert response")).not.toBeInTheDocument();
    expect(screen.queryByText("Request expert input")).not.toBeInTheDocument();
    expect(document.getElementById("referral-response-form")).toBeNull();
    expect(document.getElementById("referral-modal")).toBeNull();
    await chooseAdvisory(user);
    const dialog = screen.getByRole("form", { name: "Report Evidence Review" });
    await user.type(within(dialog).getByRole("textbox", { name: /Review notes/ }), "Office evidence review.");
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    await user.click(within(dialog).getByRole("button", { name: "Confirm decision" }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ notes: expect.stringContaining("Office evidence review.") }));
    expect(save.mock.calls[0][0].actionTaken).toBe("advisory_provided");
  });

  it("keeps the printable case summary in the More menu without a handoff note form", async () => {
    const user = userEvent.setup();
    renderPage();
    expect(screen.queryByRole("link", { name: "Print case summary" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "More" }));
    const actions = screen.getByRole("list", { name: "Case actions" });
    const summaryUrl = `${env.apiBaseUrl.replace(/\/$/, "")}/api/v1/reports/${report.uuid}/referral/summary`;
    expect(within(actions).getByRole("link", { name: "Print case summary" })).toHaveAttribute("href", summaryUrl);
    expect(within(actions).getByRole("link", { name: "Download case summary" })).toHaveAttribute("href", `${summaryUrl}?download=1`);
    expect(screen.queryByRole("heading", { name: "Expert referral (historical)" })).not.toBeInTheDocument();
    expect(screen.queryByText(/handoff note/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Destination")).not.toBeInTheDocument();
  });

  it("offers validated office advisories and excludes drafts and retired items", async () => {
    const user = userEvent.setup();
    vi.mocked(useAdvisories).mockReturnValue({
      data: [
        {
          uuid: "office-advisory-001",
          code: "ADV-OFFICE-OPS-001",
          title: "Document and monitor affected rows",
          content: "Mark the affected rows and record the date and visible changes.",
          status: "validated",
        },
        {
          uuid: "office-advisory-draft",
          code: "ADV-DRAFT-001",
          title: "Draft office guidance",
          content: "Not yet approved.",
          status: "draft",
        },
        {
          uuid: "office-advisory-retired",
          code: "ADV-RETIRED-001",
          title: "Retired office guidance",
          content: "No longer selectable.",
          status: "retired",
        },
      ],
      isError: false,
    } as unknown as ReturnType<typeof useAdvisories>);
    renderPage();

    await chooseAdvisory(user);

    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    const advisories = within(modal).getByRole("radiogroup", { name: "Advisory to send" });
    expect(within(advisories).getAllByRole("radio").map((radio) => radio.closest("label")?.textContent)).toEqual([
      "Document and monitor affected rowsADV-OFFICE-OPS-001",
    ]);
  });

  it("does not display the backend attention band", () => {
    vi.mocked(useReport).mockReturnValue(queryResult({
      data: { ...report, attentionBand: "red", attentionBandReasons: ["test-only backend detail"] },
    }));

    renderPage();

    expect(screen.queryByText(/Attention band/i)).not.toBeInTheDocument();
    expect(screen.queryByText("red")).not.toBeInTheDocument();
  });

  it("uses plain loading copy", () => {
    vi.mocked(useReport).mockReturnValue(queryResult({
      data: undefined,
      isPending: true,
      isSuccess: false,
    }));

    renderPage();

    expect(screen.getByText("Loading report...")).toBeInTheDocument();
  });

  it("renders future model evidence without dropping unknown class labels", () => {
    vi.mocked(useReport).mockReturnValue(queryResult({ data: {
      ...report, modelVersion: "v2-future", modelVersionRecognised: false,
      classScores: [{ label: "healthy", score: 0.2 }, { label: "new_class", score: 0.8 }],
    } }));
    renderPage();
    expect(screen.getByText(/Model version not recognised — evidence shown as submitted: v2-future/)).toBeInTheDocument();
    expect(screen.getByText("new_class (unrecognised class)")).toBeInTheDocument();
    expect(screen.getByText("80%")).toBeInTheDocument();
  });

  it("names an office case saved without an AI scan and claims no AI evidence for it", () => {
    const scanlessReport = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          image: {
            url: null,
            mime_type: null,
            size_bytes: null,
            source_type: null,
            source_width: null,
            source_height: null,
          },
          model: {
            predicted_label: null,
            confidence: null,
            class_scores: [],
            model_version: null,
            model_version_recognised: null,
            timings_ms: { preprocess: null, inference: null, total: null },
          },
          observations: {
            ...reportDetailDto.observations,
            symptom_keys: [],
            checklist_consistency: null,
          },
        },
      }).data,
    );
    vi.mocked(useReport).mockReturnValue(queryResult({ data: scanlessReport }));
    renderPage();

    const possibleCondition = screen.getByRole("region", { name: "Possible Condition" });
    expect(possibleCondition).toHaveTextContent("No AI scan");
    expect(possibleCondition).not.toHaveTextContent("Rust");
    expect(screen.queryByText(/AI-assisted result\./)).not.toBeInTheDocument();
    expect(screen.queryByText(/Model version not recognised/)).not.toBeInTheDocument();
    expect(screen.queryByText(/AI result agreement/)).not.toBeInTheDocument();
    expect(screen.queryByText(/The reporter said the AI result/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("img", { name: /Submitted sugarcane photo/i }),
    ).not.toBeInTheDocument();
  });

  it("renders the submitted photo, Possible Condition, observations, and review detail", async () => {
    const user = userEvent.setup();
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
    // The typed name appears in the farm facts and in the Farmer on this case panel.
    expect(screen.getAllByText("Juan Dela Cruz")).toHaveLength(2);
    const locationField = screen.getByText("Location").closest(".detail-field");
    expect(locationField).toHaveTextContent("Brgy. Balaytigui, Nasugbu, Batangas");
    expect(screen.getByRole("link", { name: "Open in Google Maps" })).toHaveAttribute(
      "href",
      expect.stringContaining("google.com/maps"),
    );
    expect(screen.queryByText("14.126, 120.6039")).not.toBeInTheDocument();
    expect(screen.queryByText("GPS")).not.toBeInTheDocument();
    expect(screen.queryByText("4.25 m")).not.toBeInTheDocument();
    expect(screen.getByText("PSR 86")).toBeInTheDocument();
    expect(screen.getByText("6 months")).toBeInTheDocument();
    expect(screen.getByText("12.5 ha")).toBeInTheDocument();
    expect(screen.getByText("42.75%")).toBeInTheDocument();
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
    // The concise summary is the live caution status; details remain in guidance.
    expect(screen.getByRole("status", { name: "Caution: Observations differ from result" })).toBeInTheDocument();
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
    expect(screen.getByText(/Dark whip-like growths/)).toBeInTheDocument();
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
    expect(screen.getByText(/AI-assisted result\./)).toBeInTheDocument();
    expect(within(possibleCondition).queryByText("93%")).not.toBeInTheDocument();
    expect(screen.queryByText("Decision-support only.")).not.toBeInTheDocument();

    // Reading order: photo, Possible Condition, field report, office decision.
    const photoHeading = screen.getByRole("heading", { name: "Submitted photo" });
    const conditionHeading = screen.getByRole("heading", { name: "Possible Condition" });
    const fieldReportHeading = screen.getByRole("heading", { name: "Field report" });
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
    expect(screen.getByText(/Location not available — offline no map/)).toBeInTheDocument();
    expect(screen.queryByText("GPS")).not.toBeInTheDocument();
    expect(screen.getAllByText("Not measured")).toHaveLength(2);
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
    expect(screen.getByText("Total plot area")).toBeInTheDocument();
    expect(screen.getByText("1.2 ha")).toBeInTheDocument();
    expect(screen.getByText("Affected ground area")).toBeInTheDocument();
    expect(screen.getByText("0.3 ha")).toBeInTheDocument();
    expect(screen.getByText("Affected portion")).toBeInTheDocument();
    expect(screen.getByText("25%")).toBeInTheDocument();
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
    expect(screen.getByText("0 ha")).toBeInTheDocument();
    expect(screen.getByText("0%")).toBeInTheDocument();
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
    expect(screen.getByText("0.004 ha")).toBeInTheDocument();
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
    const user = userEvent.setup();
    vi.mocked(useReport).mockReturnValue(queryResult({ data: {
      ...report,
      locationSource: "unavailable",
      reviewHandoff: { note: "Check farmer name.", by: { uuid: "u2", name: "Ana" }, at: "2026-11-23T06:14:00.000Z" },
    } }));
    withNearbyMatches();
    renderPage();

    const strip = screen.getByRole("region", { name: "Case cautions" });
    expect(within(strip).getByTestId("review-handoff-banner")).toHaveTextContent("Check farmer name.");
    expect(within(strip).queryByRole("button", { name: "Compare & link duplicate" })).not.toBeInTheDocument();
    expect(within(strip).queryByText(/Location unconfirmed/)).not.toBeInTheDocument();
    const chips = within(strip).getAllByRole("button").map((chip) => chip.textContent);
    expect(chips).toEqual([expect.stringMatching(/possible duplicate/), expect.stringMatching(/^\d cautions?$/)]);

    await user.click(within(strip).getByRole("button", { name: /^\d cautions?$/ }));
    expect(within(strip).getByText(/Location unconfirmed/)).toBeInTheDocument();
    await user.click(within(strip).getByRole("button", { name: /possible duplicate/ }));
    expect(within(strip).getByRole("button", { name: "Compare & link duplicate" })).toBeInTheDocument();
  });

  it("puts the read-only lock ahead of the handoff note and cautions", () => {
    vi.mocked(useReviewClaim).mockReturnValue({ refused: true, takeOver: () => Promise.resolve(), release: () => Promise.resolve() });
    vi.mocked(useReport).mockReturnValue(queryResult({ data: { ...report, locationSource: "unavailable" } }));
    renderPage();

    const strip = screen.getByRole("region", { name: "Case cautions" });
    expect(within(strip).getByTestId("review-claim-banner")).toBeInTheDocument();
    expect(within(strip).getByRole("button", { name: /^\d cautions?$/ })).toHaveAttribute("aria-expanded", "false");
  });

  it("keeps the case header on two lines of facts with the record actions in More", () => {
    renderPage();
    const header = screen.getByRole("banner");
    expect(within(header).getByRole("heading", { level: 1, name: report.referenceCode })).toBeInTheDocument();
    expect(within(header).getByText(`Reported by ${report.submittedByName}`)).toBeInTheDocument();
    expect(within(header).getByText("0 more in queue")).toBeInTheDocument();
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
    expect(within(timeline).getByText("Follow-up outcome")).toBeInTheDocument();
    expect(within(timeline).getByText("Improved")).toBeInTheDocument();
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
    const user = userEvent.setup();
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
    const user = userEvent.setup();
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
    const user = userEvent.setup();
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
    const user = userEvent.setup();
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
    const user = userEvent.setup();
    renderPage();

    await chooseAdvisory(user);
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });

    expect(within(modal).getByText(/Record treatment, pesticide, medicine, technical assistance, or other action details when applicable/i)).toBeInTheDocument();
    expect(within(modal).getByLabelText(/^Review notes/)).toHaveAttribute(
      "placeholder",
      "Describe the intervention or other action used, if applicable...",
    );
  });

  it("shows nearby matches at the top without opening any disclosure and compares side by side", async () => {
    const user = userEvent.setup();
    withNearbyMatches();
    renderPage();

    const strip = screen.getByRole("region", { name: /1 similar case reported nearby within 72 hours/i });
    expect(strip).toHaveTextContent("CG-2026-0002");
    expect(strip).toHaveTextContent("24 m away");
    expect(strip).toHaveTextContent("Possible Rust");
    expect(strip).toHaveTextContent("Lumbangan");
    expect(strip).toHaveTextContent("Jul 20, 2026, 6:00 PM");
    // The strip sits above the evidence and the decision form.
    const decision = screen.getByRole("form", { name: "Report Evidence Review" });
    expect(strip.compareDocumentPosition(decision) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(within(strip).getByRole("button", { name: "Compare & link duplicate" }));

    const modal = screen.getByRole("dialog", { name: "Compare with original case" });
    const mine = within(modal).getByRole("region", { name: /^This case/ });
    const original = within(modal).getByRole("region", { name: /^Original case/ });
    expect(mine).toHaveTextContent(report.referenceCode);
    expect(original).toHaveTextContent("CG-2026-0002");
    expect(original).toHaveTextContent("Roberto Mendoza");
    expect(original).toHaveTextContent("Lumbangan");
    expect(original).toHaveTextContent("Rust");
    expect(original).toHaveTextContent("Jul 20, 2026, 6:00 PM");
    expect(original).toHaveTextContent("Elena Reyes");
    expect(original).toHaveTextContent("Needs Review");
    expect(original).toHaveTextContent("24 m away");
    // Comparing never navigates away from the case under review.
    expect(screen.getByRole("heading", { level: 1, name: report.referenceCode })).toBeInTheDocument();
  });

  it("uses plain wording and never shows a raw case ID by default", async () => {
    const user = userEvent.setup();
    withNearbyMatches();
    renderPage();
    await user.click(screen.getByRole("button", { name: "Compare & link duplicate" }));
    const modal = screen.getByRole("dialog", { name: "Compare with original case" });

    expect(document.body).not.toHaveTextContent(/canonical/i);
    expect(modal).not.toHaveTextContent("original-report");
    expect(within(modal).queryByLabelText("Case reference")).not.toBeVisible();
    expect(within(modal).getByText("Advanced: paste a case reference")).toBeInTheDocument();
  });

  it("hides the match strip for this page view when the reviewer says it is not a duplicate", async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn();
    vi.mocked(useLinkDuplicateReport).mockReturnValue(duplicateMutationResult({ mutateAsync }));
    withNearbyMatches();
    renderPage();

    await user.click(screen.getByRole("button", { name: "Not a duplicate" }));

    expect(screen.queryByRole("region", { name: /similar case/i })).not.toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
    // The Step-1 card still offers the comparison, with the match count.
    expect(screen.getByRole("button", { name: /Mark as duplicate of an existing case/ })).toBeInTheDocument();
  });

  it("links without closing the duplicate case by default", async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn().mockResolvedValue(report);
    vi.mocked(useLinkDuplicateReport).mockReturnValue(duplicateMutationResult({ mutateAsync }));
    withNearbyMatches();
    renderPage();

    await user.click(screen.getByRole("button", { name: "Compare & link duplicate" }));
    const modal = screen.getByRole("dialog", { name: "Compare with original case" });
    await user.type(
      within(modal).getByLabelText(/^Reason \(optional\)/),
      " The cases may describe the same field observation. ",
    );
    expect(within(modal).getByRole("checkbox", { name: "Also close this duplicate case" })).not.toBeChecked();
    await user.click(within(modal).getByRole("button", { name: "Link as duplicate of CG-2026-0002" }));

    expect(mutateAsync).toHaveBeenCalledWith({
      canonicalReportUuid: "original-report",
      reason: "The cases may describe the same field observation.",
      expectedVersion: report.reviewVersion,
      closeDuplicate: false,
    });
    expect(screen.queryByRole("dialog", { name: "Compare with original case" })).not.toBeInTheDocument();
    expect(await screen.findByText(/Marked as a duplicate of CG-2026-0002\. The submitted record remains preserved/)).toBeInTheDocument();
  });

  it("sends close_duplicate when the reviewer also closes the duplicate case", async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn().mockResolvedValue(report);
    vi.mocked(useLinkDuplicateReport).mockReturnValue(duplicateMutationResult({ mutateAsync }));
    withNearbyMatches();
    renderPage();

    await user.click(screen.getByRole("button", { name: "Compare & link duplicate" }));
    const modal = screen.getByRole("dialog", { name: "Compare with original case" });
    await user.click(within(modal).getByRole("checkbox", { name: "Also close this duplicate case" }));
    await user.click(within(modal).getByRole("button", { name: "Link as duplicate of CG-2026-0002" }));

    expect(mutateAsync).toHaveBeenCalledWith({
      canonicalReportUuid: "original-report",
      reason: undefined,
      expectedVersion: report.reviewVersion,
      closeDuplicate: true,
    });
    expect(await screen.findByText(/Marked as a duplicate of CG-2026-0002 and closed/)).toBeInTheDocument();
  });

  it("switches between nearby matches without leaving the comparison", async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn().mockResolvedValue(report);
    vi.mocked(useLinkDuplicateReport).mockReturnValue(duplicateMutationResult({ mutateAsync }));
    withNearbyMatches([
      nearbyMatch(),
      nearbyMatch({ uuid: "second-report", referenceCode: "CG-2026-0003", distanceMeters: 61, farmerOrFarmOwnerName: null }),
    ]);
    renderPage();

    expect(screen.getByRole("region", { name: /2 similar cases reported nearby/i })).toHaveTextContent("+1 more");
    await user.click(screen.getByRole("button", { name: "Compare & link duplicate" }));
    const modal = screen.getByRole("dialog", { name: "Compare with original case" });
    expect(within(modal).getByRole("radio", { name: /CG-2026-0002/ })).toBeChecked();

    await user.click(within(modal).getByRole("radio", { name: /CG-2026-0003/ }));
    expect(within(modal).getByRole("region", { name: /^Original case/ })).toHaveTextContent("Not provided");
    await user.click(within(modal).getByRole("button", { name: "Link as duplicate of CG-2026-0003" }));

    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ canonicalReportUuid: "second-report" }));
  });

  it("opens the comparison from the Step-1 duplicate card without choosing a review action", async () => {
    const user = userEvent.setup();
    const reviewMutate = vi.fn();
    vi.mocked(useUpdateReportReview).mockReturnValue(mutationResult({ mutateAsync: reviewMutate }));
    withNearbyMatches();
    renderPage();

    const card = screen.getByRole("button", { name: /Mark as duplicate of an existing case/ });
    expect(card).toHaveTextContent("1 nearby match");
    await user.click(card);

    expect(screen.getByRole("dialog", { name: "Compare with original case" })).toBeInTheDocument();
    for (const radio of screen.getAllByRole("radio", { name: /Send someone|Provide Advisory|No Further Action/ })) {
      expect(radio).not.toBeChecked();
    }
    expect(reviewMutate).not.toHaveBeenCalled();
  });

  it("offers the Step-1 duplicate card with no matches and a disabled link until a case is chosen", async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn();
    vi.mocked(useLinkDuplicateReport).mockReturnValue(duplicateMutationResult({ mutateAsync }));
    renderPage();

    expect(screen.queryByRole("region", { name: /similar case/i })).not.toBeInTheDocument();
    const card = screen.getByRole("button", { name: /Mark as duplicate of an existing case/ });
    expect(card).not.toHaveTextContent("nearby match");
    await user.click(card);
    const modal = screen.getByRole("dialog", { name: "Compare with original case" });

    expect(within(modal).getByText("Choose an original case to compare.")).toBeInTheDocument();
    expect(within(modal).getByRole("combobox", { name: "Search cases" })).toBeInTheDocument();
    expect(within(modal).getByRole("button", { name: "Link as duplicate" })).toBeDisabled();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("links to a case found by search and compares it first", async () => {
    const user = userEvent.setup();
    vi.mocked(useReports).mockReturnValue(reportsListResult([pickerReport()]));
    const mutateAsync = vi.fn().mockResolvedValue(report);
    vi.mocked(useLinkDuplicateReport).mockReturnValue(duplicateMutationResult({ mutateAsync }));
    renderPage();

    await user.click(screen.getByRole("button", { name: /Mark as duplicate of an existing case/ }));
    const modal = screen.getByRole("dialog", { name: "Compare with original case" });
    await user.click(within(modal).getByRole("combobox", { name: "Search cases" }));
    await user.click(await within(modal).findByRole("option", { name: /CG-2026-0007/ }));

    const original = within(modal).getByRole("region", { name: /^Original case/ });
    expect(original).toHaveTextContent("CG-2026-0007");
    expect(original).toHaveTextContent("Pedro Search Farmer");
    expect(original).toHaveTextContent("Mabini");
    expect(modal).not.toHaveTextContent("target-report-uuid");
    await user.click(within(modal).getByRole("button", { name: "Link as duplicate of CG-2026-0007" }));

    expect(mutateAsync).toHaveBeenCalledWith({
      canonicalReportUuid: "target-report-uuid",
      reason: undefined,
      expectedVersion: report.reviewVersion,
      closeDuplicate: false,
    });
  });

  it("excludes the case under review from case search results", async () => {
    const user = userEvent.setup();
    const current = pickerReport({ uuid: report.uuid, referenceCode: report.referenceCode });
    const other = pickerReport();
    vi.mocked(useReports).mockReturnValue(reportsListResult([current, other]));
    renderPage();

    await user.click(screen.getByRole("button", { name: /Mark as duplicate of an existing case/ }));
    const modal = screen.getByRole("dialog", { name: "Compare with original case" });
    await user.click(within(modal).getByRole("combobox", { name: "Search cases" }));

    expect(await within(modal).findByRole("option", { name: /CG-2026-0007/ })).toBeInTheDocument();
    expect(
      within(modal).queryByRole("option", { name: new RegExp(report.referenceCode) }),
    ).not.toBeInTheDocument();
  });

  it("links with a pasted case reference from the advanced fallback", async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn().mockResolvedValue(report);
    vi.mocked(useLinkDuplicateReport).mockReturnValue(duplicateMutationResult({ mutateAsync }));
    renderPage();

    await user.click(screen.getByRole("button", { name: /Mark as duplicate of an existing case/ }));
    const modal = screen.getByRole("dialog", { name: "Compare with original case" });
    await user.click(within(modal).getByText("Advanced: paste a case reference"));
    await user.type(
      within(modal).getByLabelText("Case reference"),
      "123e4567-e89b-12d3-a456-426614174000",
    );
    await user.click(within(modal).getByRole("button", { name: "Link as duplicate" }));

    expect(mutateAsync).toHaveBeenCalledWith({
      canonicalReportUuid: "123e4567-e89b-12d3-a456-426614174000",
      reason: undefined,
      expectedVersion: report.reviewVersion,
      closeDuplicate: false,
    });
  });

  it.each([
    [409, undefined, /already linked to a different original case/i],
    [422, { report: ["This case already has linked duplicates of its own."] }, /already has linked duplicates of its own/i],
    [422, { case_state: ["Duplicate links can only be changed while a case is open."] }, /case is closed/i],
    [423, undefined, /Another reviewer is reviewing this case, so it cannot be closed right now/i],
    [403, undefined, /do not have permission to link duplicate cases/i],
  ])("explains a %s link failure inline and keeps the comparison open", async (status, errors, message) => {
    const user = userEvent.setup();
    withNearbyMatches();
    vi.mocked(useLinkDuplicateReport).mockReturnValue(
      duplicateMutationResult({
        error: new ApiError("The duplicate could not be recorded.", { status, errors }),
        isError: true,
      }),
    );
    renderPage();

    await user.click(screen.getByRole("button", { name: "Compare & link duplicate" }));
    const modal = screen.getByRole("dialog", { name: "Compare with original case" });

    expect(within(modal).getByRole("alert")).toHaveTextContent(message);
    expect(within(modal).queryByText(/service is unavailable/i)).not.toBeInTheDocument();
    expect(within(modal).getByRole("region", { name: /^Original case/ })).toHaveTextContent("CG-2026-0002");
  });

  it("offers a refresh after a stale-version conflict", async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    vi.mocked(useReport).mockReturnValue(queryResult({ refetch }));
    withNearbyMatches();
    vi.mocked(useLinkDuplicateReport).mockReturnValue(
      duplicateMutationResult({ error: new ApiError("Conflict", { status: 409 }), isError: true }),
    );
    renderPage();

    await user.click(screen.getByRole("button", { name: "Compare & link duplicate" }));
    await user.click(within(screen.getByRole("dialog", { name: "Compare with original case" })).getByRole("button", { name: "Refresh case" }));

    expect(refetch).toHaveBeenCalled();
  });

  it("closes the comparison with Escape and returns focus to the control that opened it", async () => {
    const user = userEvent.setup();
    withNearbyMatches();
    renderPage();

    const compare = screen.getByRole("button", { name: "Compare & link duplicate" });
    await user.click(compare);
    expect(screen.getByRole("dialog", { name: "Compare with original case" })).toBeInTheDocument();
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog", { name: "Compare with original case" })).not.toBeInTheDocument();
    expect(compare).toHaveFocus();
  });

  it("keeps Tab focus inside the comparison", async () => {
    const user = userEvent.setup();
    withNearbyMatches();
    renderPage();
    await user.click(screen.getByRole("button", { name: "Compare & link duplicate" }));
    const modal = screen.getByRole("dialog", { name: "Compare with original case" });

    for (let step = 0; step < 24; step += 1) {
      await user.tab();
      expect(modal).toContainElement(document.activeElement as HTMLElement);
    }
    for (let step = 0; step < 24; step += 1) {
      await user.tab({ shift: true });
      expect(modal).toContainElement(document.activeElement as HTMLElement);
    }
  });

  it("shows the linked banner at the top with the original case link and removes the link", async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn().mockResolvedValue(report);
    vi.mocked(useUnlinkDuplicateReport).mockReturnValue(duplicateUnlinkMutationResult({ mutateAsync }));
    withNearbyMatches();
    withLinkage();
    renderPage();

    const banner = screen.getByRole("status", { name: /Marked as duplicate of CG-2026-0002/ });
    expect(within(banner).getByRole("link", { name: "CG-2026-0002" })).toHaveAttribute("href", "/reports/original-report");
    expect(banner).toHaveTextContent("Linked by Maria Reviewer · Jul 20, 2026, 7:00 PM");
    expect(banner).toHaveTextContent("Reason: The cases may describe the same field observation.");
    expect(banner).not.toHaveTextContent(/canonical/i);
    // The banner replaces the match strip, the Step-1 card, and the bottom-disclosure summary.
    expect(screen.queryByRole("region", { name: /similar case/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Mark as duplicate of an existing case/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Linked as a possible duplicate")).not.toBeInTheDocument();
    const decision = screen.getByRole("form", { name: "Report Evidence Review" });
    expect(banner.compareDocumentPosition(decision) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(within(banner).getByRole("button", { name: "Remove duplicate link" }));

    expect(mutateAsync).toHaveBeenCalledWith({ expectedVersion: report.reviewVersion });
    expect(await screen.findByText(/Duplicate link removed\. The submitted record remains preserved/)).toBeInTheDocument();
  });

  it("explains a failed link removal inside the banner", () => {
    withLinkage();
    vi.mocked(useUnlinkDuplicateReport).mockReturnValue(
      duplicateUnlinkMutationResult({ error: new ApiError("Blocked", { status: 422 }), isError: true }),
    );
    renderPage();

    expect(screen.getByRole("alert")).toHaveTextContent(/cannot be removed while the case is closed or its field visit is completed/i);
  });

  it.each([
    ["closed" as const, /This case is closed\. Reopen it to change duplicate links\./],
    ["visit_completed" as const, /field visit is completed, so duplicate links can no longer change/],
  ])("disables linking upfront when the server reports %s", async (reason, message) => {
    const user = userEvent.setup();
    withNearbyMatches();
    withBlockedReason(reason);
    renderPage();

    const strip = screen.getByRole("region", { name: /similar case/i });
    expect(within(strip).getByRole("button", { name: "Compare & link duplicate" })).toBeDisabled();
    expect(strip).toHaveTextContent(message);
    const card = screen.getByRole("button", { name: /Mark as duplicate of an existing case/ });
    expect(card).toBeDisabled();
    expect(card).toHaveTextContent(message);
    await user.click(card);
    expect(screen.queryByRole("dialog", { name: "Compare with original case" })).not.toBeInTheDocument();
  });

  it("disables linking upfront while another reviewer holds the case", async () => {
    vi.mocked(useReviewClaim).mockReturnValue({ refused: true, takeOver: () => Promise.resolve(), release: () => Promise.resolve() });
    withNearbyMatches();
    renderPage();
    // The lock leads the attention strip; the duplicate match waits behind its chip.
    await userEvent.setup().click(screen.getByRole("button", { name: /possible duplicate/ }));

    expect(screen.getByRole("button", { name: "Compare & link duplicate" })).toBeDisabled();
    expect(screen.getByRole("region", { name: /similar case/i })).toHaveTextContent(/Another reviewer is reviewing this case\. Linking is unavailable/);
    expect(screen.getByRole("button", { name: /Mark as duplicate of an existing case/ })).toBeDisabled();
  });

  it("disables removing a link once the case is closed", () => {
    withLinkage({ linkBlockedReason: "closed" });
    renderPage();

    expect(screen.getByRole("button", { name: "Remove duplicate link" })).toBeDisabled();
    expect(screen.getByRole("status", { name: /Marked as duplicate/ })).toHaveTextContent(/This case is closed\. Reopen it to change duplicate links/);
  });

  it("can remove a preserved duplicate relationship with the current version", async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn();
    vi.mocked(useReport).mockReturnValue(
      queryResult({
        data: {
          ...report,
          canonicalLinkage: {
            isDuplicate: true,
            canonicalCase: {
              uuid: "canonical-report",
              referenceCode: "CG-2026-0002",
              submittedAt: "2026-07-20T10:00:00.000Z",
            },
            linkedBy: { uuid: "reviewer-1", name: "Maria Reviewer" },
            linkedAt: "2026-07-20T11:00:00.000Z",
            reason: "The cases may describe the same field observation.",
          },
        },
      }),
    );
    vi.mocked(useUnlinkDuplicateReport).mockReturnValue(
      duplicateUnlinkMutationResult({ mutateAsync }),
    );
    renderPage();

    await user.click(screen.getByRole("button", { name: "Remove duplicate link" }));

    expect(mutateAsync).toHaveBeenCalledWith({ expectedVersion: report.reviewVersion });
  });

  it("requires a field reporter when field validation is selected", async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn();
    vi.mocked(useUpdateReportReview).mockReturnValue(mutationResult({ mutateAsync }));
    renderPage();

    await user.click(screen.getByRole("radio", { name: "Send someone" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    await user.click(within(modal).getByRole("button", { name: "Next" }));
    await user.click(within(modal).getByRole("button", { name: "Confirm decision" }));

    expect(screen.getAllByText(/Select a Field Inspector before saving/i).length).toBeGreaterThan(0);
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("saves an immediate assignment with an optional target date and same-person warning", async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn().mockResolvedValue(report);
    vi.mocked(useFieldReporters).mockReturnValue({
      data: [{ uuid: report.submitterUuid!, name: report.submittedByName }],
      isError: false,
    } as ReturnType<typeof useFieldReporters>);
    vi.mocked(useUpdateReportReview).mockReturnValue(mutationResult({ mutateAsync }));
    renderPage();

    await user.click(screen.getByRole("radio", { name: "Send someone" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    await user.selectOptions(
      within(modal).getByLabelText("Field Inspector assignee"),
      report.submitterUuid!,
    );
    expect(within(modal).getByText(/original submitter is also the field validator/i)).toBeInTheDocument();
    await user.click(within(modal).getByRole("button", { name: "Next" }));
    await user.click(within(modal).getByRole("button", { name: "Confirm decision" }));

    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      verificationOutcome: "not_determined",
      caseState: "open",
      fieldValidationState: "assigned",
      fieldValidationAssigneeUuid: report.submitterUuid,
      fieldValidationTargetDate: null,
    }));
  });

  it("requires a note when evidence cannot be verified", async () => {
    const mutateAsync = vi.fn();
    vi.mocked(useUpdateReportReview).mockReturnValue(
      mutationResult({ mutateAsync }),
    );
    const user = userEvent.setup();
    renderPage();

    await chooseAdvisory(user);
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });

    await user.selectOptions(
      within(modal).getByLabelText("Verification Outcome"),
      "unable_to_verify",
    );
    await user.click(within(modal).getByRole("button", { name: "Next" }));
    await user.click(within(modal).getByRole("button", { name: "Confirm decision" }));

    expect(
      screen.getAllByText(/Add a note explaining why/i).length,
    ).toBeGreaterThan(0);
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("keeps decision validation inline and prefixes document title on failure", async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn();
    vi.mocked(useUpdateReportReview).mockReturnValue(
      mutationResult({ mutateAsync }),
    );
    renderPage();

    await chooseAdvisory(user);
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    await user.selectOptions(
      within(modal).getByLabelText("Verification Outcome"),
      "unable_to_verify",
    );
    await user.click(within(modal).getByRole("button", { name: "Next" }));
    await user.click(within(modal).getByRole("button", { name: "Confirm decision" }));

    // The draft remains inline with its validation message; nothing is sent.
    expect(
      within(modal).getByText(/Add a note explaining why/i),
    ).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByRole("form", { name: "Report Evidence Review" })).toBeInTheDocument();
    expect(document.title).toMatch(/^Error: /);
  });

  it("saves with the loaded version and stays on the case after success", async () => {
    const mutateAsync = vi.fn().mockResolvedValue(report);
    vi.mocked(useUpdateReportReview).mockReturnValue(
      mutationResult({ mutateAsync }),
    );
    const user = userEvent.setup();
    renderPage();

    await chooseAdvisory(user);
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    await user.selectOptions(
      within(modal).getByLabelText("Staff-Classified Condition"),
      "smut",
    );
    await user.type(
      within(modal).getByLabelText(/^Review notes/),
      "Field evidence reviewed.",
    );
    await user.click(within(modal).getByRole("button", { name: "Next" }));
    await user.click(
      within(modal).getByRole("button", { name: "Confirm decision" }),
    );

    expect(mutateAsync).toHaveBeenCalledWith({
      notes: "Field evidence reviewed.",
      authorityClassifiedCondition: "smut",
      verificationOutcome: "not_determined",
      actionTaken: "advisory_provided",
      advisoryUuid: officeAdvisory.uuid,
      expectedVersion: report.reviewVersion,
    });
    expect(
      await screen.findByText(`${report.referenceCode} — Review confirmed.`),
    ).toBeInTheDocument();
    // The reviewer stays on the case instead of returning to the queue.
    expect(screen.queryByText("Returned to report queue")).not.toBeInTheDocument();
  });

  it("shows field validation and stale-review conflicts distinctly", async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    vi.mocked(useReport).mockReturnValue(queryResult({ refetch }));
    vi.mocked(useUpdateReportReview).mockReturnValue(
      mutationResult({
        error: new ApiError("Invalid", {
          status: 422,
          errors: { notes: ["The notes field is required."] },
        }),
        isError: true,
      }),
    );
    const { rerender } = renderPage();
    // The failure is reported beside the inline confirmation.
    await chooseAdvisory(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    expect(within(modal).getByText("The notes field is required.")).toBeInTheDocument();

    vi.mocked(useUpdateReportReview).mockReturnValue(
      mutationResult({
        error: new ApiError("Conflict", { status: 409 }),
        isError: true,
      }),
    );
    rerender(
      <MemoryRouter initialEntries={[`/reports/${report.uuid}`]}>
        <Routes>
          <Route path="/reports/:reportId" element={<CaseReviewPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(within(modal).getByText(/Another reviewer saved this report/i)).toBeInTheDocument();

    // A failed comparison read keeps the draft and offers an explicit retry.
    await user.click(await within(modal).findByRole("button", { name: "Try loading the latest version again" }));
    expect(refetch).toHaveBeenCalledTimes(2);
  });

  it("prevents a duplicate save while a review is pending", async () => {
    const user = userEvent.setup();
    const { rerender } = renderPage();
    await chooseAdvisory(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    vi.mocked(useUpdateReportReview).mockReturnValue(
      mutationResult({ isPending: true }),
    );
    rerender(
      <MemoryRouter initialEntries={[`/reports/${report.uuid}`]}>
        <Routes>
          <Route path="/reports/:reportId" element={<CaseReviewPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    expect(
      within(modal).getByRole("button", { name: "Saving decision..." }),
    ).toBeDisabled();
  });

  it("keeps an over-long draft inline without saving", async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn();
    vi.mocked(useUpdateReportReview).mockReturnValue(
      mutationResult({ mutateAsync }),
    );
    renderPage();

    await chooseAdvisory(user);
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    // One change event (not per-keystroke typing) keeps the 1,001-char
    // draft fast under test; the component sees the same final value.
    fireEvent.change(within(modal).getByLabelText(/^Review notes/), {
      target: { value: "x".repeat(1001) },
    });
    await user.click(within(modal).getByRole("button", { name: "Next" }));
    await user.click(within(modal).getByRole("button", { name: "Confirm decision" }));

    // The draft remains inline with its note-length error.
    expect(
      within(modal).getByText(/Review notes must be 1,000 characters or fewer/i),
    ).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByRole("form", { name: "Report Evidence Review" })).toBeInTheDocument();
  });

  it("shows a stale-review conflict with explicit reconciliation inline", async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    vi.mocked(useReport).mockReturnValue(queryResult({ refetch }));
    vi.mocked(useUpdateReportReview).mockReturnValue(
      mutationResult({
        error: new ApiError("Conflict", { status: 409 }),
        isError: true,
      }),
    );
    renderPage();

    await chooseAdvisory(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });

    expect(
      within(modal).getByText(/Another reviewer saved this report/i),
    ).toBeInTheDocument();
    // The stale draft cannot be resubmitted against a merely refreshed token.
    expect(
      within(modal).getByRole("button", { name: "Confirm decision" }),
    ).toBeDisabled();
    await user.click(
      await within(modal).findByRole("button", { name: "Try loading the latest version again" }),
    );
    expect(refetch).toHaveBeenCalledTimes(2);
  });

  it("offers a first-open status retry without blocking the evidence", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    const reset = vi.fn();
    vi.mocked(useOpenCase).mockReturnValue({
      mutate,
      reset,
      isError: true,
      isPending: false,
    } as never);
    renderPage();

    expect(screen.getByRole("heading", { level: 1, name: report.referenceCode })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Evidence Summary" })).toBeInTheDocument();
    const alert = screen.getByText(/first-review status was not recorded/i).closest("[role='alert']") as HTMLElement;
    expect(alert).not.toHaveTextContent(/review lock version/i);

    const attemptsBeforeRetry = mutate.mock.calls.length;
    await user.click(within(alert).getByRole("button", { name: "Retry status update" }));

    expect(reset).toHaveBeenCalledTimes(1);
    expect(mutate).toHaveBeenCalledTimes(attemptsBeforeRetry + 1);
  });

  it("disables the inline decision controls while saving and sends one request", async () => {
    const user = userEvent.setup();
    const savePromise = new Promise(() => {});
    const mutateAsync = vi.fn().mockReturnValue(savePromise);
    vi.mocked(useUpdateReportReview).mockReturnValue(
      mutationResult({ mutateAsync }),
    );
    const { rerender } = renderPage();

    await chooseAdvisory(user);
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    await user.click(within(modal).getByRole("button", { name: "Next" }));
    await user.click(within(modal).getByRole("button", { name: "Confirm decision" }));
    expect(mutateAsync).toHaveBeenCalledTimes(1);

    // While the save is in flight the decision controls lock.
    vi.mocked(useUpdateReportReview).mockReturnValue(
      mutationResult({ mutateAsync, isPending: true }),
    );
    rerender(
      <MemoryRouter initialEntries={[`/reports/${report.uuid}`]}>
        <Routes>
          <Route path="/reports/:reportId" element={<CaseReviewPage />} />
          <Route path="/reports" element={<p>Returned to report queue</p>} />
        </Routes>
      </MemoryRouter>,
    );
    const pendingModal = screen.getByRole("form", { name: "Report Evidence Review" });
    expect(within(pendingModal).getByRole("button", { name: "Saving decision..." })).toBeDisabled();
    // The reviewer stays on the confirmation step so its outcome cannot be hidden.
    await user.click(within(pendingModal).getByRole("button", { name: "Back" }));
    expect(within(pendingModal).getByRole("heading", { name: "Review Summary" })).toBeInTheDocument();
    expect(within(pendingModal).queryByLabelText("Staff-Classified Condition")).not.toBeInTheDocument();

    // A second click on the locked submit sends nothing more.
    await user.click(within(pendingModal).getByRole("button", { name: "Saving decision..." }));
    expect(mutateAsync).toHaveBeenCalledTimes(1);
  });

  it("keeps cached detail visible and offers retry after a failed refresh", async () => {
    const refetch = vi.fn();
    vi.mocked(useReport).mockReturnValue(
      queryResult({
        error: new ApiError("Unavailable", { status: 503 }),
        isError: true,
        isRefetchError: true,
        refetch,
      }),
    );
    const user = userEvent.setup();
    renderPage();

    expect(screen.getByText(report.referenceCode)).toBeInTheDocument();
    expect(
      screen.getByText(/previously loaded report remains visible/i),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Retry report refresh" }),
    );
    expect(refetch).toHaveBeenCalledOnce();
  });

  it("distinguishes rate-limited and malformed review responses", async () => {
    const user = userEvent.setup();
    vi.mocked(useUpdateReportReview).mockReturnValue(
      mutationResult({
        error: new ApiError("Slow down", { status: 429 }),
        isError: true,
      }),
    );
    const { rerender } = renderPage();
    await chooseAdvisory(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    expect(within(modal).getByText(/too many review attempts/i)).toBeInTheDocument();

    vi.mocked(useUpdateReportReview).mockReturnValue(
      mutationResult({
        error: new ZodError([]),
        isError: true,
      }),
    );
    rerender(
      <MemoryRouter initialEntries={[`/reports/${report.uuid}`]}>
        <Routes>
          <Route path="/reports/:reportId" element={<CaseReviewPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(
      within(modal).getByText(/server returned an unexpected response/i),
    ).toBeInTheDocument();
  });

  it("states the pending decision as plain sentences", async () => {
    const user = userEvent.setup();
    renderPage();

    // Moving to the action's fields never shows validation messages; they wait for Save.
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("heading", { name: "Action details" })).toBeInTheDocument();
    expect(screen.queryByText("Choose what should happen next.")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(screen.getByText("Choose what should happen next.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Back" }));
    await chooseAdvisory(user);
    await user.click(screen.getByRole("button", { name: "Next" }));
    const summary = screen.getByRole("region", { name: "Review Summary" });
    expect(within(summary).getAllByText(/Provide Advisory or Assistance/).length).toBeGreaterThan(0);
    expect(within(summary).getByText(/the case stays open/i)).toBeInTheDocument();
    expect(within(summary).getByText(/Staff finding: not classified, not determined;/)).toBeInTheDocument();
    expect(within(summary).getByText("Review notes: none")).toBeInTheDocument();

    // The summary tracks each pending choice before confirmation.
    await user.click(screen.getByRole("button", { name: "Back" }));
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    await user.selectOptions(within(modal).getByLabelText("Staff-Classified Condition"), "smut");
    await user.selectOptions(within(modal).getByLabelText("Verification Outcome"), "verified");
    await user.type(within(modal).getByLabelText(/^Review notes/), "Leaf samples collected.");
    await user.click(screen.getByRole("button", { name: "Next" }));

    // The read-only summary reflects the current inline draft, note text included.
    const updated = screen.getByRole("region", { name: "Review Summary" });
    expect(within(updated).getByText(/Staff finding: Sugarcane Smut, verified;/)).toBeInTheDocument();
    expect(within(updated).getByText("Review notes")).toBeInTheDocument();
    expect(within(updated).getByRole("blockquote")).toHaveTextContent("Leaf samples collected.");
  });

  it("distinguishes missing, forbidden, and rate-limited reports", () => {
    vi.mocked(useReport).mockReturnValue(
      queryResult({ data: null, isSuccess: true }),
    );
    const { rerender } = renderPage();
    expect(screen.getByText(/does not exist/i)).toBeInTheDocument();

    vi.mocked(useReport).mockReturnValue(
      queryResult({
        data: report,
        error: new ApiError("Forbidden", { status: 403 }),
        isError: true,
        isRefetchError: true,
        isSuccess: false,
      }),
    );
    rerender(
      <MemoryRouter initialEntries={[`/reports/${report.uuid}`]}>
        <Routes>
          <Route path="/reports/:reportId" element={<CaseReviewPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText(/does not have access/i)).toBeInTheDocument();
    expect(screen.queryByText(report.referenceCode)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Try again" }),
    ).not.toBeInTheDocument();

    vi.mocked(useReport).mockReturnValue(
      queryResult({
        data: undefined,
        error: new ApiError("Slow down", { status: 429 }),
        isError: true,
        isSuccess: false,
      }),
    );
    rerender(
      <MemoryRouter initialEntries={[`/reports/${report.uuid}`]}>
        <Routes>
          <Route path="/reports/:reportId" element={<CaseReviewPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText(/too many requests/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Try again" }),
    ).toBeInTheDocument();
  });


  it("keeps case information correction in the case actions, outside the decision", async () => {
    const user = userEvent.setup();
    withNearbyMatches();
    renderPage();
    await chooseAdvisory(user);
    await user.click(screen.getByRole("button", { name: "Next" }));

    await user.click(screen.getByRole("button", { name: "More" }));
    const moreActions = screen.getByRole("list", { name: "Case actions" });
    const decision = screen.getByRole("region", { name: "Review Summary" });
    expect(
      within(decision).queryByRole("button", { name: "Correct case information" }),
    ).not.toBeInTheDocument();
    expect(
      within(moreActions).getByRole("button", { name: "Correct case information" }),
    ).toBeInTheDocument();
    // Duplicate linking moved to the top strip, the Step-1 card and the linked banner.
    expect(within(moreActions).queryByRole("button", { name: /duplicate/i })).not.toBeInTheDocument();
    expect(within(moreActions).queryByText(/duplicate/i)).not.toBeInTheDocument();

    expect(screen.queryByLabelText("Farmer or farm owner")).not.toBeInTheDocument();
    await user.click(within(moreActions).getByRole("button", { name: "Correct case information" }));
    expect(screen.queryByRole("list", { name: "Case actions" })).not.toBeInTheDocument();
    const metaModal = screen.getByRole("dialog", { name: "Correct case information" });
    expect(within(metaModal).getByLabelText("Farmer or farm owner")).toBeInTheDocument();
    await user.click(within(metaModal).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: "Correct case information" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Farmer or farm owner")).not.toBeInTheDocument();
  });

  it("closes a case only through the confirmed No further action choice", async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn().mockResolvedValue(report);
    vi.mocked(useUpdateReportReview).mockReturnValue(mutationResult({ mutateAsync }));
    renderPage();

    expect(
      screen.queryByRole("checkbox", { name: /Close this case/ }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "No Further Action" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    // The closure tick sits on the Confirm step; Confirm stays disabled until it is ticked.
    expect(within(modal).queryByRole("checkbox", { name: /Close this case/ })).not.toBeInTheDocument();
    await user.click(within(modal).getByRole("button", { name: "Next" }));
    expect(mutateAsync).not.toHaveBeenCalled();
    const closeConfirmation = within(modal).getByRole("checkbox", { name: /Close this case/ });
    expect(closeConfirmation).not.toBeChecked();
    expect(within(modal).getByRole("button", { name: "Confirm decision" })).toBeDisabled();
    await user.click(within(modal).getByRole("button", { name: "Confirm decision" }));
    expect(mutateAsync).not.toHaveBeenCalled();
    await user.click(closeConfirmation);
    expect(closeConfirmation).toBeChecked();
    expect(mutateAsync).not.toHaveBeenCalled();
    await user.click(within(modal).getByRole("button", { name: "Confirm decision" }));
    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      actionTaken: "no_further_action_required", caseState: "closed",
    }));

  });

  it("closes the case when the No further action confirmation is explicitly checked", async () => {
    const user = userEvent.setup();
    const mutateAsync = vi.fn().mockResolvedValue(report);
    vi.mocked(useUpdateReportReview).mockReturnValue(mutationResult({ mutateAsync }));
    renderPage();

    await user.click(screen.getByRole("radio", { name: "No Further Action" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    await user.click(within(modal).getByRole("button", { name: "Next" }));
    await user.click(within(modal).getByRole("checkbox", { name: /Close this case/ }));
    expect(within(modal).getByRole("checkbox", { name: /Close this case/ })).toBeChecked();
    await user.click(within(modal).getByRole("button", { name: "Confirm decision" }));

    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        actionTaken: "no_further_action_required",
        caseState: "closed",
      }),
    );
  });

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
    expect(within(timeline).getByText("Visit by")).toBeInTheDocument();
    expect(within(timeline).getByText("Jul 22, 2026")).toBeInTheDocument();
    expect(within(timeline).queryByText("Target visit")).not.toBeInTheDocument();
    expect(within(timeline).queryByText("2026-07-22")).not.toBeInTheDocument();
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
              { label: "Field", value: "farmer or farm owner name" },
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
    expect(within(timeline).getByText("Jul 22, 2026 to Jul 23, 2026")).toBeInTheDocument();
    expect(within(timeline).getByText("2026-07-22")).toBeInTheDocument();
    expect(within(timeline).getByText("Owner 2026-07-22 to Owner Reyes")).toBeInTheDocument();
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
    expect(within(timeline).getByText("Advisory provided")).toBeInTheDocument();
    expect(within(timeline).getByText("Sugarcane Rust")).toBeInTheDocument();
    expect(within(timeline).getByText("Verified")).toBeInTheDocument();
    expect(within(timeline).getByText("Initial field observation confirmed leaf rust.")).toBeInTheDocument();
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
    expect(within(timeline).getByText("Technical assistance provided")).toBeInTheDocument();
    expect(within(timeline).getByText("Provided technical assistance to the field contact.")).toBeInTheDocument();
  });

  it("keeps all three actions inline with one final confirmation", async () => {
    const user = userEvent.setup();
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
    const user = userEvent.setup();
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
    await user.click(within(modal).getByRole("button", { name: "Confirm decision" }));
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
    const user = userEvent.setup();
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
      const user = userEvent.setup();
      withFields({ affectedFields: [plot(7, "2026-10-01T02:00:00.000Z")] });
      render(
        <MemoryRouter initialEntries={[`/reports/${report.uuid}`]}>
          <Routes>
            <Route path="/reports/:reportId" element={<CaseReviewPage />} />
            <Route path="/monitoring" element={<RouteProbe />} />
          </Routes>
        </MemoryRouter>,
      );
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
      expect(screen.getByRole("link", { name: "View Field Map (waiting confirmation)" })).toBeInTheDocument();
    });

    it("shows syncing status with a boundary-free link, and a plain link with no plot", () => {
      withFields({
        affectedFields: [],
        inspectorAttachment: { clientUuid: "c", arrived: false, confirmed: false, boundary: null },
      });
      const { unmount } = renderPage();
      const location = screen.getByRole("region", { name: "Place" });
      expect(within(location).getByText("Field map syncing from phone")).toBeInTheDocument();
      expect(within(location).getByRole("link", { name: "View Field Map" }).getAttribute("href")).toBe(
        `/monitoring?view=boundaries&report=${report.uuid}`,
      );
      unmount();
      withFields({ affectedFields: [], inspectorAttachment: undefined });
      renderPage();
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
});
