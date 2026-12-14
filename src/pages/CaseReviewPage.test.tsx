import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Link, MemoryRouter, Outlet, Route, RouterProvider, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "../config/env";
import { mapReportDetail } from "../data/api/mappers/report.mapper";
import { reportDetailResponseSchema } from "../data/api/schemas/report.schema";
import {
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
  const library = screen.getByRole("dialog", { name: "Advisory library" });
  await user.click(within(library).getByRole("radio", { name: /Document and monitor affected rows/ }));
  await user.click(within(library).getByRole("button", { name: "Close" }));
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
    const user = userEvent.setup({ delay: null });
    render(<MemoryRouter initialEntries={[{ pathname: `/reports/${report.uuid}`, state: { reviewQueue: {
      returnTo: "/reports", filters: {}, remainingIds: [], reviewedIds: [],
    } } }]}><Routes>
      <Route path={`/reports/${report.uuid}`} element={<CaseReviewPage />} />
      <Route path="/reports" element={<output data-testid="left-case">queue</output>} />
    </Routes></MemoryRouter>);

    await user.click(screen.getByRole("button", { name: "Handoff note" }));
    expect(screen.getByTestId("review-handoff-banner")).toHaveTextContent("Maria Reviewer stepped away at 2:14 PM: Photos checked.");
    await user.click(within(screen.getByRole("dialog", { name: "Handoff note" })).getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(screen.getByRole("button", { name: "Withdraw" }));
    await user.type(screen.getByLabelText("Note for the next reviewer"), "Waiting on the field contact.");
    await user.click(screen.getByRole("button", { name: "Release case" }));

    expect(release).toHaveBeenCalledWith("Waiting on the field contact.");
    expect(await screen.findByTestId("left-case")).toBeInTheDocument();
  });

  it("offers no step-away control to a reviewer who is locked out", async () => {
    vi.mocked(useReviewClaim).mockReturnValue({ refused: true, takeOver: () => Promise.resolve(), release: () => Promise.resolve() });
    renderPage();
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByRole("link", { name: "Print case summary" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Withdraw" })).not.toBeInTheDocument();
  });

  it("leaves the decision form usable when nobody else holds the case", () => {
    renderPage();
    expect(screen.queryByTestId("review-claim-banner")).not.toBeInTheDocument();
    expect(document.getElementById("review-decision")).not.toHaveAttribute("inert");
  });

  it("preserves reviewed cases when navigating without confirming a decision", async () => {
    const user = userEvent.setup({ delay: null });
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
    expect(screen.getByText(/Case 3 in this list/)).toHaveTextContent("1 more after this one");
    await user.click(screen.getByRole("link", { name: "Next case" }));
    const nextQueue = JSON.parse(screen.getByTestId("next-queue").textContent!).reviewQueue;
    expect(nextQueue.reviewedIds).toEqual(["already-reviewed"]);
    expect(nextQueue.loadedPosition).toBe(4);
  });

  it.each([false, true])("does not claim an empty snapshot is an empty review queue (truncated: %s)", (snapshotTruncated) => {
    render(<MemoryRouter initialEntries={[{ pathname: `/reports/${report.uuid}`, state: { reviewQueue: {
      returnTo: "/reports", filters: {}, remainingIds: [], reviewedIds: [], snapshotTruncated,
    } } }]}><Routes><Route path="/reports/:reportId" element={<CaseReviewPage />} /></Routes></MemoryRouter>);
    expect(screen.getByText("Last one in this list")).toBeInTheDocument();
    expect(screen.queryByText(/left in Review/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Next case" })).not.toBeInTheDocument();
  });

  it("shows no queue line when the case is opened directly, instead of '0 more in queue'", () => {
    renderPage();
    expect(screen.queryByText(/more in queue|more after this one|in this list/)).not.toBeInTheDocument();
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
    expect(screen.getByText(/2 more after this one/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Next case" })).toHaveAttribute("href", "/reports/next-a");
    expect(screen.getByText("Not provided: variety, crop age, cane class")).toBeInTheDocument();
    expect(screen.queryByText("Crop age")).not.toBeInTheDocument();
  });

  it("does not carry image failures or administrative drafts into the next case", async () => {
    const user = userEvent.setup({ delay: null });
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
    await user.clear(within(correction).getByLabelText("Planter or farm reference"));
    await user.type(within(correction).getByLabelText("Planter or farm reference"), "Unsaved old-case correction");
    await user.click(within(correction).getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("link", { name: "Open other case" }));
    expect(screen.getByRole("heading", { level: 1, name: "CG-NEXT" })).toBeInTheDocument();
    expect(screen.queryByText("Image could not be loaded.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(screen.getByRole("button", { name: "Correct case information" }));
    expect(screen.getByLabelText("Planter or farm reference")).toHaveValue("Next farm owner");
    discard.mockRestore();
  });

  it("shows when delivered advice was seen, in 12-hour Manila time", async () => {
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    await user.type(within(correction).getByLabelText("Planter or farm reference"), " edited");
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
    const user = userEvent.setup({ delay: null });
    vi.mocked(useReport).mockReturnValue(queryResult({
      data: reportAfterTerminalConsult(status, "expert_response_received"),
    }));
    const save = vi.fn().mockResolvedValue(report);
    vi.mocked(useUpdateReportReview).mockReturnValue(mutationResult({ mutateAsync: save }));
    renderPage();
    await user.click(screen.getByRole("tab", { name: /Details & Planter/ }));
    expect(screen.getByRole("heading", { name: "Expert referral (historical)" })).toBeVisible();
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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

    await user.click(screen.getByRole("button", { name: "Browse advisories" }));
    const modal = screen.getByRole("dialog", { name: "Advisory library" });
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
    expect(screen.getByText(/AI model version not recognised — evidence shown as submitted: v2-future/)).toBeInTheDocument();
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
});
