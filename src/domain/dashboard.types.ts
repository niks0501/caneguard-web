import type { OperationalQueue } from "./operationalQueue";
import type { DiseaseReport, PriorityReason, ReviewStatus } from "./report.types";

export type DashboardQueueCounts = Record<OperationalQueue, number>;

export interface RiskTriageSummary {
  enabled: boolean;
  greenMinConfidence: number | null;
  reviewedCases: number;
  calibrationCases: number;
  greenMisfires: number;
  measuredAt: string;
  nextMeasurementDueAt: string;
  note: string;
  bands: { green: number; amber: number; red: number };
}

export interface ReportAnalyticsPeriod {
  from: string;
  to: string;
  granularity: "day" | "week";
  label: string;
  timezone: string;
  timezoneLabel: string;
  days: number;
  partial: boolean;
}

export interface ReportAnalyticsSeriesPoint {
  label: string;
  count: number;
}

export interface ConditionTrend {
  condition: string;
  total: number;
  previousTotal: number;
  /** Set by the API: at least `ratio` times the previous period and `minCases` cases. */
  rising: boolean;
  /** Same buckets as `ReportAnalytics.series`. */
  series: ReportAnalyticsSeriesPoint[];
}

export interface ConditionTrendGroup {
  conditions: ConditionTrend[];
  /** Reports with no recognised value; keeps the group summing to the total series. */
  unclassified: ConditionTrend;
}

export interface BarangayTrendRow {
  barangay: string;
  total: number;
  previousTotal: number;
  delta: number;
  rising: boolean;
}

export interface ReportAnalytics {
  period: ReportAnalyticsPeriod;
  totalSubmitted: number;
  series: ReportAnalyticsSeriesPoint[];
  comparison: {
    previousFrom: string;
    previousTo: string;
    previousTotal: number;
    previousSeries?: ReportAnalyticsSeriesPoint[];
    currentSeries?: ReportAnalyticsSeriesPoint[];
    currentTotal: number;
    delta: number;
  };
  risingRule: { ratio: number; minCases: number };
  seriesByCondition: {
    staffClassification: ConditionTrendGroup;
    possibleCondition: ConditionTrendGroup;
  };
  seriesByBarangay: { topN: number; rows: BarangayTrendRow[] };
  reportedConcern: ReportedConcernCount[];
  possibleCondition: PossibleConditionCount[];
  /** Office-born cases saved without an AI scan; never part of `possibleCondition`. */
  noAiScan: number;
  verificationOutcome: VerificationOutcomeSplit;
  validationByBarangay: BarangayValidationRow[];
  barangayScope: BarangayScope;
  validationWorkload: ValidationWorkload;
  workloadByStage: Array<{ status: string; count: number }>;
  reviewBacklog: ReviewBacklog;
  validationTurnaround: ValidationTurnaround;
  reviewTime: ReviewTimeComparison;
}

export interface ReportAnalyticsParams {
  from: string;
  to: string;
  barangay?: string;
  workflowStatus?: string;
  granularity?: "day" | "week";
  comparison?: "previous_month";
}

export interface ValidationWorkload {
  assignees: Array<{
    assigneeId: number;
    /** Opens the Cases list for this inspector; absent on older responses. */
    assigneeUuid?: string | null;
    name: string;
    openReports: number;
  }>;
  unassigned: number;
}

export interface ReviewBacklog {
  totalWaiting: number;
  /** Waiting longer than `targetDays`. */
  pastTarget: number;
  targetDays: number;
  buckets: ReportAnalyticsSeriesPoint[];
  oldestWaitingDays: number | null;
}

export interface ReportedConcernCount {
  concern: string;
  label: string;
  count: number;
  share: number;
}

export interface PossibleConditionCount {
  condition: string;
  count: number;
}

export interface VerificationOutcomeSplit {
  not_determined: number;
  verified: number;
  unable_to_verify: number;
}

export interface BarangayValidationRow {
  barangay: string;
  submitted: number;
  open: number;
  pastTargetDate: number;
  scheduled: number;
  unscheduled: number;
}

export interface BarangayScope {
  municipality: string;
  province: string;
  barangays: string[];
}

/** Submitted-to-reviewed durations for one window. */
export interface ReviewTime {
  source: string;
  reviewedCases: number;
  averageHours: number | null;
  medianHours: number | null;
  minHours: number | null;
  maxHours: number | null;
}

export interface ReviewTimeComparison {
  targetDays: number;
  current: ReviewTime;
  previous: ReviewTime;
}

export interface ValidationTurnaround {
  source: string;
  completed: number;
  /** Visits made within `targetDays` of assignment. */
  withinTarget: number;
  targetDays: number;
  averageHours: number | null;
  medianHours: number | null;
  minHours: number | null;
  maxHours: number | null;
  buckets: ReportAnalyticsSeriesPoint[];
}

export interface MonthlyReportSummary {
  month: string;
  period: {
    from: string;
    to: string;
  };
  reportedCases: number;
}

export interface AttentionItem {
  reportUuid: string;
  referenceCode: string | null;
  barangay: string | null;
  /** Days overdue (visits) or days waiting (reviews, unassigned); null when unmeasured. */
  days: number | null;
}

export interface AttentionGroup {
  /** Equals the Cases row count behind this group's drill-down. */
  total: number;
  oldestDays: number | null;
  items: AttentionItem[];
}

export interface DashboardAttention {
  openNext?: { reportUuid: string; referenceCode: string | null; priority: boolean; reason: PriorityReason };
  overdueVisits: AttentionGroup;
  unreviewed: AttentionGroup;
  unassigned: AttentionGroup;
}

export interface DashboardTargets {
  reviewDays: number;
  /** False while the office relies on the system default. */
  reviewDaysConfigured: boolean;
  /** Null until the office sets one: the dashboard shows a marked placeholder. */
  unassignedDays: number | null;
}

export interface DashboardSummary {
  totalSubmitted: number;
  attention?: DashboardAttention;
  targets?: DashboardTargets;
  counts: Record<ReviewStatus, number>;
  queues: DashboardQueueCounts;
  riskTriage?: RiskTriageSummary;
  recentReports: DiseaseReport[];
}

