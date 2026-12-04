import { useId, useState } from "react";
import { knownBarangays } from "../../domain/locationScope";

/** The listed spelling of a typed barangay, ignoring case and stray spaces; null when it is not one of the 42. */
function matchKnownBarangay(text: string): string | null {
  const needle = text.trim().toLowerCase();
  if (!needle) return null;
  return knownBarangays.find((name) => name.toLowerCase() === needle) ?? null;
}

/**
 * Searchable picker for the 42 Nasugbu barangays: type to narrow the list, pick
 * one. Only an exact listed barangay (or empty, meaning all) is ever passed to
 * `onChange`, so a typo can never become a filter that quietly returns no rows.
 * A value that arrived from elsewhere (an older link) is shown as it is.
 */
export function BarangayPicker({
  value,
  onChange,
  label = "Barangay",
  allLabel = "All barangays",
  className = "select-filter",
}: {
  value: string;
  onChange: (barangay: string) => void;
  label?: string;
  allLabel?: string;
  className?: string;
}) {
  const listId = useId();
  const errorId = useId();
  const [text, setText] = useState(value);
  const [syncedValue, setSyncedValue] = useState(value);
  const [touched, setTouched] = useState(false);
  // An outside change (Clear filters, a chip, Back) replaces what is typed.
  if (value !== syncedValue) {
    setSyncedValue(value);
    setText(value);
    setTouched(false);
  }
  const unmatched = touched && text.trim() !== "" && matchKnownBarangay(text) === null && text !== value;

  return (
    <label className={className}>
      <span>{label}</span>
      <input
        type="text"
        list={listId}
        value={text}
        maxLength={120}
        placeholder={allLabel}
        autoComplete="off"
        aria-invalid={unmatched || undefined}
        aria-describedby={unmatched ? errorId : undefined}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          if (next.trim() === "") {
            setTouched(false);
            setSyncedValue("");
            onChange("");
            return;
          }
          const match = matchKnownBarangay(next);
          if (match) {
            setTouched(false);
            setSyncedValue(match);
            onChange(match);
          }
        }}
        onBlur={() => setTouched(true)}
      />
      <datalist id={listId}>
        {knownBarangays.map((name) => <option key={name} value={name} />)}
      </datalist>
      {unmatched ? <small id={errorId} className="form-error" role="alert">Pick a barangay from the list.</small> : null}
    </label>
  );
}
