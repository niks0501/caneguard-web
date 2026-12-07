import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { fieldSurveysKeys } from "./fieldSurveys";
import { fieldValidationKeys } from "./fieldValidationQueries";
import { invalidateReportDependentQueries } from "./reportInvalidation";
import { reportKeys } from "./reportQueries";
import { analyticsKeys } from "./useAnalytics";
import { dashboardKeys } from "./useDashboard";

describe("invalidateReportDependentQueries", () => {
  it("invalidates fieldSurveysKeys.all alongside report, dashboard, analytics, and field validation queries", async () => {
    const queryClient = new QueryClient();
    const spy = vi.spyOn(queryClient, "invalidateQueries");

    await invalidateReportDependentQueries(queryClient, { reportId: "report-123" });

    expect(spy).toHaveBeenCalledWith({ queryKey: fieldSurveysKeys.all });
    expect(spy).toHaveBeenCalledWith({ queryKey: reportKeys.lists() });
    expect(spy).toHaveBeenCalledWith({ queryKey: dashboardKeys.all });
    expect(spy).toHaveBeenCalledWith({ queryKey: analyticsKeys.all });
    expect(spy).toHaveBeenCalledWith({ queryKey: fieldValidationKeys.all });
    expect(spy).toHaveBeenCalledWith({ queryKey: reportKeys.detail("report-123"), exact: true });
    expect(spy).toHaveBeenCalledWith({ queryKey: reportKeys.possibleMatches("report-123"), exact: true });
  });
});
