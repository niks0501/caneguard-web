import type { CSSProperties } from "react";
import type { ReportAnalytics } from "../../domain/dashboard.types";
import { noAiScanLabel } from "../../domain/report.metadata";
import { DecisionChartFrame } from "./DecisionChartFrame";
import { SourceMark } from "./SourceMark";
import { VerificationLegend } from "./VerificationLegend";
import { sourceCopy } from "./chartCopy";
import { reportCount, submittedCount } from "./countUnits";
import { kpiBandFillClass, kpiBandForIndex } from "./kpiBandEncoding";
import { aiSuggestionLabels, REPORTED_CONCERNS } from "./reportedConcern";

export function ConcernVsConditionBars({ analytics, scopeLabel }: {
  analytics: ReportAnalytics;
  scopeLabel: string;
}) {
  const reported = REPORTED_CONCERNS.map(({ value, label }) => ({
    label,
    count: analytics.reportedConcern.find((row) => row.concern === value)?.count ?? 0,
  }));
  const suggestions = Object.entries(aiSuggestionLabels).map(([value, label]) => ({
    label,
    count: analytics.possibleCondition.find((row) => row.condition === value)?.count ?? 0,
  }));
  suggestions.push({ label: noAiScanLabel, count: analytics.noAiScan });
  const panels = [
    { id: "chart-reported", copy: sourceCopy.reported, rows: reported },
    { id: "chart-ai", copy: sourceCopy.ai, rows: suggestions },
  ];
  const max = Math.max(1, ...[...reported, ...suggestions].map((row) => row.count));
  // Equal count columns keep each unit of bar length identical across both panels.
  const scale = { "--count-width": `${String(max).length + 1}ch` } as CSSProperties;
  const period = `${scopeLabel} · ${submittedCount(analytics.totalSubmitted)}`;

  return (
    <>
      {panels.map(({ id, copy, rows }) => (
        <DecisionChartFrame
          key={id}
          titleId={id}
          title={copy.title}
          periodLine={period}
          chartLabel={`${copy.title}. ${copy.help}`}
          interactive
          empty={analytics.totalSubmitted === 0}
          emptyMessage={sourceCopy.empty}
          tableCaption={`${copy.title}. ${scopeLabel}`}
          tableHead={[copy.label, "Submitted reports"]}
          tableRows={rows.map(({ label, count }) => [label, String(count)])}
          span="col-6"
        >
          <div className="source-bars" style={scale}>
            {rows.map(({ label, count }, index) => {
              const noScan = label === noAiScanLabel;
              return (
                <SourceMark
                  key={label}
                  className={noScan ? "source-bar source-bar--separate" : "source-bar"}
                  reading={`${noScan ? label : `${copy.label}: ${label}`} · ${reportCount(count)} · ${scopeLabel}`}
                  help={noScan ? "No AI suggestion was recorded." : copy.help}
                >
                  <span>{label}</span>
                  <span>
                    <span
                      className={`source-bar__fill ${kpiBandFillClass(kpiBandForIndex(index))}`}
                      style={{ width: `${(count / max) * 100}%` }}
                    />
                  </span>
                  <strong>{count}</strong>
                </SourceMark>
              );
            })}
          </div>
        </DecisionChartFrame>
      ))}
      <VerificationLegend outcome={analytics.verificationOutcome} period={period} />
    </>
  );
}
