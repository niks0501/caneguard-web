import { useMemo, useState } from "react";
import { toApiError } from "../../api/ApiError";
import { Button } from "../../components/ui/Button";
import { PasswordInput } from "../../components/ui/FormControls";
import { Modal } from "../../components/ui/Modal";
import { confirmDiscardUnsavedChanges } from "../../components/ui/confirmDiscard";
import {
  boundsError,
  previewOneHectare,
  referenceKeys,
  sourceKindLabels,
  sourceKinds,
  type ReferenceItem,
  type SourceKind,
  type YieldReference,
} from "../../domain/yieldReference";
import { formatPesoRange, formatTonnes, formatTruckloads } from "../../lib/caneFormat";

export const CITATION_MIN = 10;

/** Values the dialog opens with instead of the current ones, for example a suggestion from local harvests. */
export interface YieldReferencePrefill {
  value: number;
  sourceKind: SourceKind;
  citation: string;
  sourceYear: number;
  sampleNote: string | null;
}

export interface YieldReferenceInput {
  key: ReferenceItem["key"];
  value: number;
  value_high?: number;
  source_kind: SourceKind;
  citation: string;
  source_url: string | null;
  source_year: number;
  location: string | null;
  sample_note: string | null;
  office_reference: string;
  current_password: string;
}

const numberOrNaN = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));

type Errors = Partial<Record<
  "value" | "value_high" | "citation" | "source_year" | "source_url" | "office_reference" | "current_password" | "form",
  string
>>;

