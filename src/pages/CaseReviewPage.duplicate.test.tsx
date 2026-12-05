import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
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

async function openMatches(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /\d+ possible duplicates?/ }));
}

const officeAdvisory = {
  uuid: "office-advisory-001", code: "ADV-OFFICE-OPS-001", title: "Document and monitor affected rows",
  content: "Mark the affected rows and record the date and visible changes.", status: "validated" as const,
};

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
  it("shows nearby matches at the top without opening any disclosure and compares side by side", async () => {
    const user = userEvent.setup({ delay: null });
    withNearbyMatches();
    renderPage();

    const attention = screen.getByRole("region", { name: "Case cautions" });
    const decision = screen.getByRole("form", { name: "Report Evidence Review" });
    expect(attention.compareDocumentPosition(decision) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await openMatches(user);
    const strip = screen.getByRole("region", { name: /1 similar case reported nearby within 72 hours/i });
    expect(strip).toHaveTextContent("CG-2026-0002");
    expect(strip).toHaveTextContent("24 m away");
    expect(strip).toHaveTextContent("Possible Rust");
    expect(strip).toHaveTextContent("Lumbangan");
    expect(strip).toHaveTextContent("Jul 20, 2026, 6:00 PM");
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
    const user = userEvent.setup({ delay: null });
    withNearbyMatches();
    renderPage();
    if (!screen.queryByRole("dialog", { name: /possible duplicates?/ })) await openMatches(user);
    await user.click(screen.getByRole("button", { name: "Compare & link duplicate" }));
    const modal = screen.getByRole("dialog", { name: "Compare with original case" });

    expect(document.body).not.toHaveTextContent(/canonical/i);
    expect(modal).not.toHaveTextContent("original-report");
    expect(within(modal).queryByLabelText("Case reference")).not.toBeVisible();
    expect(within(modal).getByText("Advanced: paste a case reference")).toBeInTheDocument();
  });

  it("hides the match strip for this page view when the reviewer says it is not a duplicate", async () => {
    const user = userEvent.setup({ delay: null });
    const mutateAsync = vi.fn();
    vi.mocked(useLinkDuplicateReport).mockReturnValue(duplicateMutationResult({ mutateAsync }));
    withNearbyMatches();
    renderPage();

    await openMatches(user);
    await user.click(screen.getByRole("button", { name: "Not a duplicate" }));

    expect(screen.queryByRole("region", { name: /similar case/i })).not.toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
    // The Step-1 card still offers the comparison, with the match count.
    expect(screen.getByRole("button", { name: /Mark as duplicate of an existing case/ })).toBeInTheDocument();
  });

  it("links without closing the duplicate case by default", async () => {
    const user = userEvent.setup({ delay: null });
    const mutateAsync = vi.fn().mockResolvedValue(report);
    vi.mocked(useLinkDuplicateReport).mockReturnValue(duplicateMutationResult({ mutateAsync }));
    withNearbyMatches();
    renderPage();

    if (!screen.queryByRole("dialog", { name: /possible duplicates?/ })) await openMatches(user);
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
    const user = userEvent.setup({ delay: null });
    const mutateAsync = vi.fn().mockResolvedValue(report);
    vi.mocked(useLinkDuplicateReport).mockReturnValue(duplicateMutationResult({ mutateAsync }));
    withNearbyMatches();
    renderPage();

    if (!screen.queryByRole("dialog", { name: /possible duplicates?/ })) await openMatches(user);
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
    const user = userEvent.setup({ delay: null });
    const mutateAsync = vi.fn().mockResolvedValue(report);
    vi.mocked(useLinkDuplicateReport).mockReturnValue(duplicateMutationResult({ mutateAsync }));
    withNearbyMatches([
      nearbyMatch(),
      nearbyMatch({ uuid: "second-report", referenceCode: "CG-2026-0003", distanceMeters: 61, farmerOrFarmOwnerName: null }),
    ]);
    renderPage();

    await openMatches(user);
    expect(screen.getByRole("region", { name: /2 similar cases reported nearby/i })).toHaveTextContent("+1 more");
    if (!screen.queryByRole("dialog", { name: /possible duplicates?/ })) await openMatches(user);
    await user.click(screen.getByRole("button", { name: "Compare & link duplicate" }));
    const modal = screen.getByRole("dialog", { name: "Compare with original case" });
    expect(within(modal).getByRole("radio", { name: /CG-2026-0002/ })).toBeChecked();

    await user.click(within(modal).getByRole("radio", { name: /CG-2026-0003/ }));
    expect(within(modal).getByRole("region", { name: /^Original case/ })).toHaveTextContent("Not provided");
    await user.click(within(modal).getByRole("button", { name: "Link as duplicate of CG-2026-0003" }));

    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ canonicalReportUuid: "second-report" }));
  });

  it("opens the comparison from the Step-1 duplicate card without choosing a review action", async () => {
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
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
    const user = userEvent.setup({ delay: null });
    withNearbyMatches();
    vi.mocked(useLinkDuplicateReport).mockReturnValue(
      duplicateMutationResult({
        error: new ApiError("The duplicate could not be recorded.", { status, errors }),
        isError: true,
      }),
    );
    renderPage();

    if (!screen.queryByRole("dialog", { name: /possible duplicates?/ })) await openMatches(user);
    await user.click(screen.getByRole("button", { name: "Compare & link duplicate" }));
    const modal = screen.getByRole("dialog", { name: "Compare with original case" });

    expect(within(modal).getByRole("alert")).toHaveTextContent(message);
    expect(within(modal).queryByText(/service is unavailable/i)).not.toBeInTheDocument();
    expect(within(modal).getByRole("region", { name: /^Original case/ })).toHaveTextContent("CG-2026-0002");
  });

  it("offers a refresh after a stale-version conflict", async () => {
    const user = userEvent.setup({ delay: null });
    const refetch = vi.fn();
    vi.mocked(useReport).mockReturnValue(queryResult({ refetch }));
    withNearbyMatches();
    vi.mocked(useLinkDuplicateReport).mockReturnValue(
      duplicateMutationResult({ error: new ApiError("Conflict", { status: 409 }), isError: true }),
    );
    renderPage();

    if (!screen.queryByRole("dialog", { name: /possible duplicates?/ })) await openMatches(user);
    await user.click(screen.getByRole("button", { name: "Compare & link duplicate" }));
    await user.click(within(screen.getByRole("dialog", { name: "Compare with original case" })).getByRole("button", { name: "Refresh case" }));

    expect(refetch).toHaveBeenCalled();
  });

  it("closes the comparison with Escape and returns focus to the control that opened it", async () => {
    const user = userEvent.setup({ delay: null });
    withNearbyMatches();
    renderPage();

    await openMatches(user);
    const compare = screen.getByRole("button", { name: "Compare & link duplicate" });
    await user.click(compare);
    expect(screen.getByRole("dialog", { name: "Compare with original case" })).toBeInTheDocument();
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog", { name: "Compare with original case" })).not.toBeInTheDocument();
    expect(compare).toHaveFocus();
  });

  it("keeps Tab focus inside the comparison", async () => {
    const user = userEvent.setup({ delay: null });
    withNearbyMatches();
    renderPage();
    if (!screen.queryByRole("dialog", { name: /possible duplicates?/ })) await openMatches(user);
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
    const user = userEvent.setup({ delay: null });
    const mutateAsync = vi.fn().mockResolvedValue(report);
    vi.mocked(useUnlinkDuplicateReport).mockReturnValue(duplicateUnlinkMutationResult({ mutateAsync }));
    withNearbyMatches();
    withLinkage();
    renderPage();

    const attention = screen.getByRole("region", { name: "Case cautions" });
    const decision = screen.getByRole("form", { name: "Report Evidence Review" });
    expect(attention.compareDocumentPosition(decision) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(within(attention).getByRole("button", { name: "Marked duplicate" }));
    const banner = screen.getByRole("status", { name: /Marked as duplicate of CG-2026-0002/ });
    expect(within(banner).getByRole("link", { name: "CG-2026-0002" })).toHaveAttribute("href", "/reports/original-report");
    expect(banner).toHaveTextContent("Linked by Maria Reviewer · Jul 20, 2026, 7:00 PM");
    expect(banner).toHaveTextContent("Reason: The cases may describe the same field observation.");
    expect(banner).not.toHaveTextContent(/canonical/i);
    // The banner replaces the match strip, the Step-1 card, and the bottom-disclosure summary.
    expect(screen.queryByRole("region", { name: /similar case/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Mark as duplicate of an existing case/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Linked as a possible duplicate")).not.toBeInTheDocument();
    await user.click(within(banner).getByRole("button", { name: "Remove duplicate link" }));

    expect(mutateAsync).toHaveBeenCalledWith({ expectedVersion: report.reviewVersion });
    expect(await screen.findByText(/Duplicate link removed\. The submitted record remains preserved/)).toBeInTheDocument();
  });

  it("explains a failed link removal inside the banner", async () => {
    withLinkage();
    vi.mocked(useUnlinkDuplicateReport).mockReturnValue(
      duplicateUnlinkMutationResult({ error: new ApiError("Blocked", { status: 422 }), isError: true }),
    );
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Marked duplicate" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/cannot be removed while the case is closed or its field visit is completed/i);
  });

  it.each([
    ["closed" as const, /This case is closed\. Reopen it to change duplicate links\./],
    ["visit_completed" as const, /field visit is completed, so duplicate links can no longer change/],
  ])("disables linking upfront when the server reports %s", async (reason, message) => {
    const user = userEvent.setup({ delay: null });
    withNearbyMatches();
    withBlockedReason(reason);
    renderPage();

    await openMatches(user);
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
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: /possible duplicate/ }));

    expect(screen.getByRole("button", { name: "Compare & link duplicate" })).toBeDisabled();
    expect(screen.getByRole("region", { name: /similar case/i })).toHaveTextContent(/Another reviewer is reviewing this case\. Linking is unavailable/);
    expect(screen.getByRole("button", { name: /Mark as duplicate of an existing case/ })).toBeDisabled();
  });

  it("disables removing a link once the case is closed", async () => {
    withLinkage({ linkBlockedReason: "closed" });
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Marked duplicate" }));

    expect(screen.getByRole("button", { name: "Remove duplicate link" })).toBeDisabled();
    expect(screen.getByRole("status", { name: /Marked as duplicate/ })).toHaveTextContent(/This case is closed\. Reopen it to change duplicate links/);
  });

  it("can remove a preserved duplicate relationship with the current version", async () => {
    const user = userEvent.setup({ delay: null });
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

    await user.click(screen.getByRole("button", { name: "Marked duplicate" }));
    await user.click(screen.getByRole("button", { name: "Remove duplicate link" }));

    expect(mutateAsync).toHaveBeenCalledWith({ expectedVersion: report.reviewVersion });
  });
});
