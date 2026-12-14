import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { ZodError } from "zod";
import { AxiosError } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/ApiError";
import { ANALYTICS_FORBIDDEN_WORDS } from "../components/dashboard/analyticsCopy";
import { quietTrends } from "../components/dashboard/trendsFixture";
import {
  DASHBOARD_PREFERENCES_STORAGE_KEY,
  DASHBOARD_PREFERENCES_VERSION,
  saveDashboardScope,
} from "../components/dashboard/dashboardPreferences";
import type { ScopeSelection } from "../components/dashboard/dashboardScope";
import { mapReportDetail } from "../data/api/mappers/report.mapper";
import { reportDetailResponseSchema } from "../data/api/schemas/report.schema";
import { staffClassifiedReportDetailDto } from "../test/fixtures";
import { mockReports } from "../data/mock/mockReports";
import { useAnalytics } from "../hooks/useAnalytics";
import { dashboardSummaryOptions, useDashboard } from "../hooks/useDashboard";
import { useFieldValidationMap } from "../hooks/useFieldValidation";
import type { ReportAnalytics } from "../domain/dashboard.types";
import { manilaDateAt, manilaMonthAt } from "../domain/reportingTime";
import { DashboardPage } from "./DashboardPage";
// The page loads these with lazy(). Importing them here too pays their cold load
// (recharts, the map) while the file is collected, not inside a test's 5s budget.
import "../components/dashboard/BarangayValidationBars";
import "../components/dashboard/ConcernVsConditionBars";
import "../components/dashboard/ConditionTrends";
import "../components/dashboard/InflowComparisonBars";
import "../components/dashboard/ReportLocationMap";
import "../components/dashboard/TeamThroughput";
import "../components/dashboard/WorkloadByStageBars";

vi.mock("../hooks/useDashboard", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../hooks/useDashboard")>();
  return {
    ...actual,
    useDashboard: vi.fn(),
    useUpdateDashboardTargets: () => ({
      mutate: vi.fn(),
      isPending: false,
      isError: false,
      isSuccess: false,
    }),
  };
});

const auth = vi.hoisted(() => ({ role: "reviewer" as "reviewer" | "admin" }));
vi.mock("../auth/useAuth", () => ({
  useAuth: () => ({ user: { role: auth.role } }),
}));

vi.mock("../hooks/useAnalytics", () => ({
  useAnalytics: vi.fn(),
}));

vi.mock("../hooks/useFieldValidation", () => ({
  useFieldValidationMap: vi.fn(),
}));

// The report builder checks API reachability when it opens; the dashboard tests
// never need that request, so it stays pending instead of hitting the network.
vi.mock("../api/apiHealth", () => ({
  checkApiHealth: vi.fn(() => new Promise(() => {})),
}));

const summary = {
  totalSubmitted: 8,
  queues: {
    needs_review: 3,
    needs_visit: 4,
    follow_up_due: 1,
    upcoming: 2,
    unverified_no_active_work: 1,
  },
  counts: {
    submitted_unverified: 3,
    for_field_validation: 4,
    verified_by_staff: 2,
    unable_to_verify: 1,
    resolved: 1,
  },
  recentReports: mockReports.slice(0, 5),
  attention: {
    overdueVisits: {
      total: 1,
      oldestDays: 4,
      items: [
        { reportUuid: mockReports[0].uuid, referenceCode: "CG-2026-0718", barangay: "Balaytigui", days: 4 },
      ],
    },
    unreviewed: {
      total: 3,
      oldestDays: 5,
      items: [
        { reportUuid: mockReports[1].uuid, referenceCode: "CG-2026-0719", barangay: "Bucana", days: 5 },
      ],
    },
    unassigned: {
      total: 1,
      oldestDays: 2,
      items: [
        { reportUuid: mockReports[2].uuid, referenceCode: "CG-2026-0720", barangay: "Balaytigui", days: 2 },
      ],
    },
  },
  targets: { reviewDays: 3, reviewDaysConfigured: false, unassignedDays: null },
};

const analytics = {
  ...quietTrends,
  period: {
    from: "2026-09-01",
    to: "2026-09-24",
    granularity: "day",
    label: "1–24 Sep 2026",
    timezone: "Asia/Manila",
    timezoneLabel: "PHT (UTC+8)",
    days: 24,
    partial: false,
  },
  totalSubmitted: 12,
  series: [
    { label: "2026-09-01", count: 2 },
    { label: "2026-09-02", count: 1 },
  ],
  comparison: {
    previousFrom: "2026-08-08",
    previousTo: "2026-08-31",
    previousTotal: 9,
    previousSeries: [
      { label: "2026-08-08", count: 4 },
      { label: "2026-08-09", count: 5 },
    ],
    currentTotal: 12,
    delta: 3,
  },
  validationWorkload: { assignees: [], unassigned: 0 },
  workloadByStage: [
    { status: "needs_review", count: 3 },
    { status: "under_review", count: 0 },
    { status: "field_validation", count: 4 },
    { status: "follow_up", count: 1 },
    { status: "resolved", count: 1 },
  ],
  validationTurnaround: {
    source: "activated_at_to_visited_at",
    completed: 0,
    withinTarget: 0,
    targetDays: 7,
    averageHours: null,
    medianHours: null,
    minHours: null,
    maxHours: null,
    buckets: [],
  },
  reviewTime: {
    targetDays: 3,
    current: { source: "submitted_at_to_reviewed_at", reviewedCases: 0, averageHours: null, medianHours: null, minHours: null, maxHours: null },
    previous: { source: "submitted_at_to_reviewed_at", reviewedCases: 0, averageHours: null, medianHours: null, minHours: null, maxHours: null },
  },
  reviewBacklog: {
    totalWaiting: 3,
    pastTarget: 1,
    targetDays: 3,
    buckets: [
      { label: "0–2 days waiting", count: 1 },
      { label: "3–6 days waiting", count: 2 },
    ],
    oldestWaitingDays: 5,
  },
  reportedConcern: [
    { concern: "RSSI", label: "RSSI", count: 4, share: 0.3333 },
    { concern: "smut", label: "Smut", count: 1, share: 0.0833 },
    { concern: "mosaic", label: "Mosaic", count: 3, share: 0.25 },
    { concern: "rust", label: "Rust", count: 2, share: 0.1667 },
    { concern: "other", label: "Other reported", count: 1, share: 0.0833 },
    { concern: "not_stated", label: "Not stated", count: 1, share: 0.0833 },
  ],
  possibleCondition: [
    { condition: "healthy", count: 2 },
    { condition: "mosaic", count: 6 },
    { condition: "rust", count: 4 },
  ],
  noAiScan: 0,
  verificationOutcome: {
    not_determined: 7,
    verified: 3,
    unable_to_verify: 2,
  },
  validationByBarangay: [
    {
      barangay: "Balaytigui",
      submitted: 5,
      open: 3,
      pastTargetDate: 1,
      scheduled: 1,
      unscheduled: 1,
    },
    {
      barangay: "Bucana",
      submitted: 2,
      open: 1,
      pastTargetDate: 0,
      scheduled: 0,
      unscheduled: 1,
    },
  ],
  barangayScope: {
    municipality: "Nasugbu",
    province: "Batangas",
    barangays: ["Balaytigui", "Bucana"],
  },
} as unknown as ReportAnalytics;