/** One dialog per value: edit, see the effect on a 1 ha field, then confirm with a citation and your password. */
export function YieldReferenceEditDialog({
  item,
  reference,
  prefill,
  busy,
  serverError,
  onClose,
  onSave,
}: {
  item: ReferenceItem;
  reference: YieldReference;
  prefill?: YieldReferencePrefill;
  busy: boolean;
  serverError: unknown;
  onClose: () => void;
  onSave: (input: YieldReferenceInput) => void;
}) {
  const isRange = item.key === "truck_payment_php";
  const [value, setValue] = useState(prefill ? String(prefill.value) : item.value === null ? "" : String(item.value));
  const [valueHigh, setValueHigh] = useState(item.value_high === null ? "" : String(item.value_high));
  const [kind, setKind] = useState<SourceKind>(prefill?.sourceKind ?? item.source_kind ?? "stakeholder_interview");
  const [citation, setCitation] = useState(prefill?.citation ?? item.citation ?? "");
  const [url, setUrl] = useState(item.source_url ?? "");
  const [year, setYear] = useState(prefill ? String(prefill.sourceYear) : item.source_year === null ? String(new Date().getFullYear()) : String(item.source_year));
  const [location, setLocation] = useState(item.location ?? "");
  const [note, setNote] = useState(prefill ? (prefill.sampleNote ?? "") : (item.sample_note ?? ""));
  const [officeReference, setOfficeReference] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Errors>({});

  const dirty = useMemo(
    () =>
      prefill !== undefined ||
      value !== (item.value === null ? "" : String(item.value)) ||
      valueHigh !== (item.value_high === null ? "" : String(item.value_high)) ||
      kind !== (item.source_kind ?? "stakeholder_interview") ||
      citation !== (item.citation ?? "") ||
      url !== (item.source_url ?? "") ||
      location !== (item.location ?? "") ||
      note !== (item.sample_note ?? "") ||
      officeReference !== "" ||
      password !== "",
    [value, valueHigh, kind, citation, url, location, note, officeReference, password, item, prefill],
  );

  const preview = useMemo(() => {
    const current = (key: (typeof referenceKeys)[number]) => reference.items.find((i) => i.key === key);
    const edited = numberOrNaN(value);
    const editedHigh = numberOrNaN(valueHigh);
    const pick = (key: (typeof referenceKeys)[number], useEdit: boolean, high = false) => {
      if (useEdit) return high ? editedHigh : edited;
      const found = current(key);
      return (high ? found?.value_high : found?.value) ?? null;
    };
    return previewOneHectare({
      yieldTonnes: pick("reference_yield_t_per_ha", item.key === "reference_yield_t_per_ha"),
      truckloadTonnes: pick("truckload_t", item.key === "truckload_t"),
      paymentLow: pick("truck_payment_php", item.key === "truck_payment_php"),
      paymentHigh: pick("truck_payment_php", item.key === "truck_payment_php", true),
    });
  }, [value, valueHigh, item.key, reference.items]);

  const serverErrors = (() => {
    if (!serverError) return {} as Errors;
    const api = toApiError(serverError);
    if (api.status === 403) return { current_password: "Your Admin access or password could not be verified." } as Errors;
    const first = (field: string) => api.errors?.[field]?.[0];
    // Any 422 field the form has no input for would otherwise vanish silently.
    const mapped = new Set(["value", "value_high", "citation", "source_year", "source_url", "office_reference", "current_password"]);
    const unmapped = Object.entries(api.errors ?? {})
      .filter(([field]) => !mapped.has(field))
      .flatMap(([, messages]) => messages);
    return {
      current_password: first("current_password"),
      value: first("value"),
      value_high: first("value_high"),
      citation: first("citation"),
      source_year: first("source_year"),
      source_url: first("source_url"),
      office_reference: first("office_reference"),
      form: api.errors
        ? (unmapped.length > 0 ? unmapped.join(" ") : undefined)
        : "The value could not be saved. Try again when online.",
    } as Errors;
  })();
  const shown: Errors = { ...serverErrors, ...errors };

  const submit = () => {
    if (busy) return;
    const next: Errors = {};
    const low = numberOrNaN(value);
    const high = numberOrNaN(valueHigh);
    const lowError = boundsError(item, low);
    if (lowError) next.value = lowError;
    if (isRange) {
      const highError = boundsError(item, high);
      if (highError) next.value_high = highError;
      else if (!lowError && low > high) next.value = "The low payment cannot be above the high payment. Swap them or lower the low value.";
    }
    if (citation.trim().length < CITATION_MIN) {
      next.citation = `Citation needs at least ${CITATION_MIN} characters: name the source, for example author and year or the mill record.`;
    }
    const yearNumber = Number(year);
    if (!Number.isInteger(yearNumber) || yearNumber < 1990 || yearNumber > new Date().getFullYear() + 1) {
      next.source_year = "Enter the source year, for example 2026.";
    }
    if (officeReference.trim() === "") next.office_reference = "Enter the office decision reference.";
    if (password === "") next.current_password = "Enter your current password.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    onSave({
      key: item.key,
      value: low,
      ...(isRange ? { value_high: high } : {}),
      source_kind: kind,
      citation: citation.trim(),
      source_url: url.trim() === "" ? null : url.trim(),
      source_year: yearNumber,
      location: location.trim() === "" ? null : location.trim(),
      sample_note: note.trim() === "" ? null : note.trim(),
      office_reference: officeReference.trim(),
      current_password: password,
    });
    setPassword("");
  };

  const err = (field: keyof Errors) => (shown[field] ? <small className="yield-ref__error" id={`yr-${field}-error`} role="alert">{shown[field]}</small> : null);
  const describe = (field: keyof Errors) => (shown[field] ? { "aria-invalid": true, "aria-describedby": `yr-${field}-error` } : {});

  return (
    <Modal
      id="yield-reference-edit"
      open
      onClose={onClose}
      title={`Edit ${item.label.toLowerCase()}`}
      description="Saving adds a new set version. Earlier sets and sealed weekly reports keep the values they were built with."
      isDirty={dirty}
      disabled={busy}
      className="yield-ref__dialog"
      footer={(
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => { if (confirmDiscardUnsavedChanges(dirty)) onClose(); }}>Cancel</Button>
          <Button type="submit" form="yield-reference-form" disabled={busy}>{busy ? "Saving..." : "Save new set"}</Button>
        </>
      )}
    >
      <form
        id="yield-reference-form"
        className="settings-form"
        noValidate
        onSubmit={(event) => { event.preventDefault(); submit(); }}
      >
        <div className="settings-field-row">
          <label className="settings-field">
            <span>{isRange ? `Low (${item.unit})` : `Value (${item.unit})`}</span>
            <input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} {...describe("value")} />
            {err("value")}
          </label>
          {isRange ? (
            <label className="settings-field">
              <span>{`High (${item.unit})`}</span>
              <input inputMode="decimal" value={valueHigh} onChange={(e) => setValueHigh(e.target.value)} {...describe("value_high")} />
              {err("value_high")}
            </label>
          ) : null}
        </div>

        <div className="yield-ref__preview" role="status" aria-live="polite">
          <strong>Effect on an example 1 ha field</strong>
          {preview ? (
            <span>
              {formatTonnes(preview.tonnes)} · {formatTruckloads(preview.truckloads)} · {formatPesoRange(preview.low, preview.high)} on 1 ha affected
            </span>
          ) : (
            <span>Enter valid numbers to see the effect.</span>
          )}
        </div>

        <label className="settings-field">
          <span>Source type</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as SourceKind)}>
            {sourceKinds.map((k) => <option key={k} value={k}>{sourceKindLabels[k]}</option>)}
          </select>
        </label>
        <label className="settings-field">
          <span>Citation (required, at least {CITATION_MIN} characters)</span>
          <textarea rows={2} maxLength={500} value={citation} onChange={(e) => setCitation(e.target.value)} {...describe("citation")} />
          {err("citation")}
        </label>
        <label className="settings-field">
          <span>Link or DOI (optional)</span>
          <input type="url" inputMode="url" value={url} maxLength={500} onChange={(e) => setUrl(e.target.value)} {...describe("source_url")} />
          {err("source_url")}
        </label>
        <div className="settings-field-row">
          <label className="settings-field">
            <span>Source year</span>
            <input inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value)} {...describe("source_year")} />
            {err("source_year")}
          </label>
          <label className="settings-field">
            <span>Location (optional)</span>
            <input value={location} maxLength={120} onChange={(e) => setLocation(e.target.value)} />
          </label>
        </div>
        <label className="settings-field">
          <span>Sample note (optional, for example &ldquo;1 planter&rdquo;)</span>
          <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </label>

        <label className="settings-field">
          <span>Office decision reference</span>
          <input value={officeReference} maxLength={160} onChange={(e) => setOfficeReference(e.target.value)} {...describe("office_reference")} />
          {err("office_reference")}
        </label>
        <label className="settings-field">
          <span>Current password</span>
          <PasswordInput autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} {...describe("current_password")} />
          {err("current_password")}
        </label>
        {err("form")}
      </form>
    </Modal>
  );
}
