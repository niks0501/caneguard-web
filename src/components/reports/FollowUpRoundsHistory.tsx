import { useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import { formatCalendarDate, formatDateTime } from "../../lib/formatters";
import { manilaDateAt } from "../../domain/reportingTime";
import { followUpDateError } from "../../domain/followUp";
import { followUpOutcomeLabels } from "../../domain/report.metadata";
import type { DiseaseReport, FieldValidationAssignment } from "../../domain/report.types";
import { useFieldReporters } from "../../hooks/useFieldReporters";
import { useUpdateValidationRound, useWithdrawValidationRound } from "../../hooks/useReports";
import { Button } from "../ui/Button";
import { ClampedText } from "../ui/ClampedText";
import { SelectFilter } from "../ui/FormControls";
import { ballInCourt, roundErrorMessage, roundStatus, roundStatusLabels, roundsOf } from "./followUpRounds";

function RoundPhoto({ url, alt }: { url: string | null | undefined; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (!url) return <p className="before-after__none">Fresh photo not provided</p>;
  return <>
    <div className="before-after__photo follow-up-round__photo">
      {failed ? <div className="evidence-thumbnail evidence-thumbnail--empty" role="img" aria-label="Visit photo not shown"><ImageIcon aria-hidden="true" /></div>
        : <img src={url} alt={alt} loading="lazy" onError={() => setFailed(true)} />}
    </div>
    {failed ? <a className="table-action" href={url} target="_blank" rel="noreferrer">Open authorized photo</a> : null}
  </>;
}

function ActiveRoundControls({ report, round, locked }: { report: DiseaseReport; round: FieldValidationAssignment; locked: boolean }) {
  const inspectors = useFieldReporters();
  const update = useUpdateValidationRound(report.uuid);
  const withdraw = useWithdrawValidationRound(report.uuid);
  const [assignee, setAssignee] = useState(round.assignee.uuid);
  const [date, setDate] = useState(round.targetVisitDate ?? "");
  // The round can change underneath these fields (another reviewer, a refetch
  // after a 409). When the server's values move, show them instead of keeping
  // stale edits that would be saved against the new version.
  const serverKey = `${round.assignee.uuid}|${round.targetVisitDate ?? ""}`;
  const [syncedKey, setSyncedKey] = useState(serverKey);
  if (syncedKey !== serverKey) {
    setSyncedKey(serverKey);
    setAssignee(round.assignee.uuid);
    setDate(round.targetVisitDate ?? "");
  }
  const [confirmingWithdraw, setConfirmingWithdraw] = useState(false);
  const [notice, setNotice] = useState("");
  const expectedVersion = report.reviewVersion;
  const busy = update.isPending || withdraw.isPending;
  const dateError = followUpDateError(date) && date !== round.targetVisitDate ? followUpDateError(date) : null;
  const dirty = assignee !== round.assignee.uuid || date !== (round.targetVisitDate ?? "");
  const error = update.error ?? withdraw.error;
  const names = inspectors.data ?? [];

  const save = () => {
    if (expectedVersion === undefined || !dirty || dateError || busy) return;
    setNotice("");
    update.mutate({
      roundUuid: round.uuid,
      expectedVersion,
      ...(assignee !== round.assignee.uuid ? { assigneeUuid: assignee } : {}),
      ...(date !== (round.targetVisitDate ?? "") ? { targetVisitDate: date || null } : {}),
    }, { onSuccess: () => setNotice("Visit updated. The inspector has been told.") });
  };

  return <div className="follow-up-round__controls" role="group" aria-label={`Change Round ${round.roundNumber ?? 1}`}>
    {locked ? <p role="status">Another reviewer is reviewing this case, so the visit cannot be changed right now.</p> : null}
    <fieldset disabled={locked || busy} className="follow-up-round__fields">
      <legend className="sr-only">Reassign or reschedule this visit</legend>
      <SelectFilter label="Inspector" value={assignee} onChange={(event) => setAssignee(event.target.value)}>
        {!names.some((item) => item.uuid === round.assignee.uuid) ? <option value={round.assignee.uuid}>{round.assignee.name}</option> : null}
        {names.map((item) => <option key={item.uuid} value={item.uuid}>{item.name}</option>)}
      </SelectFilter>
      <label className="select-filter"><span>Check-back date</span>
        <input type="date" value={date} min={manilaDateAt()} aria-invalid={Boolean(dateError)}
          aria-describedby={dateError ? `round-date-error-${round.uuid}` : undefined}
          onChange={(event) => setDate(event.target.value)} /></label>
      {dateError ? <p id={`round-date-error-${round.uuid}`} className="form-error" role="alert">{dateError}</p> : null}
      <div className="follow-up-round__buttons">
        <Button type="button" variant="secondary" disabled={!dirty || Boolean(dateError) || expectedVersion === undefined} onClick={save}>
          {update.isPending ? "Saving..." : "Save changes"}
        </Button>
        {confirmingWithdraw ? <>
          <span role="status">Withdraw Round {round.roundNumber ?? 1}? {round.assignee.name} is told and the visit leaves their phone.</span>
          <Button type="button" variant="danger" disabled={expectedVersion === undefined}
            onClick={() => { if (expectedVersion !== undefined) withdraw.mutate({ roundUuid: round.uuid, expectedVersion }); }}>
            {withdraw.isPending ? "Withdrawing..." : "Yes, withdraw"}
          </Button>
          <Button type="button" variant="quiet" onClick={() => setConfirmingWithdraw(false)}>Keep visit</Button>
        </> : <Button type="button" variant="quiet" onClick={() => setConfirmingWithdraw(true)}>Withdraw visit</Button>}
      </div>
    </fieldset>
    {notice && !error ? <p role="status">{notice}</p> : null}
    {error ? <p role="alert" className="form-error">{roundErrorMessage(error)}</p> : null}
  </div>;
}

function RoundBody({ report, round, locked }: { report: DiseaseReport; round: FieldValidationAssignment; locked: boolean }) {
  const status = roundStatus(round);
  const completion = round.completion;
  const outcome = completion?.followUpOutcome ? followUpOutcomeLabels[completion.followUpOutcome] : null;
  return <div className="follow-up-round__body">
    {round.advisory && (round.advisory.title || round.advisory.content || round.advisory.reviewerNotes) ? <section className="follow-up-round__step" aria-label="Advice sent">
      <h4>Advice sent{round.advisory.sentAt ? ` · ${formatDateTime(round.advisory.sentAt)}` : ""}</h4>
      {round.advisory.title ? <p><strong>{round.advisory.title}</strong></p> : null}
      {round.advisory.content ? <ClampedText text={round.advisory.content} /> : null}
      {round.advisory.reviewerNotes ? <p className="follow-up-round__note">Reviewer note: {round.advisory.reviewerNotes}</p> : null}
    </section> : null}
    <section className="follow-up-round__step" aria-label="Visit assignment">
      <h4>Visit assigned</h4>
      <p>
        {round.assignee.name} · assigned by {round.assignedBy.name} on {formatDateTime(round.activatedAt)}
        {round.targetVisitDate ? ` · due ${formatCalendarDate(round.targetVisitDate)}` : " · no due date"}
      </p>
      <p><span className="summary-tag">{roundStatusLabels[status]}</span></p>
    </section>
    {completion ? <section className="follow-up-round__step" aria-label="Visit result">
      <h4>Visit returned{completion.visitedAt ? ` · ${formatDateTime(completion.visitedAt)}` : ""}</h4>
      <p>Outcome: <span className="summary-tag">{outcome ?? "Not provided"}</span></p>
      <p><strong>Finding</strong> <ClampedText text={completion.fieldFinding} /></p>
      <p><strong>Observation</strong> <ClampedText text={completion.fieldObservation} /></p>
      <RoundPhoto url={completion.freshPhoto?.available ? completion.freshPhoto.roundUrl ?? completion.freshPhoto.url : null}
        alt={`Round ${round.roundNumber ?? 1} visit photo for ${report.referenceCode}`} />
    </section> : null}
    {status === "active" ? <ActiveRoundControls report={report} round={round} locked={locked} /> : null}
  </div>;
}

/**
 * The advisory-and-visit conversation, newest round first: advice sent, visit assigned,
 * outcome returned. The latest round stays open; older rounds collapse.
 */
export function FollowUpRoundsHistory({ report, locked = false }: { report: DiseaseReport; locked?: boolean }) {
  const rounds = roundsOf(report);
  if (!rounds.length || !report.fieldValidationRounds) return null;
  const newestFirst = [...rounds].reverse();
  const court = ballInCourt(report);
  const cycle = report.followUpCycle;
  const received = court.kind === "reviewer";
  const outcomeLabel = cycle?.followUpOutcome ? followUpOutcomeLabels[cycle.followUpOutcome] : null;
  const latest = rounds[rounds.length - 1];

  return <section className="review-card follow-up-rounds" aria-labelledby="follow-up-rounds-heading">
    <div className="section-heading">
      <div>
        <span className="summary-tag">Advice and visits</span>
        <h2 id="follow-up-rounds-heading">Follow-up rounds</h2>
      </div>
    </div>
    <p className="follow-up-rounds__court" role="status" data-testid="ball-in-court">
      <strong>Round {latest.roundNumber ?? rounds.length}</strong>
      {" · "}
      {court.kind === "inspector" ? <>Waiting on {court.round.assignee.name}{court.round.targetVisitDate ? `, due ${formatCalendarDate(court.round.targetVisitDate)}` : ""}</>
        : court.kind === "reviewer" ? <>Returned{outcomeLabel ? `: ${outcomeLabel}` : ""} — your decision</>
        : court.kind === "closed" ? "Case closed"
        : "No visit is out"}
      {received ? <span className="follow-up-chip" data-testid="follow-up-received-chip">Follow-up received</span> : null}
      {received && outcomeLabel ? <span className="summary-tag follow-up-outcome-tag">{outcomeLabel}</span> : null}
    </p>
    {received ? <p className="follow-up-rounds__prompt">Close the case if the advice worked, or send another round with new advice below.</p> : null}
    <ol className="follow-up-rounds__list">
      {newestFirst.map((round, index) => {
        const status = roundStatus(round);
        const number = round.roundNumber ?? rounds.length - index;
        const summary = `Round ${number} · ${roundStatusLabels[status]}${round.completion?.followUpOutcome ? ` · ${followUpOutcomeLabels[round.completion.followUpOutcome]}` : ""} · ${round.assignee.name}`;
        return <li key={round.uuid} className="follow-up-round" data-status={status}>
          {index === 0
            ? <><h3 className="follow-up-round__title">{summary}</h3><RoundBody report={report} round={round} locked={locked} /></>
            : <details><summary className="follow-up-round__summary">{summary}</summary><RoundBody report={report} round={round} locked={locked} /></details>}
        </li>;
      })}
    </ol>
  </section>;
}