function dashboardResult(
  overrides: Record<string, unknown> = {},
): ReturnType<typeof useDashboard> {
  return {
    data: summary,
    dataUpdatedAt: new Date("2026-09-24T13:14:03Z").getTime(),
    error: null,
    isError: false,
    isFetching: false,
    isPending: false,
    isRefetchError: false,
    refetch: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useDashboard>;
}

function analyticsResult(
  overrides: Record<string, unknown> = {},
): ReturnType<typeof useAnalytics> {
  return {
    data: analytics,
    dataUpdatedAt: new Date("2026-09-24T13:14:03Z").getTime(),
    error: null,
    isError: false,
    isFetching: false,
    isPending: false,
    isRefetchError: false,
    refetch: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useAnalytics>;
}

function QueueLocation() {
  return <output data-testid="queue-location">{JSON.stringify(useLocation())}</output>;
}

function renderDashboard() {
  return render(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>,
  );
}

// The scope ruler, Generate report and the charts live on the Trends tab;
// Today is the default view.
function openTab(name: "Today" | "Trends") {
  fireEvent.click(screen.getByRole("tab", { name }));
}

function renderTrends() {
  const view = renderDashboard();
  openTab("Trends");
  return view;
}

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  auth.role = "reviewer";
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-24T05:30:00.000Z"));
  vi.mocked(useDashboard).mockReturnValue(dashboardResult());
  vi.mocked(useAnalytics).mockReturnValue(analyticsResult());
  vi.mocked(useFieldValidationMap).mockReturnValue({
    data: undefined,
    isPending: false,
    isError: false,
  } as unknown as ReturnType<typeof useFieldValidationMap>);
});

// The first-visit default is the last 30 days; most cases below exercise the
// month-to-date window, so they store that choice as a captain would.
function chooseCurrentMonth() {
  saveDashboardScope({
    mode: "month",
    month: "2026-09",
    from: "2026-09-01",
    to: "2026-09-24",
  });
}

