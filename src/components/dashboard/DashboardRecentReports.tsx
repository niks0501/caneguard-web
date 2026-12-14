import { useNavigate } from "react-router";
import { routes } from "../../app/routes";
import { manilaDateAt } from "../../domain/reportingTime";
import { authorityClassifiedConditionLabels, noAiScanLabel } from "../../domain/report.metadata";
import { sourceCopy } from "./chartCopy";
import { aiSuggestionLabels } from "./reportedConcern";
import { verificationLabels } from "./verificationLegendData";
import { deriveWorkflowStatus } from "../../domain/workflowStatus";
import type { DiseaseReport } from "../../domain/report.types";
import {
  QueueAffectedAreaCell,
  QueueCaseCell,
  QueueLocationCell,
  QueueReviewLink,
  QueueStatusCell,
  type QueueRowView,
} from "../reports/QueueRowCells";

const QUEUE_HEADERS = [
  "Case",
  "Location",
  "Condition details",
  "Affected Area",
  "Status",
  "Action",
] as const;

/** Whole Manila calendar days a report has waited since submission. */
function waitingDays(submittedAt: string): number {
  const submitted = manilaDateAt(new Date(submittedAt));
  const days = Math.round(
    (new Date(`${manilaDateAt()}T00:00:00Z`).getTime() - new Date(`${submitted}T00:00:00Z`).getTime()) /
      86_400_000,
  );
  return Math.max(0, days);
}

export function DashboardRecentReports({
  reports,
}: {
  reports: DiseaseReport[];
}) {
  const navigate = useNavigate();

  const queueState = (uuid: string) => ({
    reviewQueue: {
      returnTo: routes.dashboard,
      filters: {},
      snapshotOnly: true,
      remainingIds: reports
        .slice(reports.findIndex((report) => report.uuid === uuid) + 1)
        .map((report) => report.uuid),
      reviewedIds: [],
      loadedPosition: reports.findIndex((report) => report.uuid === uuid) + 1,
    },
  });

  const openCase = (uuid: string) => {
    navigate(routes.reportDetail(uuid), { state: queueState(uuid) });
  };

  return (
    <>
    <div className="table-scroll">
      <table className="report-table report-table--queue dashboard-report-table">
        <colgroup>
          <col className="dashboard-report-table__col-case" />
          <col className="dashboard-report-table__col-location" />
          <col className="dashboard-report-table__col-condition" />
          <col className="dashboard-report-table__col-area" />
          <col className="dashboard-report-table__col-status" />
          <col className="dashboard-report-table__col-review" />
        </colgroup>
        <thead>
          <tr>
            {QUEUE_HEADERS.map((header) => (
              <th
                scope="col"
                key={header}
                className={
                  header === QUEUE_HEADERS[2]
                    ? "dashboard-report-table__cell-condition"
                    : header === "Status"
                      ? "dashboard-report-table__cell-status"
                      : undefined
                }
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {reports.map((report) => {
            const row: QueueRowView = report;
            const verification = report.lifecycle?.verificationOutcome;
            const assessment = report.authorityClassifiedCondition;
            return (
              <tr
                className={`report-row report-row--${report.reviewStatus}`}
                data-review-status={report.reviewStatus}
                key={report.uuid}
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    openCase(report.uuid);
                  }
                }}
              >
                <td>
                  <QueueCaseCell row={row} conditionLabel="the AI suggestion" />
                </td>
                <td data-label="Location">
                  <QueueLocationCell row={row} />
                </td>
                <td className="dashboard-report-table__cell-condition" data-label={QUEUE_HEADERS[2]} aria-description={`${sourceCopy.ai.help} ${sourceCopy.staff.help}`}>
                  <span className="source-value">
                    {sourceCopy.ai.label}: <strong>{report.predictedDisease === null
                      ? noAiScanLabel : aiSuggestionLabels[report.predictedDisease] ?? "Unavailable"}</strong>
                  </span>
                  <span className="source-value">
                    {sourceCopy.staff.label}: <strong>{assessment == null
                      ? "Not recorded" : authorityClassifiedConditionLabels[assessment] ?? "Unavailable"}</strong>
                  </span>
                </td>
                <td data-label="Affected Area">
                  <QueueAffectedAreaCell row={row} />
                </td>
                <td className="dashboard-report-table__cell-status" data-label="Status" aria-description={sourceCopy.verification.help}>
                  <QueueStatusCell row={row} showIcon hideTrack />
                  <span className="source-value">
                    {sourceCopy.verification.label}: <strong>{verification ? verificationLabels[verification] : "Unavailable"}</strong>
                  </span>
                  {deriveWorkflowStatus(report) === "needs_review" ? (
                    <span className="table-secondary dashboard-report-table__waiting">
                      {`Waiting ${waitingDays(report.submittedAt)} ${waitingDays(report.submittedAt) === 1 ? "day" : "days"}`}
                    </span>
                  ) : null}
                </td>
                <td className="report-review-cell">
                  <QueueReviewLink row={row} state={queueState(report.uuid)} label="Open case" />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    </>
  );
}
