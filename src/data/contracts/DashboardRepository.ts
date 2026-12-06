import type {
  DashboardSummary,
  ReportAnalytics,
  ReportAnalyticsParams,
} from "../../domain/dashboard.types";

export interface DashboardSummaryOptions {
  /** Payload split (overhaul P1): slices after the always-present counts. */
  include?: string;
  recentLimit?: number;
  /** Cross-filters. Barangay and status narrow queues, attention and recent; dates only recent. */
  filters?: DashboardSummaryFilters;
}

export interface DashboardSummaryFilters {
  barangay?: string;
  workflowStatus?: string;
  dateFrom?: string;
  dateTo?: string;
}

export interface DashboardTargetsInput {
  /** Null clears the office's own value (review falls back to the system default). */
  reviewTargetDays?: number | null;
  unassignedTargetDays?: number | null;
}

export interface DashboardRepository {
  updateTargets(input: DashboardTargetsInput): Promise<void>;
  getSummary(month?: string, options?: DashboardSummaryOptions): Promise<DashboardSummary>;
  getAnalytics(params: ReportAnalyticsParams): Promise<ReportAnalytics>;
}
