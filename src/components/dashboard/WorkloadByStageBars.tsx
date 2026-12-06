import { Link, useNavigate } from "react-router";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { routes } from "../../app/routes";
import type { ReportAnalytics } from "../../domain/dashboard.types";
import { workflowStatusLabels, type WorkflowStatus } from "../../domain/workflowStatus";
import { useTheme } from "../../theme/useTheme";
import { DecisionChartFrame } from "./DecisionChartFrame";
import { bandColor, chartTheme, chartTooltipProps } from "./chartTheme";
import { reportCount } from "./countUnits";
import type { KpiBand } from "./kpiBandEncoding";

const STAGE_BAND: KpiBand = 2;

export const WORKLOAD_BY_STAGE_TITLE = "Workload by stage (number of reports)";

/** Cases list for one stage, carrying the page's period and barangay. */
function stageReportsPath(
  status: string,
  period: { from: string; to: string },
  barangay?: string,
): string {
  const params = new URLSearchParams({ workflow_status: status, date_from: period.from, date_to: period.to });
  if (barangay) params.set("barangay", barangay);
  return `${routes.reports}?${params.toString()}`;
}

function stageLabel(status: string): string {
  return workflowStatusLabels[status as WorkflowStatus] ?? status;
}

/**
 * Case age and workload by stage: how many reports submitted in the period sit
 * at each workflow stage now. Each bar is the count of the Cases rows for the
 * same period, filters and stage, and opens exactly those rows.
 */
export function WorkloadByStageBars({
  analytics,
  scopeLabel,
  barangay,
}: {
  analytics: ReportAnalytics;
  scopeLabel: string;
  barangay?: string;
}) {
  useTheme();
  const navigate = useNavigate();
  const rows = analytics.workloadByStage.map((stage) => ({
    status: stage.status,
    label: stageLabel(stage.status),
    count: stage.count,
  }));
  const empty = rows.every((row) => row.count === 0);

  return (
    <DecisionChartFrame
      titleId="chart-workload-stage"
      title={WORKLOAD_BY_STAGE_TITLE}
      periodLine={scopeLabel}
      chartLabel={`${WORKLOAD_BY_STAGE_TITLE}: ${rows.map((row) => `${row.label} ${reportCount(row.count)}`).join("; ")}`}
      empty={empty}
      emptyMessage="No submitted reports in this period."
      tableCaption={`${WORKLOAD_BY_STAGE_TITLE}. ${scopeLabel}`}
      tableHead={["Stage", "Reports"]}
      tableRows={rows.map((row) => [row.label, String(row.count)])}
      span="col-6"
    >
      <div className="decision-chart__canvas decision-chart__canvas--md">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 36, bottom: 0, left: 8 }}>
            <CartesianGrid stroke={chartTheme.border} strokeDasharray="3 3" horizontal={false} />
            <XAxis
              type="number"
              domain={[0, (max: number) => Math.max(max, 1)]}
              allowDecimals={false}
              tick={{ fontSize: chartTheme.tickFontSize, fill: chartTheme.secondaryText }}
            />
            <YAxis
              type="category"
              dataKey="label"
              width="auto"
              tick={{ fontSize: chartTheme.tickFontSize, fill: chartTheme.text }}
            />
            <Tooltip {...chartTooltipProps()} />
            <Bar
              dataKey="count"
              name="Reports"
              fill={bandColor(STAGE_BAND)}
              cursor="pointer"
              onClick={(data) => {
                const status = (data as unknown as { status?: string }).status;
                if (status) navigate(stageReportsPath(status, analytics.period, barangay));
              }}
              isAnimationActive={false}
            >
              <LabelList
                dataKey="count"
                position="right"
                fill={chartTheme.text}
                fontSize={chartTheme.tickFontSize}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="decision-chart__drill">
        <summary>Open a stage&rsquo;s cases</summary>
        <ul className="decision-chart__rows">
          {rows.map((row) => (
            <li key={row.status}>
              <Link to={stageReportsPath(row.status, analytics.period, barangay)}>
                <strong>{row.label}</strong>
                <span>{reportCount(row.count)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </details>
    </DecisionChartFrame>
  );
}
