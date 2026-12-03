import { useState } from "react";
import { ApiError } from "../../api/ApiError";
import {
  detailRequestErrorMessage,
  detailRequestFieldLabels,
  missingDetailFields,
} from "../../domain/detailRequests";
import {
  type DetailRequestField,
  type DiseaseReport,
  type ReportDetailRequest,
} from "../../domain/report.types";
import { useCreateDetailRequest, useWithdrawDetailRequest } from "../../hooks/useReports";
import { formatDateTime } from "../../lib/formatters";
import { Button } from "../ui/Button";
import { TextArea } from "../ui/FormControls";
import { Modal } from "../ui/Modal";
import { confirmDiscardUnsavedChanges } from "../ui/confirmDiscard";
import { useUnsavedWorkGuard } from "../ui/unsavedWorkContext";

const MESSAGE_LIMIT = 500;

/** Errors that mean the page is out of date, so it re-reads the case. */
function staleError(error: unknown): boolean {
  return error instanceof ApiError && (
    error.status === 409 ||
    error.code === "FIELD_ALREADY_PROVIDED" ||
    error.code === "CASE_CLOSED"
  );
}

export function AskReporterModal({
  report,
  open,
  onClose,
  onSent,
  onRefresh,
}: {
  report: DiseaseReport;
  open: boolean;
  onClose: () => void;
  onSent: () => void;
  onRefresh: () => void;
}) {
  const create = useCreateDetailRequest(report.uuid);
  const missing = missingDetailFields(report);
  const [picked, setPicked] = useState<ReadonlySet<DetailRequestField> | null>(null);
  const [message, setMessage] = useState("");
  const [version, setVersion] = useState(report.reviewVersion);
  // The version a refused send used: the prop still holds it until the refetch
  // lands, so adopting it back would re-send the same stale version.
  const [refusedVersion, setRefusedVersion] = useState<number | undefined>(undefined);
  const [submitted, setSubmitted] = useState(false);
  const ticked = picked ?? new Set(missing);
  const chosen = missing.filter((field) => ticked.has(field));
  const dirty = picked !== null || message.trim() !== "";
  useUnsavedWorkGuard(open && dirty);

  const reset = () => {
    setPicked(null);
    setMessage("");
    setSubmitted(false);
    create.reset();
  };
  const close = () => {
    onClose();
    reset();
  };

  const send = async () => {
    setSubmitted(true);
    if (chosen.length === 0 || version === undefined) return;
    try {
      await create.mutateAsync({ fields: chosen, message: message.trim() || undefined, expectedVersion: version });
      onSent();
      reset();
    } catch (error) {
      if (staleError(error) || (error instanceof ApiError && error.code === "OPEN_REQUEST_EXISTS")) {
        onRefresh();
        setRefusedVersion(version);
        setVersion(undefined);
      }
    }
  };

  // A refetch can move the version on; adopt it so the next send is not stale.
  if (
    report.reviewVersion !== undefined
    && report.reviewVersion !== version
    && report.reviewVersion !== refusedVersion
  ) setVersion(report.reviewVersion);

  const reporter = report.submittedByName;

  return (
    <Modal
      id="detail-request-modal"
      title={`Ask ${reporter} for missing details`}
      description="Reaches their phone with the next office update."
      open={open}
      onClose={close}
      disabled={create.isPending}
      isDirty={dirty}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={create.isPending} onClick={() => { if (confirmDiscardUnsavedChanges(dirty)) close(); }}>Cancel</Button>
          <Button type="button" disabled={create.isPending || missing.length === 0} onClick={send}>
            {create.isPending ? "Sending..." : "Send request"}
          </Button>
        </>
      }
    >
      <div className="detail-request-form">
        <fieldset className="detail-request-form__fields">
          <legend>Details to ask for</legend>
          {missing.map((field) => (
            <label key={field} className="case-confirmation">
              <input
                type="checkbox"
                checked={ticked.has(field)}
                onChange={(event) => {
                  const next = new Set(ticked);
                  if (event.target.checked) next.add(field);
                  else next.delete(field);
                  setPicked(next);
                  setSubmitted(false);
                }}
              />
              <span>{detailRequestFieldLabels[field]}</span>
            </label>
          ))}
        </fieldset>
        {submitted && chosen.length === 0 ? <p className="form-error" role="alert">Pick at least one detail.</p> : null}
        <TextArea
          id="detail-request-message"
          label="Why you need it (optional)"
          maxLength={MESSAGE_LIMIT}
          rows={3}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
        />
        {create.isError ? <p className="form-error" role="alert">{detailRequestErrorMessage(create.error)}</p> : null}
      </div>
    </Modal>
  );
}

/** Open request: chip, what was asked, and a quiet withdraw. */
export function DetailRequestWaiting({
  reportId,
  request,
  canWithdraw,
  onRefresh,
}: {
  reportId: string;
  request: ReportDetailRequest;
  canWithdraw: boolean;
  onRefresh: () => void;
}) {
  const withdraw = useWithdrawDetailRequest(reportId);
  const asked = request.fields.map((field) => detailRequestFieldLabels[field]).join(", ");

  return (
    <div className="detail-request-waiting" data-testid="detail-request-waiting">
      <span className="detail-request-chip">Waiting for reporter</span>
      <p className="detail-request-waiting__line">
        {asked} · asked {formatDateTime(request.requestedAt)}{request.requestedBy ? ` by ${request.requestedBy.name}` : ""}
      </p>
      {canWithdraw ? (
        <Button
          type="button"
          variant="quiet"
          disabled={withdraw.isPending}
          onClick={() => withdraw.mutate(request.uuid, {
            onError: (error) => {
              if (staleError(error)) onRefresh();
            },
          })}
        >
          {withdraw.isPending ? "Withdrawing..." : "Withdraw request"}
        </Button>
      ) : null}
      {withdraw.isError ? <p className="form-error" role="alert">{detailRequestErrorMessage(withdraw.error)}</p> : null}
    </div>
  );
}
