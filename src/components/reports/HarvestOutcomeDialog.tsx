import { useRef, useState } from "react";
import { toApiError } from "../../api/ApiError";
import { HarvestConflictError } from "../../api/HarvestConflictError";
import {
  HARVEST_SOURCES,
  type CaneField,
  type HarvestOutcome,
  type HarvestSource,
  type HarvestUnit,
} from "../../domain/caneValue.types";
import { useRecordHarvestOutcome } from "../../hooks/useHarvestOutcome";
import { cropYearOf, formatTonnes } from "../../lib/caneFormat";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { confirmDiscardUnsavedChanges } from "../ui/confirmDiscard";

const sourceOptions: Record<HarvestSource, string> = {
  weight_ticket: "Weight tickets",
  mill_record: "Mill record",
  farmer_reported: "Planter's report (not weighed)",
};

const manilaToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

/** One key per dialog submission, so a retry after a lost response is recognised by the server. */
const newRequestId = () => globalThis.crypto?.randomUUID?.() ?? `h-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

const conflictMessage = (error: HarvestConflictError) => error.kind === "exists"
  ? `A harvest was already recorded for this field in ${error.current.cropYearLabel}: ${formatTonnes(error.current.tonnes)} on ${error.current.harvestDate}. The case now shows it. Close this and choose Correct harvest to change it.`
  : `This harvest was changed by someone else (now ${formatTonnes(error.current.tonnes)} on ${error.current.harvestDate}). The case now shows it. Close this, review it and choose Correct harvest again.`;

type Errors = Partial<Record<"field" | "amount" | "harvest_date" | "source" | "note" | "form", string>>;

/**
 * One dialog to record a field's harvest, or to correct the one already recorded for that crop year.
 * A harvest is a record about the field: it works on closed cases and changes nothing on the case.
 */
export function HarvestOutcomeDialog({
  reportId,
  fields,
  existing,
  truckloadTonnes,
  fieldNumber,
  harvestedFieldIds = [],
  defaultFieldSurveyId,
  onClose,
}: {
  reportId: string;
  fields: CaneField[];
  /** Set to correct this harvest; its field and crop year stay fixed. */
  existing?: HarvestOutcome;
  /** The truckload value in force now, only for the live tonnes preview. */
  truckloadTonnes: number | null;
  /** The field's number as the case shows it, so a list that is a subset never renumbers from 1. */
  fieldNumber?: (field: CaneField) => number;
  /** Fields that already have a harvest on this case; another crop year can still be recorded for them. */
  harvestedFieldIds?: number[];
  /** The field to start on when exactly one still has no harvest. */
  defaultFieldSurveyId?: number;
  onClose: () => void;
}) {
  const correcting = existing !== undefined;
  const save = useRecordHarvestOutcome(reportId);
  const [fieldId, setFieldId] = useState<number | undefined>(existing?.fieldSurveyId ?? (fields.length === 1 ? fields[0].fieldSurveyId : defaultFieldSurveyId));
  const [unit, setUnit] = useState<HarvestUnit>(existing?.enteredUnit ?? "tonnes");
  const [amount, setAmount] = useState(existing ? String(existing.enteredAmount) : "");
  const [date, setDate] = useState(existing?.harvestDate ?? "");
  const [source, setSource] = useState<HarvestSource>(existing?.source ?? "weight_ticket");
  const [note, setNote] = useState(existing?.note ?? "");
  const [errors, setErrors] = useState<Errors>({});
  // Fixed when the dialog opens: a correction is checked against the record the office was looking at.
  const openedVersion = useRef(existing?.version);
  const requestId = useRef(newRequestId());
  const conflict = save.error instanceof HarvestConflictError ? save.error : null;

  const cropYear = cropYearOf(date);
  const typed = Number(amount);
  const previewTonnes = unit === "truckloads" && truckloadTonnes !== null && Number.isFinite(typed) && typed > 0
    ? typed * truckloadTonnes
    : null;
  const dirty = existing
    ? amount !== String(existing.enteredAmount) || unit !== existing.enteredUnit || date !== existing.harvestDate || source !== existing.source || note !== (existing.note ?? "")
    : amount !== "" || date !== "" || note !== "";

  const serverErrors: Errors = (() => {
    if (!save.error) return {};
    if (conflict) return { form: conflictMessage(conflict) };
    const api = toApiError(save.error);
    const first = (key: string) => api.errors?.[key]?.[0];
    return {
      field: first("field_survey_id"),
      amount: first("amount") ?? first("unit"),
      harvest_date: first("harvest_date") ?? first("crop_year"),
      source: first("source"),
      note: first("note"),
      form: api.errors ? undefined : api.status === 403 ? "Only a reviewer or admin can record a harvest." : "The harvest could not be saved. Try again when online.",
    };
  })();
  const shown: Errors = { ...serverErrors, ...errors };

  const submit = () => {
    if (save.isPending || conflict) return;
    const next: Errors = {};
    if (fields.length > 1 && !correcting && fieldId === undefined) next.field = "Choose which field was harvested.";
    if (!Number.isFinite(typed) || typed <= 0) next.amount = `Enter how many ${unit} were harvested, greater than zero.`;
    if (cropYear === null) next.harvest_date = "Enter the harvest date.";
    else if (date > manilaToday()) next.harvest_date = "The harvest date cannot be in the future.";
    else if (existing && cropYear !== existing.cropYear) {
      next.harvest_date = `To correct the ${existing.cropYearLabel} harvest, pick a date from September ${existing.cropYear} to August ${existing.cropYear + 1}.`;
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    save.mutate(
      {
        fieldSurveyId: existing?.fieldSurveyId ?? fieldId,
        unit,
        amount: typed,
        harvestDate: date,
        source,
        note: note.trim() === "" ? undefined : note.trim(),
        correctCropYear: existing?.cropYear,
        ...(correcting ? { expectedVersion: openedVersion.current } : { requestId: requestId.current }),
      },
      { onSuccess: onClose },
    );
  };

  const err = (key: keyof Errors) => (shown[key] ? <small className="harvest-dialog__error" id={`harvest-${key}-error`} role="alert">{shown[key]}</small> : null);
  const describe = (key: keyof Errors) => (shown[key] ? { "aria-invalid": true, "aria-describedby": `harvest-${key}-error` } : {});

  return (
    <Modal
      id="harvest-outcome"
      open
      onClose={onClose}
      title={correcting ? "Correct harvest" : "Record harvest"}
      description={correcting
        ? `Correcting the ${existing.cropYearLabel} harvest. The change is kept in the case history.`
        : "What this field actually yielded. This is a record about the field and does not change the case."}
      isDirty={dirty && conflict === null}
      disabled={save.isPending}
      footer={(
        <>
          <Button type="button" variant="secondary" disabled={save.isPending} onClick={() => { if (confirmDiscardUnsavedChanges(dirty && conflict === null)) onClose(); }}>{conflict ? "Close" : "Cancel"}</Button>
          <Button type="submit" form="harvest-outcome-form" disabled={save.isPending || conflict !== null}>
            {save.isPending ? "Saving..." : correcting ? "Save correction" : "Save harvest"}
          </Button>
        </>
      )}
    >
      <form id="harvest-outcome-form" className="settings-form" noValidate onSubmit={(event) => { event.preventDefault(); submit(); }}>
        {fields.length > 1 && !correcting ? (
          <label className="settings-field">
            <span>Field</span>
            <select value={fieldId ?? ""} onChange={(e) => setFieldId(e.target.value === "" ? undefined : Number(e.target.value))} {...describe("field")}>
              <option value="">Choose a field</option>
              {fields.map((field, index) => (
                <option key={field.lineageRootId} value={field.fieldSurveyId}>
                  Field {fieldNumber ? fieldNumber(field) : index + 1}{field.plotHectares !== null ? ` · ${field.plotHectares.toFixed(4)} ha` : ""}{harvestedFieldIds.includes(field.fieldSurveyId) ? " · harvest recorded (another crop year)" : ""}
                </option>
              ))}
            </select>
            {err("field")}
          </label>
        ) : null}
        <div className="settings-field-row">
          <label className="settings-field">
            <span>Harvested</span>
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} {...describe("amount")} />
            {err("amount")}
          </label>
          <label className="settings-field">
            <span>Unit</span>
            <select value={unit} onChange={(e) => setUnit(e.target.value as HarvestUnit)}>
              <option value="tonnes">tonnes</option>
              <option value="truckloads">truckloads</option>
            </select>
          </label>
        </div>
        {unit === "truckloads" ? (
          <p className="harvest-dialog__hint" role="status" aria-live="polite">
            {previewTonnes !== null
              ? `≈ ${formatTonnes(previewTonnes)} at the current ${truckloadTonnes} t truckload. The truckload value is stored with this record.`
              : "Truckloads are converted to tonnes with the current truckload value, which is stored with this record."}
          </p>
        ) : null}
        <label className="settings-field">
          <span>Harvest date</span>
          <input type="date" value={date} max={manilaToday()} onChange={(e) => setDate(e.target.value)} {...describe("harvest_date")} />
          {err("harvest_date")}
        </label>
        <label className="settings-field">
          <span>Source</span>
          <select value={source} onChange={(e) => setSource(e.target.value as HarvestSource)} {...describe("source")}>
            {HARVEST_SOURCES.map((s) => <option key={s} value={s}>{sourceOptions[s]}</option>)}
          </select>
          {err("source")}
        </label>
        <label className="settings-field">
          <span>Note (optional)</span>
          <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} {...describe("note")} />
          {err("note")}
        </label>
        <p className="harvest-dialog__hint">
          {cropYear !== null ? `Crop year ${cropYear}–${cropYear + 1} · ` : ""}one harvest per field per crop year
        </p>
        {err("form")}
      </form>
    </Modal>
  );
}
