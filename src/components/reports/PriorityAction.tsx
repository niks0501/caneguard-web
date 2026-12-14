import { useState } from "react";
import { ApiError } from "../../api/ApiError";
import type { DiseaseReport } from "../../domain/report.types";
import { useUpdatePriority } from "../../hooks/useReports";
import { formatDateTime } from "../../lib/formatters";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";

interface Props {
  report: DiseaseReport;
  locked: boolean;
  refresh: () => Promise<{ data?: DiseaseReport | null; isError: boolean }>;
  onSaved: (from: number, to: number) => void;
}

export function PriorityAction(props: Props) {
  const { report, locked } = props;
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  if (!open && !canPrioritize(report)) return null;
  return (
    <>
      <Button type="button" variant="secondary" disabled={locked || report.reviewVersion === undefined}
        onClick={() => { setNotice(""); setOpen(true); }}>
        {report.priority ? "Clear priority" : "Mark priority"}
      </Button>
      <span className="sr-only" role="status">{notice}</span>
      {open ? <PriorityDialog {...props} close={(message = "") => { setOpen(false); setNotice(message); }} /> : null}
    </>
  );
}

function canPrioritize(report: DiseaseReport) {
  return report.lifecycle?.caseState === "open" && !report.canonicalLinkage?.isDuplicate;
}

function PriorityDialog({ report, locked, refresh, onSaved, close }: Props & { close: (message?: string) => void }) {
  const change = useUpdatePriority(report.uuid);
  // Pin both the intent and the version. A refetch must not turn a mark into a clear.
  const [draft] = useState({ priority: !report.priority, expectedVersion: report.reviewVersion });
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const busy = change.isPending || refreshing;
  const mark = report.priorityMark;
  const changed = report.reviewVersion !== draft.expectedVersion;
  const blocked = changed || locked || !canPrioritize(report);

  async function save() {
    const { expectedVersion, priority } = draft;
    if (expectedVersion === undefined || busy || blocked || !reason.trim()) return;
    setError("");
    try {
      const saved = await change.mutateAsync({ priority, expectedVersion, reason: reason.trim() });
      if (saved.reviewVersion !== undefined) onSaved(expectedVersion, saved.reviewVersion);
      close(saved.priority ? "Priority marked." : "Priority cleared.");
    } catch (cause) {
      if (cause instanceof ApiError && (cause.status === 409 || cause.status === 423)) {
        setRefreshing(true);
        const latest = await refresh();
        setRefreshing(false);
        if (latest.isError || !latest.data) {
          setError("Could not refresh this case. Your reason is still here. Try again.");
          return;
        }
        setError(cause.status === 423
          ? "Another reviewer holds this case. Nothing was saved."
          : "The case changed. Check the latest details before trying again. Your review draft is unchanged.");
      } else {
        setError("Could not confirm the priority change. Check the case and try again.");
      }
    }
  }

  return (
    <Modal title={draft.priority ? "Mark priority" : "Clear priority"} open onClose={() => close()} disabled={busy}>
      {mark ? <p>{mark.actor} · {formatDateTime(mark.markedAt)}: {mark.reason}</p> : null}
      <form className="priority-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <label htmlFor="priority-reason">Reason for this change</label>
        <textarea id="priority-reason" required maxLength={300} rows={3} value={reason}
          onChange={(event) => setReason(event.target.value)} disabled={busy} />
        {error || (blocked && !busy) ? <p role="alert">{error || "The case changed. Check the latest details before trying again."}</p> : null}
        {blocked && !busy ? (
          <Button type="button" variant="secondary" onClick={() => close()}>Return to case</Button>
        ) : (
          <Button type="submit" disabled={!reason.trim() || busy}>{busy ? "Saving…" : "Confirm change"}</Button>
        )}
      </form>
    </Modal>
  );
}
