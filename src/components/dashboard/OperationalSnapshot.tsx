import {
  CheckCircle2,
  CircleHelp,
  ClipboardCheck,
  Minus,
  Rows3,
  ShieldCheck,
  TriangleAlert,
  UserRoundX,
} from "lucide-react";
import type { ReactNode } from "react";
import { routes } from "../../app/routes";
import type {
  DashboardSummary,
  ReportAnalytics,
} from "../../domain/dashboard.types";
import { KpiCard } from "./KpiCard";
import {
  COMPARISON_UNAVAILABLE,
  comparisonWindowTooltip,
  deltaSupportLine,
} from "./kpiSupport";
import {
  REVIEW_TOOLTIP,
  UNASSIGNED_TOOLTIP,
  VISIT_TOOLTIP,
  queueCasesHref,
  reviewKpi,
  scopeCaption,
  submittedTooltip,
  unassignedKpi,
  visitKpi,
  type KpiStatus,
  type QueueScope,
} from "./kpiModels";
import { SegmentedBar } from "./SegmentedBar";
import { Sparkline } from "./Sparkline";
import { formatWindow } from "./dashboardScope";
import type { MetricSegment } from "./metricSegments";

function statusIcon(status: KpiStatus): ReactNode {
  if (status.tone === "ok") return <CheckCircle2 strokeWidth={1.75} />;
  if (status.tone === "behind") return <TriangleAlert strokeWidth={1.75} />;
  return <CircleHelp strokeWidth={1.75} />;
}

/**
 * Level 2: the four KPI cards (BAT 405). Each card names its figure in plain
 * words and shows the value, the target or a marked placeholder, the period,
 * a status as icon plus text, a tooltip defining how it is computed, and the
 * Cases list it opens. The three queue cards read the live queues with the
 * page's Barangay and Status filters, the same population the drill-down
 * lists, so the number on the card equals the rows behind it. The decorative
 * waiting-age donut and the zero-value progress bar are gone: a value of zero
 * prints "Nothing waiting" instead of an empty graphic.
 */
export function OperationalSnapshot({
  summary,
  analytics,
  analyticsFailed,
  monthToDate,
  scope,
}: {
  summary: DashboardSummary;
  analytics?: ReportAnalytics;
  analyticsFailed: boolean;
  /** True while the scoped window stops at today (month-to-date scope). */
  monthToDate: boolean;
  scope: QueueScope;
}) {
  const review = reviewKpi(summary);
  const visits = visitKpi(summary);
  const unassigned = unassignedKpi(summary);
  const caption = scopeCaption(scope);

  const unscheduled = Math.max(
    0,
    summary.queues.needs_visit - summary.queues.follow_up_due - summary.queues.upcoming,
  );
  const scheduleSplit: MetricSegment[] =
    summary.queues.needs_visit === 0
      ? []
      : [
          { label: "Past target date", count: summary.queues.follow_up_due },
          { label: "Scheduled ahead", count: summary.queues.upcoming },
          { label: "Unscheduled", count: unscheduled },
        ];

  // The count covers the scoped period, so its Cases list opens on exactly that period.
  const submittedParams = new URLSearchParams(
    analytics ? { date_from: analytics.period.from, date_to: analytics.period.to } : {},
  );
  if (scope.barangay) submittedParams.set("barangay", scope.barangay);
  if (scope.workflowStatus) submittedParams.set("workflow_status", scope.workflowStatus);
  const submittedQuery = submittedParams.toString();
  const submittedCasesHref = submittedQuery ? `${routes.reports}?${submittedQuery}` : routes.reports;

  const delta = analytics?.comparison.delta ?? 0;
  const submittedStatus: KpiStatus & { icon: ReactNode } = {
    text: analytics ? deltaSupportLine(delta, monthToDate) : COMPARISON_UNAVAILABLE,
    tone: "unset",
    icon: <Minus strokeWidth={1.75} />,
  };

  return (
    <div className="dashboard-grid">
      <div className="col-3">
        <KpiCard
          label="Submitted reports"
          value={analytics ? String(analytics.totalSubmitted) : "—"}
          unavailable={!analytics}
          status={submittedStatus}
          support="Target: none, shown for context"
          supportTooltip={
            analytics
              ? `${submittedTooltip(analytics)} ${comparisonWindowTooltip(
                  analytics.comparison.previousFrom,
                  analytics.comparison.previousTo,
                  monthToDate,
                )}`
              : submittedTooltip(undefined)
          }
          period={analytics ? `Period ${formatWindow(analytics.period.from, analytics.period.to)}` : undefined}
          icon={<Rows3 aria-hidden="true" strokeWidth={1.75} />}
          href={submittedCasesHref}
          linkLabel={analytics ? "Open this period's cases" : "Open Cases"}
          actionLabel="Open cases"
        >
          {analytics ? (
            <Sparkline
              points={analytics.series.map((point) => point.count)}
              label={`Submissions ${formatWindow(analytics.period.from, analytics.period.to)}`}
            />
          ) : null}
        </KpiCard>
      </div>
      <div className="col-3">
        <KpiCard
          label="Waiting for review"
          value={String(review.value)}
          status={{ ...review.status, icon: statusIcon(review.status) }}
          support={review.detail}
          target={review.target}
          supportTooltip={REVIEW_TOOLTIP}
          period={caption}
          icon={<ShieldCheck aria-hidden="true" strokeWidth={1.75} />}
          href={queueCasesHref("needs_review", scope)}
          linkLabel="Open reports waiting for review in Cases"
          actionLabel="Open reports to review"
        />
      </div>
      <div className="col-3">
        <KpiCard
          label="Field visits past target date"
          value={String(visits.value)}
          status={{ ...visits.status, icon: statusIcon(visits.status) }}
          support={visits.detail}
          target={visits.target}
          supportTooltip={VISIT_TOOLTIP}
          period={caption}
          icon={<ClipboardCheck aria-hidden="true" strokeWidth={1.75} />}
          href={queueCasesHref("follow_up_due", scope)}
          linkLabel="Open overdue field visits in Cases"
          actionLabel="Open overdue visits"
        >
          {scheduleSplit.length > 0 ? (
            <SegmentedBar label="Open field visits by schedule" segments={scheduleSplit} />
          ) : null}
        </KpiCard>
      </div>
      <div className="col-3">
        <KpiCard
          label="Waiting for an inspector"
          value={String(unassigned.value)}
          status={{ ...unassigned.status, icon: unassigned.value === 0 ? statusIcon(unassigned.status) : <UserRoundX strokeWidth={1.75} /> }}
          support={unassigned.detail}
          target={unassigned.target}
          supportTooltip={UNASSIGNED_TOOLTIP}
          period={caption}
          icon={<CircleHelp aria-hidden="true" strokeWidth={1.75} />}
          href={queueCasesHref("unverified_no_active_work", scope)}
          linkLabel="Open reports waiting for an inspector in Cases"
          actionLabel="Open reports to assign"
        />
      </div>
      {analyticsFailed && !analytics ? (
        <p className="dashboard-section__meta col-12" role="status">
          Period figures are unavailable right now. The live queue cards above are current.
        </p>
      ) : null}
    </div>
  );
}
