import type { AxiosInstance } from "axios";
import { axiosClient } from "../../api/axiosClient";
import type {
  DashboardRepository,
  DashboardSummaryOptions,
  DashboardTargetsInput,
} from "../contracts/DashboardRepository";
import type {
  DashboardSummary,
  ReportAnalytics,
  ReportAnalyticsParams,
} from "../../domain/dashboard.types";
import { mapDashboard, mapReportAnalytics } from "./mappers/dashboard.mapper";
import {
  analyticsResponseSchema,
  type AnalyticsParams,
} from "./schemas/analytics.schema";
import { dashboardResponseSchema } from "./schemas/dashboard.schema";

export class ApiDashboardRepository implements DashboardRepository {
  private readonly client: AxiosInstance;

  constructor(client: AxiosInstance = axiosClient) {
    this.client = client;
  }

  async getSummary(month?: string, options?: DashboardSummaryOptions): Promise<DashboardSummary> {
    const response = await this.client.get("/api/v1/dashboard/summary", {
      params: {
        ...(month ? { month } : {}),
        ...(options?.include ? { include: options.include } : {}),
        ...(options?.recentLimit ? { recent_limit: options.recentLimit } : {}),
        ...(options?.filters?.barangay ? { barangay: options.filters.barangay } : {}),
        ...(options?.filters?.workflowStatus ? { workflow_status: options.filters.workflowStatus } : {}),
        ...(options?.filters?.dateFrom ? { date_from: options.filters.dateFrom } : {}),
        ...(options?.filters?.dateTo ? { date_to: options.filters.dateTo } : {}),
      },
    });
    return mapDashboard(dashboardResponseSchema.parse(response.data));
  }

  async updateTargets(input: DashboardTargetsInput): Promise<void> {
    await this.client.put("/api/v1/dashboard/targets", {
      ...(input.reviewTargetDays !== undefined ? { review_target_days: input.reviewTargetDays } : {}),
      ...(input.unassignedTargetDays !== undefined ? { unassigned_target_days: input.unassignedTargetDays } : {}),
    });
  }

  async getAnalytics(params: ReportAnalyticsParams): Promise<ReportAnalytics> {
    const query: AnalyticsParams = {
      from: params.from,
      to: params.to,
      ...(params.granularity ? { granularity: params.granularity } : {}),
      ...(params.comparison ? { comparison: params.comparison } : {}),
      ...(params.barangay ? { barangay: params.barangay } : {}),
      ...(params.workflowStatus ? { workflow_status: params.workflowStatus } : {}),
    };
    const response = await this.client.get("/api/v1/reports/analytics", {
      params: query,
    });
    return mapReportAnalytics(analyticsResponseSchema.parse(response.data));
  }
}
