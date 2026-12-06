import { useNavigate } from "react-router";
import { routes } from "../../app/routes";
import { manilaDateAt } from "../../domain/reportingTime";
import { deriveWorkflowStatus } from "../../domain/workflowStatus";
import type { DiseaseReport } from "../../domain/report.types";
import {
  QueueAffectedAreaCell,
  QueueCaseCell,
  QueueConditionCell,
  QueueLocationCell,
  QueueReviewLink,
  QueueStatusCell,
  type QueueRowView,
} from "../reports/QueueRowCells";

/**
 * The dashboard's latest-cases glance uses the same six-column reviewer queue
 * as every register, so a case reads identically wherever it appears. Rows stay
 * keyboard-openable and carry the displayed queue snapshot.
 */
const QUEUE_HEADERS = [
  "Case",
  "Location",
  "Possible Condition (AI)",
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
                  header === "Possible Condition (AI)"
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
                  <QueueCaseCell row={row} />
                </td>
                <td data-label="Location">
                  <QueueLocationCell row={row} />
                </td>
                <td className="dashboard-report-table__cell-condition" data-label="Possible Condition (AI)">
                  <QueueConditionCell row={row} />
                </td>
                <td data-label="Affected Area">
                  <QueueAffectedAreaCell row={row} />
                </td>
                <td className="dashboard-report-table__cell-status" data-label="Status">
                  <QueueStatusCell row={row} showIcon hideTrack />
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
