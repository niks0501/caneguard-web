import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  ReportAnalytics,
  ReportAnalyticsSeriesPoint,
} from "../../domain/dashboard.types";
import { DecisionChartFrame } from "./DecisionChartFrame";
import { dashboardChartCopy } from "./chartCopy";
import { bandColor, chartTheme, chartTooltipProps } from "./chartTheme";
import { reportCount } from "./countUnits";
import { kpiBandFillClass, type KpiBand } from "./kpiBandEncoding";
import { formatWindow } from "./dashboardScope";
import { useTheme } from "../../theme/useTheme";

function shortTick(value: string): string {
  return value.length === 10 ? value.slice(5).replace("-", "/") : value;
}

/** Band slots for the pair: this period deep, the previous window light. */
const CURRENT_BAND: KpiBand = 2;
const PREVIOUS_BAND: KpiBand = 1;

/**
 * C1 · Inflow: this period vs the same-length previous period (overhaul
 * §3.4, decision D2). Grouped bars per bucket; the previous window is
 * fetched with the same granularity and paired by relative bucket position.
 * Both series are flat solids from the shared band ramp — a deep brand tone
 * for this period and a deepened brand light for the previous window — so the
 * comparison rests on one measured 3:1 fill pair plus the printed legend
 * totals, never on a texture.
 */
export function InflowComparisonBars({
  analytics,
  previousSeries,
  scopeLabel,
}: {
  analytics: ReportAnalytics;
  previousSeries?: ReportAnalyticsSeriesPoint[];
  scopeLabel: string;
}) {
  const copy = dashboardChartCopy.inflow;
  // A theme change repaints the literal Recharts colours read from the tokens.
  useTheme();
  const rows = (analytics.comparison.currentSeries ?? analytics.series).map((point, index) => ({
    label: point.label,
    current: point.count,
    previous: previousSeries?.[index]?.count ?? null,
    previousLabel: previousSeries?.[index]?.label,
  }));
  const comparisonAvailable = previousSeries !== undefined &&
    rows.every((row) => row.previous !== null);
  const comparison = analytics.comparison;
  const periodLine = `${scopeLabel} vs ${formatWindow(comparison.previousFrom, comparison.previousTo)}`;
  const empty = analytics.totalSubmitted === 0 &&
    comparisonAvailable && comparison.previousTotal === 0;

  return (
    <DecisionChartFrame
      titleId="chart-inflow"
      title={copy.title}
      periodLine={periodLine}
      chartLabel={`${copy.title}: ${reportCount(analytics.totalSubmitted, "submitted")} this period; ${comparisonAvailable ? `${reportCount(comparison.previousTotal)} in the previous period` : "previous period unavailable"}`}
      empty={empty}
      emptyMessage="No submitted reports in this period."
      tableCaption={`${copy.title}. ${periodLine}`}
      tableHead={["Bucket", "Reports this period", "Reports previous period"]}
      tableRows={rows.map((row) => [
        row.label,
        String(row.current),
        row.previous === null ? "Unavailable" : String(row.previous),
      ])}
      span="col-12"
    >
      <div className="decision-chart__canvas decision-chart__canvas--md">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.border} vertical={false} />
            <XAxis
              dataKey="label"
              tickFormatter={shortTick}
              tick={{ fontSize: chartTheme.tickFontSize, fill: chartTheme.secondaryText }}
              interval="preserveStartEnd"
            />
            <YAxis
              allowDecimals={false}
              domain={[0, (max: number) => Math.max(max, 1)]}
              tick={{ fontSize: chartTheme.tickFontSize, fill: chartTheme.secondaryText }}
            />
            <Tooltip {...chartTooltipProps()}
              formatter={(value, name) => [
                value,
                name === "current" ? "Reports this period" : "Reports previous period",
              ]}
              labelFormatter={(_, payload) => {
                const point = payload[0]?.payload as (typeof rows)[number] | undefined;
                return point?.previousLabel
                  ? `${point.label} vs ${point.previousLabel}`
                  : `Bucket ${point?.label ?? "unavailable"}`;
              }}
            />
            <Line
              type="monotone"
              dataKey="current"
              name="current"
              stroke={bandColor(CURRENT_BAND)}
              strokeWidth={2.5}
              dot={{ r: 3 }}
              isAnimationActive={false}
            />
            {comparisonAvailable ? <Line
              type="monotone"
              dataKey="previous"
              name="previous"
              stroke={bandColor(PREVIOUS_BAND)}
              strokeWidth={2}
              strokeDasharray="6 4"
              dot={{ r: 3 }}
              isAnimationActive={false}
            /> : null}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ul className="decision-chart__legend">
        <li>
          <span
            className={`decision-chart__swatch decision-chart__swatch--current ${kpiBandFillClass(CURRENT_BAND)}`}
            data-series-band={CURRENT_BAND}
            aria-hidden="true"
          />
          This period ({reportCount(analytics.totalSubmitted)})
        </li>
        <li>
          {comparisonAvailable ? (
            <span
              className={`decision-chart__swatch decision-chart__swatch--previous ${kpiBandFillClass(PREVIOUS_BAND)}`}
              data-series-band={PREVIOUS_BAND}
              aria-hidden="true"
            />
          ) : null}
          {comparisonAvailable ? `Previous period (${reportCount(comparison.previousTotal)})` : "Previous period unavailable"}
        </li>
      </ul>
    </DecisionChartFrame>
  );
}
