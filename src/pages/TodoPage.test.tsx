import { render, screen, within } from "@testing-library/react";
import { AxiosError } from "axios";
import { MemoryRouter } from "react-router";
import { ApiError } from "../api/ApiError";
import { env } from "../config/env";
import { apiEndpointDetail } from "../lib/serviceMessages";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DiseaseReport, FollowUpOutcome } from "../domain/report.types";
import type { BoundedQueueRead } from "../hooks/reportQueries";
import { useReportsQueue } from "../hooks/useReports";
import { TodoPage } from "./TodoPage";

vi.mock("../hooks/useReports", () => ({ useReportsQueue: vi.fn() }));

function report(uuid: string, outcome: FollowUpOutcome | null, state: "completed" | "unassigned"): DiseaseReport {
  return {
    uuid,
    referenceCode: `CG-${uuid}`,
    barangay: "Mabini",
    farmReference: "Farm Alpha",
    submittedByName: "Inspector",
    submitterRole: "field_reporter",
    capturedAt: "2026-09-01T08:00:00Z",
    submittedAt: "2026-09-01T08:00:00Z",
    predictedDisease: "rust",
    imageStatus: "unavailable",
    symptoms: [],
    reviewStatus: state === "completed" ? "submitted_unverified" : "for_field_validation",
    lifecycle: { caseState: "open", verificationOutcome: "not_determined", fieldValidationState: state, referralState: "not_referred" },
    latestValidation: outcome ? {
      visitedAt: "2026-09-02T08:00:00Z",
      fieldObservation: "Observation",
      finding: "Finding",
      actionTaken: "Action",
      followUpOutcome: outcome,
      assignee: { uuid: "inspector", name: "Inspector" },
    } : null,
  };
}

function result(
  data: DiseaseReport[],
  overrides: Record<string, unknown> = {},
  meta: { total?: number; truncated?: boolean } = {},
) {
  return {
    data: {
      reports: data,
      total: meta.total ?? data.length,
      truncated: meta.truncated ?? false,
      loadedPages: 1,
    } satisfies BoundedQueueRead,
    error: null,
    isError: false,
    isFetching: false,
    isPending: false,
    isRefetchError: false,
    dataUpdatedAt: Date.UTC(2026, 9, 23, 13, 14, 3),
    refetch: vi.fn(),
    ...overrides,
  } as never;
}