describe("DashboardPage", () => {
  beforeEach(chooseCurrentMonth);

  it("opens Trends on the last 30 days when no scope is stored", () => {
    window.localStorage.clear();
    renderTrends();
    expect(screen.getByLabelText("Last 30 days")).toBeChecked();
    expect(useAnalytics).toHaveBeenLastCalledWith(
      { from: "2026-08-26", to: "2026-09-24", granularity: "day" },
      { enabled: true },
    );
  });

  it("requests the current PHT month by default and allows changing the scope", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-24T05:30:00.000Z"));
    renderTrends();
    expect(useDashboard).toHaveBeenLastCalledWith("2026-09", {
      include: "counts,queues,recent,attention",
      recentLimit: 10,
      filters: expect.objectContaining({ dateTo: expect.any(String) }),
    });
    expect(useAnalytics).toHaveBeenCalledWith(
      { from: "2026-09-01", to: "2026-09-24", granularity: "day", comparison: "previous_month" },
      { enabled: true },
    );

    fireEvent.change(screen.getByLabelText("Scope month"), {
      target: { value: "2026-08" },
    });
    expect(useDashboard).toHaveBeenLastCalledWith("2026-08", {
      include: "counts,queues,recent,attention",
      recentLimit: 10,
      filters: expect.objectContaining({ dateTo: expect.any(String) }),
    });
    expect(useAnalytics).toHaveBeenCalledWith(
      { from: "2026-08-01", to: "2026-08-31", granularity: "day" },
      { enabled: true },
    );

    fireEvent.click(screen.getByLabelText("Last 30 days"));
    expect(useAnalytics).toHaveBeenCalledWith(
      { from: "2026-08-26", to: "2026-09-24", granularity: "day" },
      { enabled: true },
    );
  });

  it("labels the current-month scope as month to date on the ruler itself", () => {
    const { rerender } = renderTrends();

    // The open month is named on the ruler, not in a prose note beside it.
    expect(screen.getByLabelText("This month to date")).toBeInTheDocument();
    expect(screen.queryByLabelText("This month")).not.toBeInTheDocument();
    expect(screen.queryByText(/Month to date; compared with/)).not.toBeInTheDocument();
    openTab("Today");
    expect(screen.getByText("+3 reports vs previous period · month to date")).toBeInTheDocument();
    openTab("Trends");

    fireEvent.change(screen.getByLabelText("Scope month"), {
      target: { value: "2026-08" },
    });
    vi.mocked(useAnalytics).mockReturnValue(
      analyticsResult({
        data: {
          ...analytics,
          period: {
            ...analytics.period,
            from: "2026-08-01",
            to: "2026-08-31",
            label: "1–31 Aug 2026",
          },
        },
      }),
    );
    rerender(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );
    // A closed month is not month to date, and KPI 1 stops saying so.
    expect(screen.getByLabelText("Selected month")).toBeInTheDocument();
    expect(screen.queryByLabelText("This month to date")).not.toBeInTheDocument();
    openTab("Today");
    expect(screen.getByText("+3 reports vs previous period")).toBeInTheDocument();
    expect(
      screen.queryByText("+3 reports vs previous period · month to date"),
    ).not.toBeInTheDocument();
  });

  it("defines the previous-period comparison in one tooltip reachable by hover and keyboard focus", () => {
    renderDashboard();

    // Every KPI defines itself in a tooltip on its supporting line (BAT 405);
    // KPI 1 also defines the previous-period window it compares against.
    const card = screen.getByText("Submitted reports").closest("article")!;
    expect(
      within(card).getByText("+3 reports vs previous period · month to date"),
    ).toBeInTheDocument();
    const support = within(card).getByText("No target");
    expect(support).toHaveClass("kpi-card__support--annotated");

    const tooltip = within(card).getByRole("tooltip");
    expect(tooltip).toHaveTextContent(
      "Previous period: the same calendar days of the previous month, 8–31 Aug 2026.",
    );

    // The card link is the aria-described anchor, so the definition is read on
    // keyboard focus; index.css reveals it on hover and `:focus-visible`,
    // asserted by the design-spine validator.
    const link = within(card).getByRole("link");
    expect(link).toHaveAttribute("aria-describedby", tooltip.id);
    // One tooltip per KPI card: four in all.
    expect(screen.getAllByRole("tooltip")).toHaveLength(4);
  });

  it("drops the comparison tooltip when no previous window was returned", () => {
    vi.mocked(useAnalytics).mockReturnValue(
      analyticsResult({ data: undefined, isError: true, isPending: false }),
    );
    renderDashboard();

    const card = screen.getByText("Submitted reports").closest("article")!;
    expect(within(card).getByText("Previous period unavailable")).toBeInTheDocument();
    // The KPI definition stays; the previous-window sentence does not.
    expect(within(card).getByRole("tooltip")).not.toHaveTextContent("Previous period:");
  });

  it("reports an unavailable analytics window instead of showing an endless loading frame", () => {
    vi.mocked(useAnalytics).mockReturnValue(analyticsResult({ data: undefined, isError: true, isPending: false }));
    renderTrends();
    expect(screen.getByText("Report analytics unavailable for the selected period.")).toBeInTheDocument();
    expect(screen.queryByText("Loading trends and analysis…")).not.toBeInTheDocument();
  });

  it("explains a custom range over 366 days beside the ruler that set it", () => {
    renderTrends();
    fireEvent.click(screen.getByRole("radio", { name: "Custom" }));
    fireEvent.change(screen.getByLabelText("Scope start date"), {
      target: { value: "2024-01-01" },
    });
    fireEvent.change(screen.getByLabelText("Scope end date"), {
      target: { value: "2026-01-01" },
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Custom range cannot exceed 366 days.",
    );

    // The rejected range settles into an unavailable frame, never an endless
    // loading one: analytics will not run for it.
    expect(
      screen.getByRole("region", { name: "Trends and analysis" }),
    ).toHaveAttribute("aria-busy", "false");
    expect(
      screen.queryByText("Loading trends and analysis…"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Charts are unavailable for this range."),
    ).toBeInTheDocument();

    // Today still shows the active scope and says why the comparison is
    // unavailable, instead of silently carrying the hidden ruler's range.
    openTab("Today");
    expect(screen.getByRole("alert")).toHaveTextContent("Custom range cannot exceed 366 days");
    expect(
      screen.getByRole("region", { name: "Current operations" }),
    ).toHaveAttribute("aria-busy", "false");
    const submitted = screen.getByText("Submitted reports").closest("article")!;
    expect(within(submitted).getByText("—")).toBeInTheDocument();
    expect(
      within(submitted).getByText("Previous period unavailable"),
    ).toBeInTheDocument();
  });

  it("never shows the old period while a new period is loading", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-24T05:30:00.000Z"));
    const { rerender } = renderTrends();
    fireEvent.change(screen.getByLabelText("Scope month"), { target: { value: "2026-08" } });
    vi.mocked(useAnalytics).mockReturnValue(analyticsResult({ isPlaceholderData: true }));
    rerender(<MemoryRouter><DashboardPage /></MemoryRouter>);
    expect(screen.queryByRole("img", { name: /Inflow: this period/ })).not.toBeInTheDocument();
    openTab("Today");
    const snapshot = within(screen.getByRole("region", { name: "Current operations" }));
    expect(snapshot.queryByRole("img", { name: /Submissions 1–24 Sep/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Inflow: this period/ })).not.toBeInTheDocument();
  });

  it("shows the review value, oldest wait, target and status on one card", () => {
    renderDashboard();
    const card = screen.getByRole("article", { name: "Waiting for review" });
    expect(within(card).getByText("3")).toBeInTheDocument();
    expect(within(card).getByText(/Oldest: 5 days/)).toBeInTheDocument();
    expect(
      within(card).getByText("Target: 3 days"),
    ).toBeInTheDocument();
    // Status is an icon plus text, never colour alone.
    expect(within(card).getByText("Behind target")).toBeInTheDocument();
    expect(within(card).getByText("All dates")).toBeInTheDocument();
    expect(within(card).getByText("Open cases")).toBeInTheDocument();
    // The decorative waiting-age donut is retired.
    expect(within(card).queryByRole("img")).not.toBeInTheDocument();
  });

  it("shows the same count on the card, the attention strip and the Cases link", () => {
    renderDashboard();
    const card = screen.getByRole("article", { name: "Waiting for review" });
    expect(within(card).getByText("3")).toBeInTheDocument();
    const strip = screen.getByRole("region", { name: "Needs attention" });
    const group = within(strip).getByRole("region", { name: /Oldest reports waiting for review/ });
    expect(group).toHaveTextContent("3");
    expect(
      within(card).getByRole("link", { name: "Open reports waiting for review in Cases" }),
    ).toHaveAttribute("href", "/reports?queue=needs_review");
  });

  it("labels an empty queue as nothing waiting and an unset target as a placeholder", () => {
    vi.mocked(useDashboard).mockReturnValue(
      dashboardResult({
        data: {
          ...summary,
          queues: {
            needs_review: 0,
            needs_visit: 0,
            follow_up_due: 0,
            upcoming: 0,
            unverified_no_active_work: 0,
          },
        },
      }),
    );
    renderDashboard();

    const review = screen.getByRole("article", { name: "Waiting for review" });
    expect(within(review).getByText("0")).toBeInTheDocument();
    expect(within(review).getByText("Nothing waiting")).toBeInTheDocument();
    expect(within(review).getByText("On track")).toBeInTheDocument();

    // No inspector target is defined, so the card says so instead of inventing one.
    const unassigned = screen.getByRole("article", { name: "Waiting for an inspector" });
    expect(within(unassigned).getByText("Target: not set")).toBeInTheDocument();
    expect(within(unassigned).getByText("No target set")).toBeInTheDocument();
  });

  it("renders the four-KPI operational snapshot with honest windows", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-24T05:30:00.000Z"));
    renderDashboard();

    const snapshot = within(
      screen.getByRole("region", { name: "Current operations" }),
    );
    const cards = snapshot.getAllByRole("article");
    expect(cards.map((card) => card.getAttribute("aria-label"))).toEqual([
      "Submitted reports",
      "Waiting for review",
      "Field visits past target date",
      "Waiting for an inspector",
    ]);

    expect(
      snapshot.getByRole("img", { name: "Submissions 1–24 Sep 2026" }),
    ).toBeInTheDocument();
    expect(
      snapshot.getByRole("img", {
        name: "Open field visits by schedule: Past target date 1 report, Scheduled ahead 2 reports, Unscheduled 1 report",
      }),
    ).toBeInTheDocument();
    // The decorative donut and zero-value progress bars are gone.
    expect(document.querySelector(".kpi-radial")).toBeNull();
    expect(document.querySelector(".kpi-status")).toBeNull();

    expect(within(cards[0]).getByText("1–24 Sep 2026")).toBeInTheDocument();
    expect(
      within(cards[0]).getByText("+3 reports vs previous period · month to date"),
    ).toBeInTheDocument();
    expect(within(cards[2]).getByText("Behind target")).toBeInTheDocument();
    expect(within(cards[2]).getByText(/Longest: 4 days late/)).toBeInTheDocument();
    expect(within(cards[3]).getByText("Target: not set")).toBeInTheDocument();
    expect(within(cards[3]).getByText(/Oldest: 2 days/)).toBeInTheDocument();

    // One link per card, each opening Cases already filtered to its population.
    expect(snapshot.getAllByRole("link")).toHaveLength(4);
    expect(
      snapshot.getByRole("link", { name: "Open this period's cases" }),
    ).toHaveAttribute("href", "/reports?date_from=2026-09-01&date_to=2026-09-24");
    expect(
      snapshot.getByRole("link", { name: "Open reports waiting for review in Cases" }),
    ).toHaveAttribute("href", "/reports?queue=needs_review");
    expect(
      snapshot.getByRole("link", { name: "Open overdue field visits in Cases" }),
    ).toHaveAttribute("href", "/reports?queue=follow_up_due");
    expect(
      snapshot.getByRole("link", { name: "Open reports waiting for an inspector in Cases" }),
    ).toHaveAttribute("href", "/reports?queue=unverified_no_active_work");
  });

  it("prints the signed delta from the same comparison window on KPI 1", () => {
    vi.mocked(useAnalytics).mockReturnValue(
      analyticsResult({
        data: {
          ...analytics,
          comparison: {
            previousFrom: "2026-08-08",
            previousTo: "2026-08-31",
            previousTotal: 15,
            currentTotal: 12,
            delta: -3,
          },
        },
      }),
    );
    renderDashboard();
    expect(screen.getByText("-3 reports vs previous period · month to date")).toBeInTheDocument();
    expect(screen.queryByText(/▼ Down from 15/)).not.toBeInTheDocument();

    vi.mocked(useAnalytics).mockReturnValue(
      analyticsResult({
        data: {
          ...analytics,
          comparison: {
            previousFrom: "2026-08-08",
            previousTo: "2026-08-31",
            previousTotal: 12,
            currentTotal: 12,
            delta: 0,
          },
        },
      }),
    );
    const { rerender } = renderDashboard();
    rerender(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );
    expect(
      screen.getByText("No change vs previous period · month to date"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/■ No change from 12/)).not.toBeInTheDocument();
  });

  it("shows unavailable figures instead of zero when a period has no data", () => {
    vi.mocked(useAnalytics).mockReturnValue(
      analyticsResult({ data: undefined, isError: true, isPending: false }),
    );
    renderDashboard();

    const submitted = screen.getByText("Submitted reports").closest("article")!;
    // The value is stated as unavailable, and the sr-only copy repeats it.
    expect(within(submitted).getByText("—")).toBeInTheDocument();
    expect(within(submitted).getByText("Unavailable")).toHaveClass("sr-only");
    expect(
      within(submitted).getByText("Previous period unavailable"),
    ).toBeInTheDocument();

    // The summary-backed cards still count: their population is current state.
    const visits = screen.getByRole("article", { name: "Field visits past target date" });
    expect(within(visits).getByText("1")).toBeInTheDocument();
    const review = screen.getByRole("article", { name: "Waiting for review" });
    expect(within(review).getByText("3")).toBeInTheDocument();
  });

  it("prints zero with a plain status when a queue is empty", () => {
    vi.mocked(useDashboard).mockReturnValue(
      dashboardResult({
        data: {
          ...summary,
          queues: {
            needs_review: 0,
            needs_visit: 0,
            follow_up_due: 0,
            upcoming: 0,
            unverified_no_active_work: 0,
          },
        },
      }),
    );
    renderDashboard();

    const snapshot = within(
      screen.getByRole("region", { name: "Current operations" }),
    );
    expect(snapshot.getAllByText("0")).toHaveLength(3);
    expect(snapshot.getAllByText("Nothing waiting").length).toBeGreaterThanOrEqual(3);
    // An empty field-visit queue draws no bar at all, never three equal shares of nothing.
    expect(
      snapshot.queryByRole("img", { name: /Open field visits by schedule/ }),
    ).not.toBeInTheDocument();
  });

  it("keeps long queue identifiers inside the KPI grid without sideways push", () => {
    // The wrap and track rules are enforced against index.css by the
    // design-spine validator; this fixture proves the longest real labels
    // still mount in plain words.
    renderDashboard();
    expect(screen.getByRole("article", { name: "Waiting for an inspector" })).toBeInTheDocument();
    expect(screen.queryByText("Not checked, nobody assigned")).not.toBeInTheDocument();
  });

  it("keeps the recent-reports heading free of the retired all-periods note", () => {
    renderTrends();
    fireEvent.change(screen.getByLabelText("Scope month"), { target: { value: "2026-08" } });
    openTab("Today");
    const recent = within(screen.getByRole("region", { name: "Recent reports" }));
    // The section meta line was deleted rather than reworded, so the heading
    // carries the section name alone.
    expect(recent.queryByText(/all periods/)).not.toBeInTheDocument();
    expect(recent.queryByText(/not filtered by report scope/)).not.toBeInTheDocument();
    expect(recent.getByRole("heading", { name: "Recent reports" })).toBeInTheDocument();
  });

  it("shows recent reports with the six queue columns and no table prose", () => {
    renderDashboard();

    const recent = within(screen.getByRole("region", { name: "Recent reports" }));
    const headers = within(recent.getByRole("table"))
      .getAllByRole("columnheader")
      .map((header) => header.textContent?.trim());
    expect(headers).toEqual([
      "Case",
      "Location",
      "Condition details",
      "Affected Area",
      "Status",
      "Action",
    ]);
    const conditionHeader = recent.getByText("Condition details");
    const statusHeader = recent.getByText("Status", { selector: "th" });
    expect(conditionHeader.tagName).toBe("TH");
    expect(conditionHeader).toHaveClass("dashboard-report-table__cell-condition");
    expect(statusHeader.tagName).toBe("TH");
    expect(statusHeader).toHaveClass("dashboard-report-table__cell-status");
    // The retired all-periods note stays deleted, not reworded.
    expect(recent.queryByText(/all periods/)).not.toBeInTheDocument();
    // Section-meta line 'synchronized submissions' is removed everywhere.
    expect(screen.queryByText("synchronized submissions")).not.toBeInTheDocument();
    expect(screen.queryByText(/most recent synchronized submissions/)).not.toBeInTheDocument();
    expect(
      recent.getByRole("link", { name: "Open CG-2026-0718" }),
    ).toHaveAttribute(
      "href",
      "/reports/00000000-0000-4000-8000-000000000001",
    );
  });

  it("keeps the original suggestion, disagreeing assessment and workflow separate from verification", () => {
    const report = mapReportDetail(reportDetailResponseSchema.parse({ data: staffClassifiedReportDetailDto }).data);
    vi.mocked(useDashboard).mockReturnValue(dashboardResult({ data: {
      ...summary,
      recentReports: [report, {
        ...mockReports[4], predictedDisease: null, authorityClassifiedCondition: "unable_to_classify",
        lifecycle: { ...mockReports[4].lifecycle, caseState: "closed", verificationOutcome: "not_determined" },
      }, { ...mockReports[2], lifecycle: undefined }, mockReports[7]],
    } }));
    renderDashboard();
    const [, disagreement, closed, missing, verified] = within(screen.getByRole("region", { name: "Recent reports" })).getAllByRole("row");
    const details = within(disagreement).getAllByRole("cell")[2];
    expect(details).toHaveAttribute("data-label", "Condition details");
    expect(details).toHaveTextContent("AI suggestion: Rust");
    expect(details).toHaveTextContent("SRA staff assessment: RSSI");
    expect(details).not.toHaveTextContent("Smut");
    expect(disagreement).toHaveTextContent("Case verification: Not determined");
    expect(closed).toHaveTextContent("Resolved");
    expect(closed).toHaveTextContent("Case verification: Not determined");
    expect(closed).toHaveTextContent("AI suggestion: No AI scan");
    expect(closed.querySelector(".disease-badge")).toBeNull();
    expect(closed).toHaveTextContent("SRA staff assessment: Unable to Classify");
    expect(missing).toHaveTextContent("SRA staff assessment: Not recorded");
    expect(missing).toHaveTextContent("Case verification: Unavailable");
    expect(verified).toHaveTextContent("Case verification: Verified by staff");
  });

  it("opens a recent report with Space and carries the remaining queue back to Overview", () => {
    render(<MemoryRouter initialEntries={["/dashboard"]}><DashboardPage /><QueueLocation /></MemoryRouter>);
    const row = screen.getByRole("row", { name: /CG-2026-0718/ });
    row.focus();
    fireEvent.keyDown(row, { key: " " });
    expect(JSON.parse(screen.getByTestId("queue-location").textContent!)).toMatchObject({
      pathname: "/reports/00000000-0000-4000-8000-000000000001",
      state: { reviewQueue: { returnTo: "/dashboard", snapshotOnly: true, loadedPosition: 1,
        remainingIds: summary.recentReports.slice(1).map((report) => report.uuid) } },
    });
  });

  it("renders the model classification without the retired reporter-concern column", () => {
    vi.mocked(useDashboard).mockReturnValue(
      dashboardResult({
        data: {
          ...summary,
          recentReports: [
            {
              ...mockReports[0],
              reporterSuspectedCondition: "RSSI",
              predictedDisease: "mosaic",
            },
          ],
        },
      }),
    );
    renderDashboard();

    const table = within(
      screen.getByRole("region", { name: "Recent reports" }),
    ).getByRole("table");
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((header) => header.textContent);
    expect(headers).not.toContain("Reported concern");
    expect(headers).not.toContain("Submitted");

    const row = within(table).getByRole("row", { name: /CG-2026-0718/i });
    // Possible Condition is the model's classification; the reporter's own
    // words are not a queue column and never merge into it.
    expect(within(row).getByText(/Mosaic/)).toBeInTheDocument();
    expect(within(row).queryByText("RSSI")).not.toBeInTheDocument();
  });

  it("keeps the full limited scan result and the workflow chip in their own columns", () => {
    vi.mocked(useDashboard).mockReturnValue(
      dashboardResult({
        data: {
          ...summary,
          recentReports: [
            {
              ...mockReports[0],
              predictedDisease: "healthy",
              reviewStatus: "for_field_validation",
              lifecycle: {
                caseState: "open",
                verificationOutcome: "not_determined",
                fieldValidationState: "assigned",
                referralState: "not_referred",
              },
            },
          ],
        },
      }),
    );
    const { container } = renderDashboard();

    const table = within(
      screen.getByRole("region", { name: "Recent reports" }),
    ).getByRole("table");
    expect(container.querySelector(".table-scroll")).toContainElement(table);

    const conditionValue = within(table).getByText(
      "No supported disease detected",
    );
    const statusPill = within(table).getByText("Field visit assigned");
    expect(conditionValue.closest("td")).toHaveClass(
      "dashboard-report-table__cell-condition",
    );
    expect(statusPill.closest("td")).toHaveClass(
      "dashboard-report-table__cell-status",
    );
    expect(conditionValue.parentElement).toHaveTextContent("AI suggestion: No supported disease detected");
    expect(statusPill.tagName).toBe("SPAN");
  });

  it("names the timezone once on the page and prints every time in 12-hour form", () => {
    const { container } = renderDashboard();
    const copy = container.textContent ?? "";
    // Single shared location: the page description. No card repeats it and
    // the period-boundary timezone prose is gone entirely.
    expect(copy.match(/PHT \(UTC\+8\)/g) ?? []).toHaveLength(1);
    expect(copy).not.toContain("Period boundaries");
    expect(copy).not.toContain("as of 21:14:03");
    // The freshness stamp is 12-hour with an explicit meridiem marker.
    expect(screen.getByText("9:14:03 PM")).toBeInTheDocument();
  });

  it("renders the header with an always-visible freshness stamp and one refresh button", () => {
    renderDashboard();

    expect(screen.getByRole("heading", { level: 1, name: "SRA Don Pedro Mill District Office" })).toBeInTheDocument();
    expect(screen.getByText("Last updated")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Refresh dashboard" }),
    ).toBeInTheDocument();
    // The filters sit above both tabs; Generate report belongs to Trends.
    expect(screen.getByRole("group", { name: "Report scope" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset filters" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Weekly Reports" })).not.toBeInTheDocument();
    openTab("Trends");
    expect(screen.getByRole("link", { name: "Weekly Reports" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Trends" })).toHaveAttribute("aria-selected", "true");
  });

  it("leads Today with the Needs attention strip, then the KPIs and the recent table", () => {
    renderDashboard();
    expect(screen.getByRole("tab", { name: "Today" })).toHaveAttribute("aria-selected", "true");
    const strip = within(screen.getByRole("region", { name: "Needs attention" }));
    // Each item names its case, how long it has waited and a button to open it.
    expect(strip.getByText("CG-2026-0718")).toBeInTheDocument();
    expect(strip.getByText(/4 days overdue/)).toBeInTheDocument();
    expect(strip.getByText(/5 days waiting/)).toBeInTheDocument();
    expect(strip.getAllByRole("link", { name: /^Open case / })).toHaveLength(3);
    const recent = within(screen.getByRole("region", { name: "Recent reports" }));
    expect(recent.getByRole("link", { name: "View all cases" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Trends and analysis" })).not.toBeInTheDocument();
  });

  it("captions the window on the submissions card and the live scope on queue cards", () => {
    const { rerender } = renderDashboard();
    const card = (name: string) => screen.getByRole("article", { name });

    expect(
      within(card("Submitted reports")).getByText("1–24 Sep 2026"),
    ).toBeInTheDocument();

    // Queue counts are live state across every submission date, and say so.
    for (const name of [
      "Waiting for review",
      "Field visits past target date",
      "Waiting for an inspector",
    ]) {
      expect(
        within(card(name)).getByText("All dates"),
      ).toBeInTheDocument();
      expect(within(card(name)).queryByText(/^Period /)).not.toBeInTheDocument();
    }

    // The caption names the window the returned figures cover.
    fireEvent.change(screen.getByLabelText("Scope month"), {
      target: { value: "2026-08" },
    });
    vi.mocked(useAnalytics).mockReturnValue(
      analyticsResult({
        data: {
          ...analytics,
          period: { ...analytics.period, from: "2026-08-01", to: "2026-08-31" },
        },
      }),
    );
    rerender(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );
    expect(
      within(card("Submitted reports")).getByText("1–31 Aug 2026"),
    ).toBeInTheDocument();
  });

  it("points each tab at the panel that is actually rendered", () => {
    renderDashboard();
    const today = screen.getByRole("tab", { name: "Today" });
    const trends = screen.getByRole("tab", { name: "Trends" });
    expect(today).toHaveAttribute("aria-controls", "dashboard-panel-today");
    expect(trends).not.toHaveAttribute("aria-controls");
    expect(
      document.getElementById(today.getAttribute("aria-controls")!),
    ).toHaveAttribute("role", "tabpanel");

    openTab("Trends");
    expect(trends).toHaveAttribute("aria-controls", "dashboard-panel-trends");
    expect(today).not.toHaveAttribute("aria-controls");
    expect(
      document.getElementById(trends.getAttribute("aria-controls")!),
    ).toHaveAttribute("role", "tabpanel");
  });

  it("renders no tab control while no tab panel can render", () => {
    vi.mocked(useDashboard).mockReturnValue(
      dashboardResult({
        data: undefined,
        error: new ApiError("Forbidden", { status: 403 }),
        isError: true,
      }),
    );
    const { rerender } = renderDashboard();
    expect(
      screen.getByText(
        "Your account does not have access to the SRA Don Pedro dashboard.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();

    vi.mocked(useDashboard).mockReturnValue(dashboardResult());
    rerender(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("tablist", { name: "Overview views" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: "Today" }),
    ).toHaveAttribute("aria-controls", "dashboard-panel-today");
  });

  it("hands the dashboard's scope to the Weekly Reports page", () => {
    vi.useRealTimers();
    renderTrends();

    fireEvent.click(screen.getByRole("radio", { name: "Custom" }));
    fireEvent.change(screen.getByLabelText("Scope start date"), { target: { value: "2026-08-01" } });
    fireEvent.change(screen.getByLabelText("Scope end date"), { target: { value: "2026-08-31" } });

    const href = screen.getByRole("link", { name: "Weekly Reports" }).getAttribute("href") ?? "";
    expect(href.startsWith("/reports/print?")).toBe(true);
    const params = new URLSearchParams(href.split("?")[1]);
    expect(params.get("type")).toBe("custom");
    expect(params.get("from")).toBe("2026-08-01");
    expect(params.get("to")).toBe("2026-08-31");
  });

  it("keeps dashboard copy within the forbidden-word contract", () => {
    const { container } = renderDashboard();

    // The scope sentence disclaims "prevalence" on purpose, so it is excluded.
    const copy = (container.textContent ?? "").replace(
      "These figures describe submitted CaneGuard reports and office workflow, not disease prevalence across all farms.",
      "",
    );
    for (const word of ANALYTICS_FORBIDDEN_WORDS) {
      expect(copy.toLowerCase()).not.toContain(word.toLowerCase());
    }
  });

  it("keeps the Trends scope through tab changes and clears both filters on reset", () => {
    renderTrends();
    fireEvent.change(screen.getByLabelText("Scope month"), { target: { value: "2026-07" } });
    fireEvent.change(screen.getByLabelText("Barangay"), { target: { value: "Bucana" } });
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "field_validation" } });
    openTab("Today");
    openTab("Trends");
    expect(useAnalytics).toHaveBeenLastCalledWith({ from: "2026-07-01", to: "2026-07-31", granularity: "day",
      barangay: "Bucana", workflowStatus: "field_validation" }, { enabled: true });
    expect(screen.queryByRole("heading", { name: "Reported concerns" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(useAnalytics).toHaveBeenLastCalledWith({ from: "2026-08-26", to: "2026-09-24", granularity: "day" }, { enabled: true });
  });

  it("keeps the scoped breakdowns before geography even after a failed refresh", async () => {
    vi.useRealTimers();
    // The stored scope is the current PHT month: first of the month through
    // today. The fixture must agree with both bounds or the page treats the
    // payload as out of scope and never mounts the charts.
    saveDashboardScope({
      mode: "month",
      month: manilaMonthAt(),
      from: `${manilaMonthAt()}-01`,
      to: manilaDateAt(),
    });
    vi.mocked(useAnalytics).mockReturnValue(analyticsResult({ isRefetchError: true, isError: true, data: {
      ...analytics,
      period: { ...analytics.period, from: `${manilaMonthAt()}-01`, to: manilaDateAt() },
    } }));
    renderTrends();
    expect(screen.getByText(/Analytics refresh failed/)).toBeVisible();

    // Each decision chart and the map suspends separately, so its first paint
    // can land after the 1s default wait on a loaded runner.
    const lazyChunk = { timeout: 5_000 };

    expect(
      await screen.findByText("Reports over time", undefined, lazyChunk),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Reported concerns", undefined, lazyChunk),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Barangay comparison", undefined, lazyChunk),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Field-report locations — Nasugbu", undefined, lazyChunk),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "GPS points" }, lazyChunk),
    ).toBeInTheDocument();
    await screen.findByRole("heading", { name: "AI suggestions by submission date" }, lazyChunk);
    const headings = screen.getAllByRole("heading", { level: 3 }).map((node) => node.textContent);
    expect(headings.slice(0, 6)).toEqual([
      "Reports over time", "Reported concerns", "AI-suggested conditions", "Case verification outcomes",
      "SRA staff assessments by submission date", "AI suggestions by submission date",
    ]);
  });

  it("mounts Team throughput on Trends only, for admins, once analytics match the scope", async () => {
    vi.useRealTimers();
    auth.role = "admin";
    saveDashboardScope({
      mode: "month",
      month: manilaMonthAt(),
      from: `${manilaMonthAt()}-01`,
      to: manilaDateAt(),
    });
    vi.mocked(useAnalytics).mockReturnValue(analyticsResult({ data: {
      ...analytics,
      period: { ...analytics.period, from: `${manilaMonthAt()}-01`, to: manilaDateAt() },
    } }));
    renderDashboard();
    expect(screen.queryByRole("heading", { name: "Team throughput" })).not.toBeInTheDocument();

    openTab("Trends");
    expect(
      await screen.findByRole("heading", { name: "Team throughput" }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Median time to first review" })).toBeInTheDocument();
  });

  it("gives reviewers the operational view without Team throughput or the targets editor", () => {
    renderDashboard();
    expect(screen.queryByText("Office targets")).not.toBeInTheDocument();
    openTab("Trends");
    expect(screen.queryByRole("heading", { name: "Team throughput" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("scope-limitations")).not.toBeInTheDocument();
  });

  it("shows admins the office targets editor", () => {
    auth.role = "admin";
    renderDashboard();
    expect(screen.getByText("Office targets")).toBeInTheDocument();
  });

  it("mounts no legacy analytics, verification panel, monthly panel or disclosure", () => {
    renderDashboard();

    expect(
      screen.queryByText("Detailed analytics and historical totals"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Monthly submitted report summary")).not.toBeInTheDocument();
    expect(screen.queryByText("Expert verification")).not.toBeInTheDocument();
    expect(screen.queryByText("Report totals")).not.toBeInTheDocument();
    expect(screen.queryByText("Submitted reports over time")).not.toBeInTheDocument();
  });

  it("progressively loads with skeletons instead of a blank page", () => {
    vi.mocked(useDashboard).mockReturnValue(
      dashboardResult({ data: undefined, isPending: true }),
    );
    const { rerender } = renderDashboard();
    expect(screen.getByText("Loading current operations…")).toBeInTheDocument();
    expect(screen.getByText("Loading recent reports…")).toBeInTheDocument();
    // The header and its freshness stamp paint before any request resolves.
    expect(screen.getByText("Last updated")).toBeInTheDocument();

    vi.mocked(useDashboard).mockReturnValue(
      dashboardResult({ data: { ...summary, recentReports: [] } }),
    );
    rerender(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );
    expect(
      screen.getByText("Reports appear here once a device synchronizes."),
    ).toBeInTheDocument();
  });

  it("refreshes on demand and links to the full register", async () => {
    const refetch = vi.fn();
    const refetchAnalytics = vi.fn();
    vi.mocked(useDashboard).mockReturnValue(dashboardResult({ refetch }));
    vi.mocked(useAnalytics).mockReturnValue(analyticsResult({ refetch: refetchAnalytics }));
    renderDashboard();

    fireEvent.click(screen.getByRole("button", { name: "Refresh dashboard" }));
    expect(refetch).toHaveBeenCalledOnce();
    expect(refetchAnalytics).toHaveBeenCalledOnce();
    expect(
      screen.getByRole("link", { name: "View all cases" }),
    ).toHaveAttribute("href", "/reports");
  });

  it("distinguishes access denied from a server error", () => {
    vi.mocked(useDashboard).mockReturnValue(
      dashboardResult({
        data: undefined,
        error: new ApiError("Forbidden", { status: 403 }),
        isError: true,
      }),
    );
    const { rerender } = renderDashboard();
    expect(
      screen.getByText(
        "Your account does not have access to the SRA Don Pedro dashboard.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();

    vi.mocked(useDashboard).mockReturnValue(
      dashboardResult({
        data: undefined,
        error: new ApiError("Server error", { status: 500 }),
        isError: true,
      }),
    );
    rerender(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );
    expect(
      screen.getByText("The dashboard could not be loaded from CaneGuard."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("explains when the dashboard cannot connect to the API", () => {
    vi.mocked(useDashboard).mockReturnValue(
      dashboardResult({
        data: undefined,
        error: new ApiError("Network Error", { cause: new AxiosError("Network Error") }),
        isError: true,
      }),
    );
    renderDashboard();

    // Staff get a recovery step; the build variable is not their instruction.
    expect(screen.getByText(/CaneGuard cannot be reached right now/)).toBeInTheDocument();
    expect(screen.queryByText(/VITE_API_BASE_URL/)).not.toBeInTheDocument();
  });

  it("distinguishes rate limits and malformed dashboard data", () => {
    vi.mocked(useDashboard).mockReturnValue(
      dashboardResult({
        data: undefined,
        error: new ApiError("Slow down", { status: 429 }),
        isError: true,
      }),
    );
    const { rerender } = renderDashboard();
    expect(screen.getByText(/too many requests/i)).toBeInTheDocument();

    vi.mocked(useDashboard).mockReturnValue(
      dashboardResult({
        data: undefined,
        error: new ZodError([]),
        isError: true,
      }),
    );
    rerender(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );
    expect(screen.getByText(/unexpected format/i)).toBeInTheDocument();
  });

  it("keeps cached data visible when a refresh fails", () => {
    vi.mocked(useDashboard).mockReturnValue(
      dashboardResult({ isError: true, isRefetchError: true }),
    );
    renderDashboard();

    expect(
      screen.getByText(
        "The latest refresh failed. Showing the most recently loaded dashboard.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Open CG-2026-0718" }),
    ).toBeInTheDocument();
  });
});

describe("DashboardPage control memory", () => {
  beforeEach(chooseCurrentMonth);

  function stored(): Record<string, unknown> {
    return JSON.parse(
      window.localStorage.getItem(DASHBOARD_PREFERENCES_STORAGE_KEY) ?? "null",
    ) as Record<string, unknown>;
  }

  it("brings back the chosen month after the page is left and reopened, and queries follow it", () => {
    const { unmount } = renderTrends();
    expect(screen.getByLabelText("Scope month")).toHaveValue("2026-09");

    fireEvent.change(screen.getByLabelText("Scope month"), {
      target: { value: "2026-08" },
    });
    expect(useDashboard).toHaveBeenLastCalledWith(
      "2026-08",
      expect.objectContaining({ include: dashboardSummaryOptions.include }),
    );

    // Leaving the route unmounts the page; the dashboard is opened again later.
    unmount();
    renderTrends();

    expect(screen.getByLabelText("Scope month")).toHaveValue("2026-08");
    expect(useDashboard).toHaveBeenLastCalledWith(
      "2026-08",
      expect.objectContaining({ include: dashboardSummaryOptions.include }),
    );
    expect(useAnalytics).toHaveBeenLastCalledWith(
      { from: "2026-08-01", to: "2026-08-31", granularity: "day" },
      { enabled: true },
    );
  });

  it("brings back a custom window and keeps its dates in the ruler", () => {
    const { unmount } = renderTrends();
    fireEvent.click(screen.getByLabelText("Custom"));
    fireEvent.change(screen.getByLabelText("Scope start date"), {
      target: { value: "2026-07-05" },
    });
    fireEvent.change(screen.getByLabelText("Scope end date"), {
      target: { value: "2026-07-19" },
    });

    unmount();
    renderTrends();

    expect(screen.getByLabelText("Custom")).toBeChecked();
    expect(screen.getByLabelText("Scope start date")).toHaveValue("2026-07-05");
    expect(screen.getByLabelText("Scope end date")).toHaveValue("2026-07-19");
    expect(useDashboard).toHaveBeenLastCalledWith(
      "2026-07",
      expect.objectContaining({ include: dashboardSummaryOptions.include }),
    );
    expect(useAnalytics).toHaveBeenLastCalledWith(
      { from: "2026-07-05", to: "2026-07-19", granularity: "day" },
      { enabled: true },
    );
  });

  it("brings back the last-30-days mode resolved against today", () => {
    const { unmount } = renderTrends();
    fireEvent.click(screen.getByLabelText("Last 30 days"));

    unmount();
    renderTrends();

    expect(screen.getByLabelText("Last 30 days")).toBeChecked();
    expect(useAnalytics).toHaveBeenLastCalledWith(
      { from: "2026-08-26", to: "2026-09-24", granularity: "day" },
      { enabled: true },
    );
  });

  it("writes the chosen scope into the versioned store", () => {
    renderTrends();
    fireEvent.change(screen.getByLabelText("Scope month"), {
      target: { value: "2026-08" },
    });

    expect(stored().version).toBe(DASHBOARD_PREFERENCES_VERSION);
    expect((stored().selection as ScopeSelection).mode).toBe("month");
    expect((stored().selection as ScopeSelection).month).toBe("2026-08");
  });

  it("falls back to the current defaults when the stored scope is corrupt", () => {
    window.localStorage.setItem(
      DASHBOARD_PREFERENCES_STORAGE_KEY,
      "{ half-written",
    );

    renderTrends();

    expect(screen.getByLabelText("Last 30 days")).toBeChecked();
    expect(useDashboard).toHaveBeenLastCalledWith(
      "2026-09",
      expect.objectContaining({ include: dashboardSummaryOptions.include }),
    );
    openTab("Today");
    expect(
      screen.getByRole("heading", { name: "Current operations" }),
    ).toBeInTheDocument();
  });

  it("falls back to the current defaults for an unreadable stored version", () => {
    window.localStorage.setItem(
      DASHBOARD_PREFERENCES_STORAGE_KEY,
      JSON.stringify({
        version: DASHBOARD_PREFERENCES_VERSION + 1,
        selection: {
          mode: "custom",
          month: "2026-01",
          from: "2026-01-01",
          to: "2026-01-09",
        },
        mapLayer: "gps",
      }),
    );

    renderTrends();

    expect(screen.getByLabelText("Last 30 days")).toBeChecked();
    expect(useDashboard).toHaveBeenLastCalledWith(
      "2026-09",
      expect.objectContaining({ include: dashboardSummaryOptions.include }),
    );
  });

  it("falls back when the stored month has not started yet", () => {
    window.localStorage.setItem(
      DASHBOARD_PREFERENCES_STORAGE_KEY,
      JSON.stringify({
        version: DASHBOARD_PREFERENCES_VERSION,
        selection: {
          mode: "month",
          month: "2026-10",
          from: "2026-10-01",
          to: "2026-10-31",
        },
        mapLayer: "barangay",
      }),
    );

    renderTrends();

    expect(screen.getByLabelText("Last 30 days")).toBeChecked();
    expect(useDashboard).toHaveBeenLastCalledWith(
      "2026-09",
      expect.objectContaining({ include: dashboardSummaryOptions.include }),
    );
  });
});

describe("DashboardPage Trends URL tab preservation", () => {
  function LocationProbe() {
    const location = useLocation();
    return <output data-testid="dashboard-location">{location.pathname}{location.search}</output>;
  }

  it("opens the Trends tab directly on /dashboard?tab=trends, syncs tab URL, and preserves map layer preference", async () => {
    vi.useRealTimers();
    saveDashboardScope({
      mode: "month",
      month: manilaMonthAt(),
      from: `${manilaMonthAt()}-01`,
      to: manilaDateAt(),
    });
    window.localStorage.setItem(
      DASHBOARD_PREFERENCES_STORAGE_KEY,
      JSON.stringify({
        version: DASHBOARD_PREFERENCES_VERSION,
        selection: {
          mode: "month",
          month: manilaMonthAt(),
          from: `${manilaMonthAt()}-01`,
          to: manilaDateAt(),
        },
        mapLayer: "gps",
      }),
    );
    vi.mocked(useAnalytics).mockReturnValue(analyticsResult({ data: {
      ...analytics,
      period: { ...analytics.period, from: `${manilaMonthAt()}-01`, to: manilaDateAt() },
    } }));

    render(
      <MemoryRouter initialEntries={["/dashboard?tab=trends"]}>
        <DashboardPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(screen.getByRole("tab", { name: "Trends" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("group", { name: "Report scope" })).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "GPS points" }, { timeout: 5_000 }),
    ).toHaveAttribute("aria-pressed", "true");

    openTab("Today");
    expect(screen.getByRole("tab", { name: "Today" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("dashboard-location")).toHaveTextContent("/dashboard");
    expect(screen.getByTestId("dashboard-location").textContent).not.toContain("tab=");

    openTab("Trends");
    expect(screen.getByTestId("dashboard-location")).toHaveTextContent("/dashboard?tab=trends");
  });

  it("updates Trends map queries, GPS status label, and empty/error/loading states across filter changes, reset, and refresh", async () => {
    vi.useRealTimers();
    const originalObserver = window.IntersectionObserver;
    window.IntersectionObserver = class {
      private callback: IntersectionObserverCallback;
      constructor(callback: IntersectionObserverCallback) {
        this.callback = callback;
      }
      observe() {
        this.callback(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        );
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof IntersectionObserver;

    try {
      const refetchSummary = vi.fn();
      const refetchAnalytics = vi.fn();
      saveDashboardScope({
        mode: "month",
        month: manilaMonthAt(),
        from: `${manilaMonthAt()}-01`,
        to: manilaDateAt(),
      });
      vi.mocked(useDashboard).mockReturnValue(dashboardResult({ refetch: refetchSummary }));
      vi.mocked(useAnalytics).mockReturnValue(analyticsResult({
        refetch: refetchAnalytics,
        data: {
          ...analytics,
          period: { ...analytics.period, from: `${manilaMonthAt()}-01`, to: manilaDateAt() },
        },
      }));
      vi.mocked(useFieldValidationMap).mockReturnValue({
        data: {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              id: "r1",
              geometry: { type: "Point", coordinates: [120.6039, 14.126] },
              properties: {
                uuid: "00000000-0000-4000-8000-000000000001",
                referenceCode: "CG-2026-0718",
                barangay: "Balaytigui",
                province: "Batangas",
                municipality: "Nasugbu",
                observedAt: "2026-09-01T02:00:00.000Z",
                submittedAt: "2026-09-01T03:00:00.000Z",
                predictedDisease: "rust",
                confidence: 0.8,
                reviewStatus: "submitted_unverified",
                lifecycle: {
                  caseState: "open",
                  verificationOutcome: "not_determined",
                  fieldValidationState: "unassigned",
                  referralState: "not_referred",
                },
                locationSource: "gps",
                gpsAccuracy: 6,
                affectedAreaHectares: 1.5,
                affectedPortionPercent: 20,
              },
            },
          ],
          metadata: {
            totalCount: 1,
            locatedCount: 1,
            unlocatedCount: 0,
            limit: 100,
            returnedCount: 1,
            truncated: false,
          },
        },
        isPending: false,
        isPlaceholderData: false,
        isError: false,
      } as unknown as ReturnType<typeof useFieldValidationMap>);

      const { rerender } = render(
        <MemoryRouter initialEntries={["/dashboard?tab=trends"]}>
          <DashboardPage />
        </MemoryRouter>,
      );

      // Without a configured MapTiler key in the test environment, the map keeps its explicit unavailable state and hides the legend.
      expect(await screen.findByText("Map tiles are not configured.", undefined, { timeout: 5_000 })).toBeInTheDocument();
      expect(screen.queryByText("Reports submitted per barangay")).not.toBeInTheDocument();

      const gpsButton = screen.getByRole("button", { name: "GPS points" });
      fireEvent.click(gpsButton);

      expect(useFieldValidationMap).toHaveBeenLastCalledWith(
        {
          dateFrom: `${manilaMonthAt()}-01`,
          dateTo: manilaDateAt(),
          limit: 100,
          barangay: undefined,
          workflowStatus: undefined,
        },
        { enabled: true },
      );
      expect(screen.getByText("1 report shown at 1 location (limit 100).")).toBeInTheDocument();

      // Filter by barangay and workflow status -> GPS query follows both filters.
      fireEvent.change(screen.getByLabelText("Barangay"), { target: { value: "Balaytigui" } });
      fireEvent.change(screen.getByLabelText("Status"), { target: { value: "field_validation" } });
      expect(useFieldValidationMap).toHaveBeenLastCalledWith(
        {
          dateFrom: `${manilaMonthAt()}-01`,
          dateTo: manilaDateAt(),
          limit: 100,
          barangay: "Balaytigui",
          workflowStatus: "field_validation",
        },
        { enabled: true },
      );

      // Loading/placeholder GPS state replaces old counts with explicit loading feedback.
      vi.mocked(useFieldValidationMap).mockReturnValue({
        data: undefined,
        isPending: true,
        isPlaceholderData: false,
        isError: false,
      } as unknown as ReturnType<typeof useFieldValidationMap>);
      rerender(
        <MemoryRouter initialEntries={["/dashboard?tab=trends"]}>
          <DashboardPage />
        </MemoryRouter>,
      );
      expect(screen.getByText("Loading GPS points…")).toBeInTheDocument();

      // Error GPS state renders explicit error feedback.
      vi.mocked(useFieldValidationMap).mockReturnValue({
        data: undefined,
        isPending: false,
        isPlaceholderData: false,
        isError: true,
      } as unknown as ReturnType<typeof useFieldValidationMap>);
      rerender(
        <MemoryRouter initialEntries={["/dashboard?tab=trends"]}>
          <DashboardPage />
        </MemoryRouter>,
      );
      expect(screen.getByText("GPS points could not be loaded.")).toBeInTheDocument();

      // Refresh triggers dashboard and analytics refetches cleanly.
      fireEvent.click(screen.getByRole("button", { name: "Refresh dashboard" }));
      expect(refetchSummary).toHaveBeenCalledOnce();
      expect(refetchAnalytics).toHaveBeenCalledOnce();

      // Reset clears barangay and status filters back to defaults.
      fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
      expect(screen.getByLabelText("Barangay")).toHaveValue("");
      expect(screen.getByLabelText("Status")).toHaveValue("");
      expect(useAnalytics).toHaveBeenLastCalledWith(
        expect.not.objectContaining({ barangay: "Balaytigui", workflowStatus: "field_validation" }),
        { enabled: true },
      );
    } finally {
      window.IntersectionObserver = originalObserver;
    }
  });
});
