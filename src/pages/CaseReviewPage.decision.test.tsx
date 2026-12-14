import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { ZodError } from "zod";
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
  useOpenCase,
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
  it("requires a field reporter when field validation is selected", async () => {
    const user = userEvent.setup({ delay: null });
    const mutateAsync = vi.fn();
    vi.mocked(useUpdateReportReview).mockReturnValue(mutationResult({ mutateAsync }));
    renderPage();

    await user.click(screen.getByRole("radio", { name: "Send someone" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });
    await user.click(within(modal).getByRole("button", { name: "Next" }));

    expect(screen.getAllByText(/Select a Field Inspector before saving/i).length).toBeGreaterThan(0);
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("saves an immediate assignment with an optional target date and same-person warning", async () => {
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
    renderPage();

    await chooseAdvisory(user);
    const modal = screen.getByRole("form", { name: "Report Evidence Review" });

    await user.selectOptions(
      within(modal).getByLabelText("Verification Outcome"),
      "unable_to_verify",
    );
    await user.click(within(modal).getByRole("button", { name: "Next" }));

    expect(
      screen.getAllByText(/Add a note explaining why/i).length,
    ).toBeGreaterThan(0);
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("keeps decision validation inline and prefixes document title on failure", async () => {
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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

    // The draft remains inline with its note-length error.
    expect(
      within(modal).getByText(/Review notes must be 1,000 characters or fewer/i),
    ).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByRole("form", { name: "Report Evidence Review" })).toBeInTheDocument();
  });

  it("shows a stale-review conflict with explicit reconciliation inline", async () => {
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
    renderPage();

    // Next stays put and names what is missing before the reviewer can move on.
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("heading", { name: "Choose Action" })).toBeInTheDocument();
    expect(screen.getByText("Choose what should happen next.")).toBeInTheDocument();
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
    const user = userEvent.setup({ delay: null });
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

    expect(screen.queryByLabelText("Planter or farm reference")).not.toBeInTheDocument();
    await user.click(within(moreActions).getByRole("button", { name: "Correct case information" }));
    expect(screen.queryByRole("list", { name: "Case actions" })).not.toBeInTheDocument();
    const metaModal = screen.getByRole("dialog", { name: "Correct case information" });
    expect(within(metaModal).getByLabelText("Planter or farm reference")).toBeInTheDocument();
    await user.click(within(metaModal).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: "Correct case information" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Planter or farm reference")).not.toBeInTheDocument();
  });

  it("closes a case only through the confirmed No further action choice", async () => {
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
});
