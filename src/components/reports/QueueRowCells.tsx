import { CalendarClock, CircleCheckBig, Eye, Footprints, Inbox, type LucideIcon } from "lucide-react";
import { Link } from "react-router";
import { priorityLabel } from "../../domain/priorityLabel";
import { routes } from "../../app/routes";
import { detailRequestChipLabel } from "../../domain/detailRequests";
import { authorityClassifiedConditionLabels, followUpOutcomeLabels } from "../../domain/report.metadata";
import type {
  AuthorityClassifiedCondition,
  DetailRequestFlag,
  DiseaseKey,
  LatestValidationSummary,
  MeasurementProvenance,
  PriorityReason,
  ReportLifecycle,
  ReportMachineFacts,
} from "../../domain/report.types";
import {
  deriveWorkflowStatus,
  deriveWorkflowStatusChipLabel,
  deriveWorkflowTrackReached,
  isFollowUpReceived,
  workflowTrackSteps,
  type WorkflowStatus,
  type WorkflowStatusInput,
} from "../../domain/workflowStatus";
import { formatCalendarDate, formatDate, formatMeasuredArea } from "../../lib/formatters";
import { DiseaseBadge } from "./ReportBadges";

/**
 * The six-column reviewer queue is one language across every case surface
 * (register, monitoring, dashboard recent cases, map observations). Each
 * surface normalizes its own payload into this view so the Case, Location,
 * Possible Condition, Affected Area, Case Status and Review cells can never
 * drift apart.
 */
export interface QueueRowView {
  uuid: string;
  referenceCode: string;
  priority?: boolean;
  priorityReason?: PriorityReason;
  barangay: string;
  municipality?: string | null;
  province?: string | null;
  farmReference?: string | null;
  mismatchReported?: boolean | null;
  machineFacts?: ReportMachineFacts;
  locationUnavailable?: boolean;
  predictedDisease: DiseaseKey | null;
  authorityClassifiedCondition?: AuthorityClassifiedCondition | null;
  affectedAreaHectares?: number | null;
  affectedAreaMeasurement?: MeasurementProvenance | null;
  lifecycle?: ReportLifecycle;
  fieldValidationCompleted?: boolean;
  firstReviewedAt?: string | null;
  scheduledRevisit?: boolean | null;
  latestValidation?: LatestValidationSummary | null;
  detailRequestFlag?: DetailRequestFlag;
  submittedAt?: string;
  followUp?: (WorkflowStatusInput["followUp"] & { overdue?: boolean; dueOn?: string | null; receivedAt?: string | null }) | null;
}

/**
 * Every caution that applies to a row, named in one line. The checklist and
 * photo cautions arrive in the list payload's machine facts; located
 * observations project no machine facts, so their rows carry only the
 * reporter-mismatch and location cautions.
 */
function queueCautions(row: QueueRowView, conditionLabel: string): string[] {
  const cautions: string[] = [];
  const machineFacts = row.machineFacts;
  if (row.mismatchReported === true) cautions.push("Reporter concern needs review");
  if (machineFacts?.checklistConsistency === "inconsistent") {
    cautions.push(`Observations do not match ${conditionLabel}`);
  }
  if ((machineFacts?.qualityWarnings.length ?? 0) > 0) {
    cautions.push("Photo may be difficult to review");
  }
  if (row.locationUnavailable) cautions.push("Location not confirmed");
  return cautions;
}

/** Waiting on the reporter (warning) or answered and not yet reviewed (primary). */
export function DetailRequestTag({ flag }: { flag: DetailRequestFlag }) {
  return <span className={`queue-tag queue-tag--detail-${flag}`}>{detailRequestChipLabel(flag)}</span>;
}

export function QueueCaseCell({ row, conditionLabel = "Possible Condition" }: {
  row: QueueRowView;
  conditionLabel?: string;
}) {
  const cautions = queueCautions(row, conditionLabel);
  const reason = row.priorityReason ?? (row.priority && row.followUp?.overdue ? "overdue" : undefined);
  const waitingSince = reason === "returned" ? row.followUp?.receivedAt : reason === "submitted" ? row.submittedAt : null;
  const target = reason === "upcoming" || reason === "overdue" ? row.followUp?.dueOn : null;
  return (
    <>
      <strong>{row.referenceCode}</strong>{" "}
      {row.priority ? <span className="queue-tag queue-tag--note">Priority</span> : null}
      {reason ? (
        <span className="table-secondary">
          {priorityLabel(false, reason)}
          {waitingSince ? ` · ${formatDate(waitingSince)}` : target ? ` · ${formatCalendarDate(target)}` : null}
        </span>
      ) : null}
      <span className="table-secondary">
        {row.farmReference?.trim() ? row.farmReference : "No farm reference"}
      </span>
      {row.detailRequestFlag ? <DetailRequestTag flag={row.detailRequestFlag} /> : null}
      {cautions.length > 0 ? (
        <span className="queue-caution">
          <span className="queue-tag queue-tag--note">Note</span>{" "}
          {cautions.map((caution, index) => (
            <span className="mismatch-table-marker" key={caution}>
              {index > 0 ? "; " : ""}
              {caution}
            </span>
          ))}
        </span>
      ) : null}
    </>
  );
}

