import { Printer, RotateCcw } from "lucide-react";
import { useState } from "react";
import { actionTakenLabels } from "../../domain/report.metadata";
import type { DiseaseReport } from "../../domain/report.types";
import { formatDateTime } from "../../lib/formatters";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { roundsOf } from "./followUpRounds";

const stamp = (value?: string | null) => (value ? formatDateTime(value) : "Time not recorded");

export function ResolvedCaseSummary({ report, onReopen, reopenDisabled = false, reopenError = null }: {
  report: DiseaseReport;
  onReopen: () => void;
  reopenDisabled?: boolean;
  reopenError?: string | null;
}) {
  const [timelineOpen, setTimelineOpen] = useState(false);
  // The current round may be the one that closed with the case, so the field check
  // comes from the last round whose visit actually came back, not from that round alone.
  const returnedVisits = roundsOf(report).filter((round) => round.completion);
  const lastVisit = returnedVisits[returnedVisits.length - 1];
  const visit = lastVisit?.completion ?? report.fieldValidationAssignment?.completion;
  const inspector = lastVisit?.assignee.name ?? report.fieldValidationAssignment?.assignee.name ?? report.latestValidation?.assignee?.name ?? "Inspector";
  const visitedAt = visit?.visitedAt ?? report.latestValidation?.visitedAt;
  const hasVisit = Boolean(visit) || Boolean(report.latestValidation);
  const action = report.actionTaken ? actionTakenLabels[report.actionTaken] : "Case closed";
  const reviewer = report.reviewedBy ?? "Reviewer not recorded";
  const timeline = [
    { label: "Reported", who: report.submittedByName, at: report.submittedAt },
    { label: "Reviewed", who: "First opened", at: report.firstReviewedAt },
    {
      label: "Field check",
      who: hasVisit
        ? `${returnedVisits.length > 1 ? `${returnedVisits.length} visits · last by ` : ""}${inspector}`
        : "No visit needed",
      at: visitedAt,
    },
    { label: "Resolved", who: reviewer, at: report.reviewedAt },
  ];
  return (
    <section className="resolved-summary" aria-labelledby="resolved-summary-heading">
      <div className="resolved-summary__banner">
        <div>
          <h2 id="resolved-summary-heading">Resolved · {action}</h2>
          <p>{reviewer} · {stamp(report.reviewedAt)}</p>
        </div>
        <div className="resolved-summary__actions">
          <Button type="button" variant="secondary" onClick={() => setTimelineOpen(true)}>Timeline</Button>
          <Button type="button" variant="secondary" icon={<Printer aria-hidden="true" />} onClick={() => window.print()}>Print</Button>
          <Button type="button" icon={<RotateCcw aria-hidden="true" />} disabled={reopenDisabled} onClick={onReopen}>Reopen case</Button>
        </div>
      </div>
      {reopenError ? <p role="alert" className="form-error">{reopenError}</p> : null}
      <Modal title="Case timeline" open={timelineOpen} onClose={() => setTimelineOpen(false)}>
      <ol className="resolved-summary__timeline" aria-label="Case timeline">
        {timeline.map((row) => (
          <li key={row.label}>
            <strong>{row.label}</strong>
            <span>{row.who}</span>
            <span>{row.at ? stamp(row.at) : "—"}</span>
          </li>
        ))}
      </ol>
      </Modal>
    </section>
  );
}