describe("TodoPage", () => {
  beforeEach(() => {
    vi.mocked(useReportsQueue).mockImplementation((filters) => {
      if (filters?.queue === "unverified_no_active_work") return result([]);
      if (filters?.queue === "follow_up_due") return result([report("overdue", null, "unassigned")]);
      if (filters?.queue === "needs_visit") return result([report("unassigned", null, "unassigned")]);
      return result([
        report("worsened", "worsened", "completed"),
        report("unable", "unable_to_determine", "completed"),
        report("fresh", null, "unassigned"),
      ]);
    });
  });

  it("shows the detail-request chip on a card only when one applies", () => {
    vi.mocked(useReportsQueue).mockImplementation((filters) => result(filters?.queue === "needs_review" ? [
      { ...report("asked", null, "unassigned"), detailRequestFlag: "requested" },
      { ...report("answered", null, "unassigned"), detailRequestFlag: "received" },
      report("plain", null, "unassigned"),
    ] : []));
    render(<MemoryRouter initialEntries={["/todo"]}><TodoPage /></MemoryRouter>);

    const review = screen.getByRole("region", { name: "New to Review" });
    expect(within(review).getByText("Details requested")).toBeInTheDocument();
    expect(within(review).getByText("Details received")).toBeInTheDocument();
    expect(within(review).getAllByText(/^Details (requested|received)$/)).toHaveLength(2);
  });

  it("shows the four lanes in work order, each card with one primary button", () => {
    render(<MemoryRouter initialEntries={["/todo"]}><TodoPage /></MemoryRouter>);

    expect(screen.getByRole("heading", { level: 1, name: "To do" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent?.trim())).toEqual([
      "New to Review", "Needs Inspector", "Overdue Visits", "Visit Returned — Decide",
    ]);

    const review = screen.getByRole("region", { name: "New to Review" });
    expect(within(review).getByText("CG-fresh")).toBeInTheDocument();
    expect(within(review).getByText("Not visited")).toBeInTheDocument();
    expect(within(review).queryByText(/No field visit has been recorded/)).not.toBeInTheDocument();
    expect(within(review).getAllByRole("link", { name: "Review" }).some((link) => link.getAttribute("href") === "/reports/fresh")).toBe(true);
    // A returned visit is decided, not reviewed: it is in exactly one lane.
    expect(within(review).queryByText("CG-worsened")).not.toBeInTheDocument();

    const send = screen.getByRole("region", { name: "Needs Inspector" });
    expect(within(send).getByRole("link", { name: "Assign inspector" })).toHaveAttribute(
      "href",
      "/monitoring?view=field-operations&report=unassigned",
    );

    const overdue = screen.getByRole("region", { name: "Overdue Visits" });
    expect(within(overdue).getByRole("link", { name: "Reschedule / Reassign" })).toHaveAttribute(
      "href",
      "/monitoring?view=field-operations&report=overdue",
    );
    expect(within(overdue).getByRole("link", { name: "Open visit" })).toHaveAttribute(
      "href",
      "/monitoring?view=field-operations&report=overdue",
    );

    const decide = screen.getByRole("region", { name: "Visit Returned — Decide" });
    expect(within(decide).getByText("CG-worsened")).toBeInTheDocument();
    expect(within(decide).getByText("CG-unable")).toBeInTheDocument();
    expect(within(decide).queryByText("CG-fresh")).not.toBeInTheDocument();
    expect(within(decide).getAllByRole("link", { name: "Decide" })[0]).toHaveAttribute("href", "/reports/worsened#review-decision");
    expect(screen.getAllByText("Worsened").length).toBeGreaterThan(0);

    for (const lane of [review, send, overdue, decide]) {
      for (const card of lane.querySelectorAll("article")) {
        expect(within(card as HTMLElement).getAllByRole("link").filter((link) => link.className.includes("button--primary"))).toHaveLength(1);
        expect(card.querySelectorAll(".button")).toHaveLength(1);
      }
    }
    expect(screen.queryByText(/triage/i)).not.toBeInTheDocument();
  });

  it("makes each To do summary tile jump to its lane", () => {
    render(<MemoryRouter initialEntries={["/todo"]}><TodoPage /></MemoryRouter>);

    const summary = screen.getByLabelText("To do summary");
    const lanes = { "New to Review": "review", "Needs Inspector": "inspector", "Overdue Visits": "overdue", "Visit Returned": "decide" };
    for (const [name, lane] of Object.entries(lanes)) {
      expect(within(summary).getByRole("link", { name: new RegExp(name) })).toHaveAttribute("href", `/todo#lane-${lane}`);
    }
  });

  it("keeps every lane and folds an empty one into one line", () => {
    vi.mocked(useReportsQueue).mockImplementation(() => result([]));

    render(<MemoryRouter initialEntries={["/todo"]}><TodoPage /></MemoryRouter>);

    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(4);
    expect(screen.getByText("No new reports are waiting for review.")).toBeInTheDocument();
    expect(screen.getByText("Every case that needs a visit has an inspector.")).toBeInTheDocument();
    expect(screen.getByText("No open visits are overdue.")).toBeInTheDocument();
    expect(screen.getByText("No completed visits are waiting for a decision.")).toBeInTheDocument();
  });

  it("attributes a truncated read to its queue instead of pairing a section count with the queue total", () => {
    vi.mocked(useReportsQueue).mockImplementation((filters) => {
      if (filters?.queue === "unverified_no_active_work") return result([]);
      if (filters?.queue === "follow_up_due") return result([report("overdue", null, "unassigned")]);
      if (filters?.queue === "needs_visit") return result([report("unassigned", null, "unassigned")]);
      return result(
        [report("worsened", "worsened", "completed"), report("fresh", null, "unassigned")],
        {},
        { total: 137, truncated: true },
      );
    });

    render(<MemoryRouter initialEntries={["/todo"]}><TodoPage /></MemoryRouter>);

    const decide = screen.getByRole("region", { name: "Visit Returned — Decide" });
    expect(within(decide).getByText("1", { selector: ".needs-assessment-count" })).toBeInTheDocument();
    expect(within(decide).queryByText(/1 of 137/)).not.toBeInTheDocument();
    // The boundary is stated once for the queue, not once per lane it feeds.
    expect(screen.getAllByText(/The New to Review and Visit Returned queue loaded the first 2 of 137 matching cases/)).toHaveLength(1);
    const review = screen.getByRole("region", { name: "New to Review" });
    expect(within(review).getByText("1", { selector: ".needs-assessment-count" })).toBeInTheDocument();
    expect(within(review).queryByText(/1 of 137/)).not.toBeInTheDocument();
  });

  it("does not describe a bounded queue when the list could not be loaded", () => {
    vi.mocked(useReportsQueue).mockImplementation((filters) => {
      if (filters?.queue === "unverified_no_active_work") return result([]);
      if (filters?.queue === "needs_visit") return result([], { isError: true, data: undefined });
      if (filters?.queue === "follow_up_due") return result([report("overdue", null, "unassigned")]);
      return result([report("worsened", "worsened", "completed")], {}, { total: 137, truncated: true });
    });

    render(<MemoryRouter initialEntries={["/todo"]}><TodoPage /></MemoryRouter>);

    expect(screen.getByText("This list could not be loaded. Please try again.")).toBeInTheDocument();
    expect(screen.queryByText(/queue loaded the first/)).not.toBeInTheDocument();
  });

  it("does not report an unavailable queue as zero work", () => {
    vi.mocked(useReportsQueue).mockImplementation((filters) => {
      if (filters?.queue === "unverified_no_active_work") return result([]);
      if (filters?.queue === "needs_review") {
        return result([], { isError: true, data: undefined }, { total: 0 });
      }
      if (filters?.queue === "follow_up_due") return result([report("overdue", null, "unassigned")]);
      return result([report("unassigned", null, "unassigned")]);
    });

    render(<MemoryRouter initialEntries={["/todo"]}><TodoPage /></MemoryRouter>);

    const summary = screen.getByLabelText("To do summary");
    expect(within(summary).getAllByText("Unavailable")).toHaveLength(2);
    expect(within(summary).queryByText("0")).not.toBeInTheDocument();
    expect(within(summary).getAllByText("1")).toHaveLength(2);
  });

  it("shows the oldest queue read as the workspace freshness stamp", () => {
    vi.mocked(useReportsQueue).mockImplementation((filters) => {
      if (filters?.queue === "unverified_no_active_work") return result([]);
      if (filters?.queue === "follow_up_due") return result([report("overdue", null, "unassigned")], { dataUpdatedAt: Date.UTC(2026, 9, 23, 13, 20, 0) });
      if (filters?.queue === "needs_visit") return result([report("unassigned", null, "unassigned")], { dataUpdatedAt: Date.UTC(2026, 9, 23, 13, 18, 0) });
      return result([report("worsened", "worsened", "completed")], { dataUpdatedAt: Date.UTC(2026, 9, 23, 13, 14, 3) });
    });

    render(<MemoryRouter initialEntries={["/todo"]}><TodoPage /></MemoryRouter>);

    const freshness = screen.getByText("Last updated").closest("p") as HTMLElement;
    // 13:14:03 UTC is 9:14:03 PM in Asia/Manila.
    expect(within(freshness).getByText("9:14:03 PM")).toBeInTheDocument();
  });

  it("displays refreshing state on the action button when refetching", () => {
    vi.mocked(useReportsQueue).mockImplementation((filters) => {
      if (filters?.queue === "unverified_no_active_work") return result([]);
      if (filters?.queue === "follow_up_due") return result([report("overdue", null, "unassigned")]);
      if (filters?.queue === "needs_visit") return result([report("unassigned", null, "unassigned")]);
      return result([report("worsened", "worsened", "completed")], { isFetching: true });
    });

    render(<MemoryRouter initialEntries={["/todo"]}><TodoPage /></MemoryRouter>);

    expect(screen.getByRole("button", { name: "Refreshing" })).toBeInTheDocument();
    expect(screen.queryByText(/triage/i)).not.toBeInTheDocument();
  });

  it("displays refetch warning when refreshing fails", () => {
    vi.mocked(useReportsQueue).mockImplementation((filters) => {
      if (filters?.queue === "unverified_no_active_work") return result([]);
      if (filters?.queue === "follow_up_due") return result([report("overdue", null, "unassigned")]);
      if (filters?.queue === "needs_visit") return result([report("unassigned", null, "unassigned")]);
      return result([report("worsened", "worsened", "completed")], { isRefetchError: true });
    });

    render(<MemoryRouter initialEntries={["/todo"]}><TodoPage /></MemoryRouter>);

    expect(screen.getByText("New updates could not load. Showing the list from before.")).toBeInTheDocument();
    expect(screen.queryByText(/triage/i)).not.toBeInTheDocument();
  });

  it("displays loading state with simplified wording", () => {
    vi.mocked(useReportsQueue).mockReturnValue({
      data: undefined,
      error: null,
      isError: false,
      isFetching: false,
      isPending: true,
      isRefetchError: false,
      refetch: vi.fn(),
    } as never);

    render(<MemoryRouter initialEntries={["/todo"]}><TodoPage /></MemoryRouter>);

    expect(screen.getByText("Loading...")).toBeInTheDocument();
    const summary = screen.getByLabelText("To do summary");
    expect(within(summary).getAllByText("—").length).toBeGreaterThan(0);
    expect(within(summary).queryByText("0")).not.toBeInTheDocument();
    expect(screen.queryByText(/triage/i)).not.toBeInTheDocument();
  });

  it("gives bounded retry guidance when an initial queue read is rate limited", () => {
    const error = new ApiError("Slow down", { status: 429 });
    vi.mocked(useReportsQueue).mockReturnValue({
      data: undefined,
      error,
      isError: true,
      isFetching: false,
      isPending: false,
      isRefetchError: false,
      refetch: vi.fn(),
    } as never);

    render(<MemoryRouter initialEntries={["/todo"]}><TodoPage /></MemoryRouter>);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("To do is receiving too many requests.");
    expect(alert).toHaveTextContent("Wait a moment, then try again.");
    expect(within(alert).queryByText("Technical details")).not.toBeInTheDocument();
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("gives bounded retry guidance when a queue refresh is rate limited", () => {
    const error = new ApiError("Slow down", { status: 429 });
    vi.mocked(useReportsQueue).mockImplementation((filters) => {
      if (filters?.queue === "unverified_no_active_work") return result([]);
      const data = filters?.queue === "follow_up_due"
        ? [report("overdue", null, "unassigned")]
        : filters?.queue === "needs_visit"
          ? [report("unassigned", null, "unassigned")]
          : [report("worsened", "worsened", "completed")];
      return result(data, { isError: true, isRefetchError: true, error }) as never;
    });

    render(<MemoryRouter initialEntries={["/todo"]}><TodoPage /></MemoryRouter>);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("refresh was rate limited");
    expect(alert).toHaveTextContent("Wait a moment before trying again");
    expect(alert).toHaveTextContent("previous queues remain visible");
  });

  it("uses staff-facing connection guidance and collapsed endpoint detail on first-read failure", () => {
    const error = new ApiError("Network Error", { cause: new AxiosError("Network Error") });
    vi.mocked(useReportsQueue).mockReturnValue({
      data: undefined,
      error,
      isError: true,
      isFetching: false,
      isPending: false,
      isRefetchError: false,
      refetch: vi.fn(),
    } as never);

    render(<MemoryRouter initialEntries={["/todo"]}><TodoPage /></MemoryRouter>);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("CaneGuard cannot be reached right now.");
    expect(alert).toHaveTextContent("contact your office administrator");
    expect(within(alert).getByText(/CaneGuard cannot be reached right now/)).not.toHaveTextContent(env.apiBaseUrl);
    const details = within(alert).getByText("Technical details").closest("details");
    expect(details).not.toHaveAttribute("open");
    expect(within(details as HTMLElement).getByText(apiEndpointDetail(env.apiBaseUrl))).toBeInTheDocument();
  });

  it("uses stale-data guidance when a queue refresh fails", () => {
    const error = new ApiError("Network Error", { cause: new AxiosError("Network Error") });
    vi.mocked(useReportsQueue).mockImplementation((filters) => {
      if (filters?.queue === "unverified_no_active_work") return result([]);
      const data = filters?.queue === "follow_up_due"
        ? [report("overdue", null, "unassigned")]
        : filters?.queue === "needs_visit"
          ? [report("unassigned", null, "unassigned")]
          : [report("worsened", "worsened", "completed")];
      return result(data, { isError: true, isRefetchError: true, error }) as never;
    });

    render(<MemoryRouter initialEntries={["/todo"]}><TodoPage /></MemoryRouter>);

    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveTextContent("last loaded data stays visible and may be stale");
    expect(alerts[0]).toHaveTextContent("contact your office administrator");
  });

  it("displays error state with simplified wording", () => {
    vi.mocked(useReportsQueue).mockReturnValue({
      data: undefined,
      error: new Error("Network error"),
      isError: true,
      isFetching: false,
      isPending: false,
      isRefetchError: false,
      refetch: vi.fn(),
    } as never);

    render(<MemoryRouter initialEntries={["/todo"]}><TodoPage /></MemoryRouter>);

    expect(screen.getByText("This list could not be loaded. Please try again.")).toBeInTheDocument();
    expect(screen.queryByText(/triage/i)).not.toBeInTheDocument();
  });
  it("keeps a priority second visit overdue despite evidence from the completed first round", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-09-09T16:00:00Z"));
      const followUp: DiseaseReport = {
        ...report("follow-up", "worsened", "completed"),
        priority: true,
        reviewStatus: "for_field_validation",
        lifecycle: { caseState: "open", verificationOutcome: "not_determined", fieldValidationState: "assigned", referralState: "not_referred" },
        fieldValidationAssignment: {
          uuid: "second-visit", roundNumber: 2, status: "active", targetVisitDate: "2026-09-09",
          assignee: { uuid: "inspector", name: "Ana Reyes" }, assignedBy: { uuid: "reviewer", name: "Maria Santos" },
          activatedAt: "2026-09-05T04:00:00Z", updatedAt: "2026-09-05T04:00:00Z",
        },
      };
      vi.mocked(useReportsQueue).mockImplementation((filters) => result(filters?.queue === "follow_up_due" ? [followUp] : []));
      render(<MemoryRouter initialEntries={["/todo"]}><TodoPage /></MemoryRouter>);
      const lane = within(screen.getByRole("region", { name: "Overdue Visits" }));
      expect(lane.getByText("Priority")).toBeInTheDocument();
      expect(lane.getByText("With Ana Reyes · visit by Sep 9, 2026 · 1 day overdue")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  // Proves: an overdue open visit says how late it is, but a visit that has come back never reads as overdue.
  it("shows the assigned inspector and date, with 'overdue' only on visits not yet done", () => {
    const assignment = { assignee: { uuid: "a1", name: "Ana Reyes" }, targetVisitDate: "2000-01-01" };
    const open = { ...report("open", null, "unassigned"), lifecycle: { ...report("x", null, "unassigned").lifecycle, fieldValidationState: "assigned" }, fieldValidationAssignment: assignment } as unknown as DiseaseReport;
    const returned = { ...report("back", "improved", "completed"), fieldValidationAssignment: assignment } as unknown as DiseaseReport;
    vi.mocked(useReportsQueue).mockImplementation((filters) => {
      if (filters?.queue === "follow_up_due") return result([open]);
      if (filters?.queue === "needs_review") return result([returned]);
      return result([]);
    });
    render(<MemoryRouter initialEntries={["/todo"]}><TodoPage /></MemoryRouter>);

    expect(within(screen.getByRole("region", { name: "Overdue Visits" })).getByText(/With Ana Reyes · visit by Jan 1, 2000 · \d+ days overdue/)).toBeInTheDocument();
    const decide = within(screen.getByRole("region", { name: "Visit Returned — Decide" }));
    expect(decide.getByText("With Ana Reyes · visit by Jan 1, 2000")).toBeInTheDocument();
    expect(decide.queryByText(/overdue/)).not.toBeInTheDocument();
  });
});
