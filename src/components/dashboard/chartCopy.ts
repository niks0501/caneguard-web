export const sourceCopy = {
  reported: {
    title: "Reported concerns",
    label: "Reported concern",
    help: "Concern entered when the report was submitted.",
  },
  ai: {
    title: "AI-suggested conditions",
    label: "AI suggestion",
    help: "AI suggestion for review, not a diagnosis.",
  },
  staff: {
    label: "SRA staff assessment",
    help: "SRA staff judgment, not a laboratory result.",
  },
  verification: {
    title: "Case verification outcomes",
    label: "Case verification",
    help: "Staff decision about the case, not confirmation of the AI suggestion.",
  },
  empty: "No submitted reports in this period.",
} as const;

export const dashboardChartCopy = {
  inflow: {
    title: "Reports over time",
  },
  barangayValidation: {
    title: "Barangay comparison",
  },
  locationMap: {
    title: "Field-report locations — Nasugbu",
    barangayLayer: "Barangay circles",
    gpsLayer: "GPS points",
    barangayLegendTitle: "Reports submitted per barangay",
    gpsLegendTitle: "Reports shown per location · observation date",
    gpsDefaultScope: "Open cases",
    gpsSampleNotice: "Sample only",
  },
} as const;

/**
 * Team throughput copy (Trends). Titles, a plain scope line and an empty
 * message per card. The two time targets are not worded here: the API sends
 * the day counts (`BuildReportAnalytics::REVIEW_TARGET_DAYS` and
 * `VISIT_TARGET_DAYS`) and the card prints them beside the measured value.
 */
export const throughputCopy = {
  heading: "Team throughput",
  reviewTime: {
    title: "Median time to first review",
    empty: "No reviewed reports in this period or the previous one.",
  },
  backlog: {
    title: "Review backlog by waiting age",
    scope: "Current queue, all submission dates",
    empty: "No submitted reports are waiting for a first review.",
  },
  workload: {
    title: "Open field-validation work per assignee",
    empty: "No open field-validation work in this period.",
  },
  turnaround: {
    title: "Field-validation turnaround",
    empty: "No completed validations in this period.",
  },
} as const;

/**
 * Condition and barangay trends (Trends). The rising rule is not worded
 * here: the API sends the ratio and the minimum case count, and the section
 * prints them from that payload, so the page never restates a threshold.
 */
export const trendsCopy = {
  heading: "Condition trends",
  staff: {
    title: "SRA staff assessments by submission date",
    remainder: "Missing or unrecognized staff assessment",
  },
  ai: {
    title: "AI suggestions by submission date",
    remainder: "Missing or unrecognized AI result",
  },
  barangays: {
    title: "Top barangays",
    empty: "No reports with a barangay in this period.",
  },
  rising: "Rising",
} as const;

/** The plain rising rule, printed once from the API payload's thresholds. */
export function risingRuleLine(rule: { ratio: number; minCases: number }): string {
  return `Rising: at least ${rule.ratio}× the previous period and at least ${rule.minCases} reports.`;
}
