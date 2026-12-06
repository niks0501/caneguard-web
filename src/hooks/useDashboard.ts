import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  DashboardSummaryOptions,
  DashboardTargetsInput,
} from "../data/contracts/DashboardRepository";
import { dashboardRepository } from "../services/dashboard.service";
import { analyticsKeys } from "./useAnalytics";
import { getOperationalQueryRefreshOptions } from "./queryRefresh";

export const dashboardKeys = {
  all: ["dashboard"] as const,
  summary: (month?: string, options?: DashboardSummaryOptions) =>
    [...dashboardKeys.all, "summary", month ?? "current", options ?? {}] as const,
};

/** First-paint slice: counts, queues and the 10 most recent reports. */
export const dashboardSummaryOptions: DashboardSummaryOptions = {
  include: "counts,queues,recent,attention",
  recentLimit: 10,
};

export function useDashboard(month?: string, options?: DashboardSummaryOptions) {
  return useQuery({
    queryKey: dashboardKeys.summary(month, options),
    queryFn: () => dashboardRepository.getSummary(month, options),
    placeholderData: (previousData) => previousData,
    ...getOperationalQueryRefreshOptions(),
  });
}

/** Saves the office's dashboard targets, then reloads every dashboard figure that reads them. */
export function useUpdateDashboardTargets() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: DashboardTargetsInput) => dashboardRepository.updateTargets(input),
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      queryClient.invalidateQueries({ queryKey: analyticsKeys.all }),
    ]),
  });
}