export function QueueLocationCell({ row }: { row: QueueRowView }) {
  const region = [row.municipality, row.province].filter(Boolean).join(", ");

  return (
    <>
      <strong className="table-primary">{row.barangay}</strong>
      <span className="table-secondary">
        {row.locationUnavailable
          ? "Location unavailable"
          : region || "Location not provided"}
      </span>
    </>
  );
}

export function QueueConditionCell({ row }: { row: QueueRowView }) {
  return (
    <>
      <DiseaseBadge disease={row.predictedDisease} includePossibleConditionPrefix={false} showAiTag />
      {row.authorityClassifiedCondition ? (
        <span className="table-secondary">
          Staff: {authorityClassifiedConditionLabels[row.authorityClassifiedCondition]}
        </span>
      ) : null}
    </>
  );
}

export function QueueAffectedAreaCell({ row }: { row: QueueRowView }) {
  return (
    <span className="table-primary">
      {formatMeasuredArea(row.affectedAreaHectares, row.affectedAreaMeasurement, {
        unmeasuredLabel: "—",
      })}
    </span>
  );
}

const workflowStatusIcons: Record<WorkflowStatus, LucideIcon> = {
  needs_review: Inbox,
  under_review: Eye,
  field_validation: Footprints,
  follow_up: CalendarClock,
  resolved: CircleCheckBig,
};

/** One coloured chip in plain words plus the four-step track, shown once. */
export function QueueStatusCell({ row, showIcon = false, hideTrack = false }: { row: WorkflowStatusInput; showIcon?: boolean; hideTrack?: boolean }) {
  const status = deriveWorkflowStatus(row);
  const chipLabel = deriveWorkflowStatusChipLabel(row, status);
  const reached = deriveWorkflowTrackReached(row, status);
  const StatusIcon = workflowStatusIcons[status];
  const returned = isFollowUpReceived(row) && (status === "needs_review" || status === "under_review");
  const outcome = row.followUp?.outcome ? followUpOutcomeLabels[row.followUp.outcome] : null;
  // A later round out with an inspector reads as awaiting its follow-up, with the round number.
  const awaitingRound = status === "field_validation" && row.followUp?.purpose === "advisory_follow_up"
    ? row.followUp.roundNumber ?? null : null;

  return (
    <span className="workflow-status">
      <span
        className={`badge status-badge workflow-status-badge workflow-status-badge--${status}`}
      >
        {showIcon ? <StatusIcon aria-hidden="true" size={14} className="workflow-status-badge__icon" /> : null}
        <span className="status-badge__label">{chipLabel}</span>
      </span>
      {returned ? (
        <span className="queue-tag queue-tag--follow-up-received">
          Follow-up received{row.followUp?.roundNumber ? ` · Round ${row.followUp.roundNumber}` : ""}{outcome ? ` · ${outcome}` : ""}
        </span>
      ) : null}
      {awaitingRound ? <span className="queue-tag queue-tag--follow-up-awaiting">Awaiting follow-up · Round {awaitingRound}</span> : null}
      {hideTrack ? null : <ol className="workflow-track" aria-label="Case progress">
        {workflowTrackSteps.map((step, index) => (
          <li
            key={step}
            aria-current={index === reached ? "step" : undefined}
            className={`workflow-track__step${index <= reached ? " is-reached" : ""}${index === reached ? " is-current" : ""}`}
          >
            {index > 0 ? <span className="workflow-track__separator" aria-hidden="true">→</span> : null}
            {step}
            <span className="sr-only">
              {index < reached ? " completed" : index === reached ? " current" : " not reached"}
            </span>
          </li>
        ))}
      </ol>}
    </span>
  );
}

export function QueueReviewLink({
  row,
  state,
  label = "Open",
}: {
  row: QueueRowView;
  state?: unknown;
  /** Visible button text; the accessible name always names the case. */
  label?: string;
}) {
  return (
    <Link
      className="table-action"
      to={routes.reportDetail(row.uuid)}
      state={state}
      aria-label={`Open ${row.referenceCode}`}
    >
      {label}
    </Link>
  );
}
