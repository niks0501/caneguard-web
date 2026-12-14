import { useId, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../../api/ApiError";
import type { DiseaseReport, PossibleRecentMatch } from "../../domain/report.types";
import { useLinkDuplicateReport, useSetPossibleMatchDismissed } from "../../hooks/useReports";
import { Link } from "react-router";
import { routes } from "../../app/routes";
import { formatDateTime } from "../../lib/formatters";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { confirmDiscardUnsavedChanges } from "../ui/confirmDiscard";
import { TextArea } from "../ui/FormControls";
import { useUnsavedWorkGuard } from "../ui/unsavedWorkContext";
import { DiseaseBadge } from "./ReportBadges";
import { EvidenceThumbnail } from "./EvidenceThumbnail";
import { ReportPicker } from "./ReportPicker";
import {
  compareCaseFromMatch,
  compareCaseFromReport,
  possibleConditionName,
  sameText,
  type CompareCase,
} from "./duplicateCompareView";
import { duplicateLinkErrorMessage } from "./duplicateLinkMessages";

export interface DuplicateLinkedResult {
  /** The original case's reference code, when it is known. */
  referenceCode: string | null;
  closed: boolean;
  duplicateReference: string;
}

interface DuplicateCompareModalProps {
  open: boolean;
  onClose: () => void;
  report: DiseaseReport;
  matches: PossibleRecentMatch[];
  dismissedMatches: Array<{ uuid: string; referenceCode: string }>;
  matchesPending?: boolean;
  matchesError?: boolean;
  /** Nearby match to compare first; the reviewer can pick another. */
  initialMatchUuid?: string | null;
  /** One short line saying why linking is unavailable; disables the link action. */
  blockedMessage?: string | null;
  onLinked: (result: DuplicateLinkedResult) => void;
  onRefresh?: () => void;
}

type Choice =
  | { kind: "match"; uuid: string }
  | { kind: "search"; selected: CompareCase }
  | { kind: "pasted"; uuid: string };

function timeGap(candidate: string, current: string): string {
  const difference = Date.parse(candidate) - Date.parse(current);
  const minutes = Math.round(Math.abs(difference) / 60000);
  if (minutes === 0) return "Same time";
  const amount = minutes >= 60 ? `${Math.round(minutes / 60)} hr` : `${minutes} min`;
  return `${amount} ${difference < 0 ? "earlier" : "later"}`;
}

function Row({ label, children, same = false }: { label: string; children: ReactNode; same?: boolean }) {
  return (
    <div className="duplicate-compare__row">
      <dt>{label}</dt>
      <dd>
        {children}
        {same ? <span className="duplicate-compare__same">Same</span> : null}
      </dd>
    </div>
  );
}

function CasePane({
  heading,
  subject,
  against,
}: {
  heading: string;
  subject: CompareCase;
  /** The other case; matching facts are marked "Same" on the original case's pane. */
  against?: CompareCase;
}) {
  const headingId = useId();

  return (
    <section className="duplicate-compare__pane" aria-labelledby={headingId}>
      <h3 id={headingId}>
        {heading} <span className="duplicate-compare__code">{subject.referenceCode}</span>
        {subject.distanceMeters !== undefined ? (
          <span className="duplicate-compare__distance">{Math.round(subject.distanceMeters)} m away</span>
        ) : null}
      </h3>
      <div className="duplicate-compare__photo">
        <EvidenceThumbnail
          status={subject.imageStatus}
          src={subject.imageUrl}
          label={`Photo for ${subject.referenceCode}`}
        />
      </div>
      <dl className="duplicate-compare__facts">
        <Row label="Planter" same={sameText(subject.farmer, against?.farmer ?? null)}>
          {subject.farmer ?? "Not provided"}
        </Row>
        <Row label="Barangay" same={sameText(subject.barangay, against?.barangay ?? null)}>{subject.barangay}</Row>
        <Row label={subject.condition ? "AI condition" : "Condition"} same={against !== undefined && subject.condition === against.condition}>
          <DiseaseBadge disease={subject.condition} includePossibleConditionPrefix={false} />
        </Row>
        <Row label="Submitted">{formatDateTime(subject.submittedAt)}</Row>
        <Row label="Reporter">{subject.reporter ?? "Not provided"}</Row>
        <Row label="Status">{subject.status}</Row>
        {subject.fieldNotes ? <Row label="Field notes">{subject.fieldNotes}</Row> : null}
        <Row label="Record"><Link to={routes.reportDetail(subject.uuid)}>Open case</Link></Row>
      </dl>
    </section>
  );
}

function CompareDialog({
  onClose,
  report,
  matches,
  dismissedMatches,
  matchesPending,
  matchesError,
  initialMatchUuid,
  blockedMessage = null,
  onLinked,
  onRefresh,
}: Omit<DuplicateCompareModalProps, "open">) {
  const dismissal = useSetPossibleMatchDismissed(report.uuid);
  // Keep the candidate controls and comparison at the start of the dialog.
  const comparisonRef = useRef<HTMLDivElement>(null);
  const nearbyLegendId = useId();
  const reasonId = useId();
  const pastedId = useId();
  const [choice, setChoice] = useState<Choice | null>(
    initialMatchUuid ? { kind: "match", uuid: initialMatchUuid } : null,
  );
  const [pasted, setPasted] = useState("");
  const [reason, setReason] = useState("");
  const [swapped, setSwapped] = useState<boolean | null>(null);

  const dirty = Boolean(reason.trim() || pasted.trim());
  useUnsavedWorkGuard(dirty);

  const thisCase = compareCaseFromReport(report);
  const selectedMatch = choice?.kind === "match" ? matches.find((match) => match.uuid === choice.uuid) : undefined;
  const candidate: CompareCase | null = choice?.kind === "search"
    ? choice.selected
    : selectedMatch
      ? compareCaseFromMatch(selectedMatch)
      : null;
  const targetUuid = choice?.kind === "pasted" ? choice.uuid : candidate?.uuid ?? null;
  const candidateIsDuplicate = candidate !== null && (swapped ?? (Date.parse(candidate.submittedAt) > Date.parse(thisCase.submittedAt)));
  const duplicate = candidateIsDuplicate ? candidate : thisCase;
  const original = candidateIsDuplicate ? thisCase : candidate;
  const link = useLinkDuplicateReport(duplicate?.uuid ?? report.uuid);
  const errorMessage = duplicateLinkErrorMessage(link.error);
  const stale = link.error instanceof ApiError && link.error.status === 409;
  const duplicateBlocked = candidateIsDuplicate ? Boolean(candidate?.blockedReason || candidate?.lockedByAnother) : Boolean(blockedMessage);
  const canLink = Boolean(targetUuid) && !duplicateBlocked && duplicate?.version !== undefined;

  const edit = () => link.reset();
  const choose = (next: Choice | null) => {
    setChoice(next);
    setSwapped(null);
    edit();
  };

  const submit = async () => {
    if (!canLink || !targetUuid || duplicate?.version === undefined) return;
    try {
      await link.mutateAsync({
        canonicalReportUuid: candidateIsDuplicate ? report.uuid : targetUuid,
        reason: reason.trim() || undefined,
        expectedVersion: duplicate.version,
        closeDuplicate: true,
      });
      onLinked({ referenceCode: original?.referenceCode ?? null, closed: true, duplicateReference: duplicate.referenceCode });
    } catch {
      return;
    }
  };

  return (
    <Modal
      id="duplicate-compare-modal"
      className="duplicate-compare-modal"
      title="Compare possible duplicate"
      description="Both records stay preserved. Choose which case remains the original."
      open
      onClose={onClose}
      initialFocusRef={comparisonRef}
      disabled={link.isPending}
      isDirty={dirty}
      footer={
        <>
          {targetUuid ? <Button type="button" variant="secondary" disabled={dismissal.isPending || link.isPending} onClick={async () => {
            try {
              await dismissal.mutateAsync({ candidateId: targetUuid, dismissed: true });
              const next = matches.find((match) => match.uuid !== targetUuid);
              if (next) choose({ kind: "match", uuid: next.uuid }); else onClose();
            } catch { /* The mutation error remains visible in the dialog. */ }
          }}>Not a duplicate</Button> : null}
          <Button type="button" variant="secondary" disabled={link.isPending} onClick={() => { if (confirmDiscardUnsavedChanges(dirty)) onClose(); }}>
            Cancel
          </Button>
          <Button type="button" disabled={!canLink || link.isPending} onClick={submit}>
            {link.isPending
              ? "Linking case..."
              : candidate
                ? `Mark ${duplicate?.referenceCode} as duplicate of ${original?.referenceCode}`
                : "Link as duplicate"}
          </Button>
        </>
      }
    >
      {blockedMessage && !candidateIsDuplicate ? (
        <p className="duplicate-compare__blocked" role="status">{blockedMessage}</p>
      ) : null}

      <div ref={comparisonRef} tabIndex={-1} className="duplicate-compare__choose">
        {matchesPending ? <p className="duplicate-compare__status" role="status">Checking nearby cases...</p> : null}
        {matchesError ? (
          <p className="duplicate-compare__status" role="alert">
            Nearby matches could not be loaded. You can still search for the original case.
          </p>
        ) : null}
        {matches.length > 0 ? (
          <fieldset className="duplicate-compare__nearby" aria-labelledby={nearbyLegendId} disabled={link.isPending}>
            <legend id={nearbyLegendId}>Nearby matches</legend>
            {matches.map((match) => (
              <label key={match.uuid} className="duplicate-compare__nearby-option">
                <input
                  type="radio"
                  name="duplicate-original-case"
                  checked={choice?.kind === "match" && choice.uuid === match.uuid}
                  onChange={() => {
                    setPasted("");
                    choose({ kind: "match", uuid: match.uuid });
                  }}
                />
                <span>
                  <strong>{match.referenceCode}</strong>
                  <small>
                    {Math.round(match.distanceMeters)} m away · {timeGap(match.submittedAt, report.submittedAt)} · {match.condition ? "AI · " : ""}{possibleConditionName(match.condition)} · {match.barangay}
                  </small>
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}
        <details><summary>Search other case</summary><ReportPicker
          excludeUuid={report.uuid}
          value={null}
          onSelect={() => undefined}
          onSelectReport={(selected) => {
            setPasted("");
            choose({ kind: "search", selected: compareCaseFromReport(selected) });
          }}
          disabled={link.isPending}
        /></details>
        {choice?.kind === "search" ? (
          <p className="duplicate-compare__status" role="status">Comparing with {choice.selected.referenceCode} from search.</p>
        ) : null}
        <details className="uuid-fallback">
          <summary>Advanced: enter an internal case ID</summary>
          <label className="select-filter" htmlFor={pastedId}>
            <span>Internal case ID (UUID)</span>
            <input
              id={pastedId}
              value={pasted}
              disabled={link.isPending}
              onChange={(event) => {
                const value = event.target.value;
                setPasted(value);
                choose(value.trim() ? { kind: "pasted", uuid: value.trim() } : null);
              }}
              placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
            />
          </label>
        </details>
      </div>


      {candidate ? <Button type="button" variant="secondary"
        disabled={candidateIsDuplicate ? Boolean(blockedMessage) : Boolean(candidate.blockedReason || candidate.lockedByAnother || candidate.version === undefined)}
        onClick={() => { setSwapped(!candidateIsDuplicate); edit(); }}>Swap original / duplicate</Button> : null}
      {candidate && (candidateIsDuplicate ? Boolean(blockedMessage) : Boolean(candidate.blockedReason || candidate.lockedByAnother || candidate.version === undefined))
        ? <p role="status">The other direction is unavailable because that case is closed, has completed field evidence, is locked, or needs a refresh.</p> : null}
      {duplicateBlocked ? <p role="status">The selected duplicate is closed, has completed field evidence, or is locked by another reviewer.</p> : null}
      <div className="duplicate-compare" role="group" aria-label="Side-by-side comparison">
        {original ? <CasePane heading="Keep as original" subject={original} against={duplicate ?? undefined} /> : null}
        {duplicate && candidate ? (
          <CasePane heading="Mark as duplicate" subject={duplicate} against={original ?? undefined} />
        ) : (
          <section className="duplicate-compare__pane duplicate-compare__pane--empty" aria-label="Original case">
            <p>
              {choice?.kind === "pasted"
                ? "A case reference was entered. Its details are not previewed."
                : "Choose an original case to compare."}
            </p>
          </section>
        )}
      </div>

      {dismissedMatches.length > 0 ? <details><summary>Dismissed matches ({dismissedMatches.length})</summary>
        {dismissedMatches.map((match) => <div key={match.uuid}>{match.referenceCode} <Button type="button" variant="secondary" disabled={dismissal.isPending} onClick={() => void dismissal.mutateAsync({ candidateId: match.uuid, dismissed: false }).catch(() => undefined)}>Restore</Button></div>)}
      </details> : null}
      <TextArea
        id={reasonId}
        label="Reason (optional)"
        rows={2}
        maxLength={1000}
        value={reason}
        disabled={link.isPending}
        placeholder="Why is this case treated as a duplicate?"
        onChange={(event) => {
          setReason(event.target.value);
          edit();
        }}
      />
      {dismissal.error ? <p className="form-error" role="alert">Could not update the dismissal. Try again.</p> : null}

      {errorMessage ? (
        <div className="duplicate-compare__error" role="alert">
          <p className="form-error">{errorMessage}</p>
          {stale && onRefresh ? (
            <Button type="button" variant="secondary" onClick={() => { link.reset(); onRefresh(); }}>
              Refresh case
            </Button>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}

/** Side-by-side comparison and one-click link. Mounts only while open, so each visit starts fresh. */
export function DuplicateCompareModal({ open, ...props }: DuplicateCompareModalProps) {
  return open ? <CompareDialog {...props} /> : null;
}
