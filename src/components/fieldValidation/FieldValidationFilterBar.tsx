import { useState } from "react";
import type { FormEvent } from "react";
import { Check, RotateCcw, SlidersHorizontal } from "lucide-react";
import { Button } from "../ui/Button";
import { SelectFilter } from "../ui/FormControls";
import { diseaseLabels } from "../../domain/report.metadata";
import { workflowStatusLabels, workflowStatusValues, type WorkflowStatus } from "../../domain/workflowStatus";
import { knownBarangays } from "../../domain/locationScope";
import type { FieldValidationFilters } from "../../domain/fieldValidation.types";
import type { DiseaseKey } from "../../domain/report.types";

interface FieldValidationFilterBarProps {
  applied: FieldValidationFilters;
  onApply: (filters: FieldValidationFilters) => void;
  onClear: () => void;
}

/**
 * Reduced primary Map filters (Barangay, Case Status, Date Observed) with less
 * frequent filters behind a secondary More Filters control.
 */
export function FieldValidationFilterBar({
  applied,
  onApply,
  onClear,
}: FieldValidationFilterBarProps) {
  const [draft, setDraft] = useState<FieldValidationFilters>(applied);
  const update = (changes: Partial<FieldValidationFilters>) =>
    setDraft((current) => ({ ...current, ...changes }));
  const isDirty = JSON.stringify(draft) !== JSON.stringify(applied);
  // Dates that are the wrong way round swap when applied, and the bar says so.
  const [swapNotice, setSwapNotice] = useState(false);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const inverted = Boolean(draft.dateFrom && draft.dateTo && draft.dateTo < draft.dateFrom);
    setSwapNotice(inverted);
    onApply({
      ...draft,
      ...(inverted ? { dateFrom: draft.dateTo, dateTo: draft.dateFrom } : {}),
      queue: applied.queue,
    });
  };

  return (
    <form className="field-validation-filter-bar" onSubmit={submit}>
      <SelectFilter
        label="Barangay"
        value={draft.barangay ?? ""}
        onChange={(event) => update({ barangay: event.target.value || undefined })}
      >
        <option value="">All barangays</option>
        {draft.barangay && !knownBarangays.includes(draft.barangay as (typeof knownBarangays)[number]) ? (
          <option value={draft.barangay}>{draft.barangay}</option>
        ) : null}
        {knownBarangays.map((barangay) => (
          <option value={barangay} key={barangay}>{barangay}</option>
        ))}
      </SelectFilter>
      <SelectFilter
        label="Case Status"
        value={draft.workflowStatus ?? ""}
        onChange={(event) =>
          update({ workflowStatus: (event.target.value || undefined) as WorkflowStatus | undefined, status: undefined })
        }
      >
        <option value="">Active cases (resolved hidden)</option>
        {workflowStatusValues.map((value) => (
          <option value={value} key={value}>{workflowStatusLabels[value]}</option>
        ))}
      </SelectFilter>
      <label className="select-filter">
        <span>Date Observed from</span>
        <input
          type="date"
          value={draft.dateFrom ?? ""}
          onChange={(event) => update({ dateFrom: event.target.value || undefined })}
        />
      </label>
      <label className="select-filter">
        <span>Date Observed to</span>
        <input
          type="date"
          value={draft.dateTo ?? ""}
          onChange={(event) => update({ dateTo: event.target.value || undefined })}
        />
      </label>

      {swapNotice ? <p className="field-validation-filter-bar__hint" role="status">From was later than To, so the two dates were swapped.</p> : null}

      <details className="field-validation-filter-bar__more">
        <summary>
          <SlidersHorizontal aria-hidden="true" />
          More Filters
        </summary>
        <div className="field-validation-filter-bar__more-body">
          <SelectFilter
            label="Possible Condition (AI)"
            value={draft.disease ?? ""}
            onChange={(event) =>
              update({ disease: (event.target.value || undefined) as DiseaseKey | undefined })
            }
          >
            <option value="">All Possible Conditions</option>
            {Object.entries(diseaseLabels).map(([value, label]) => (
              <option value={value} key={value}>{label}</option>
            ))}
          </SelectFilter>
        </div>
      </details>

      <div className="field-validation-filter-bar__actions">
        <Button type="submit" icon={<Check aria-hidden="true" />} disabled={!isDirty}>
          Apply filters
        </Button>
        <Button
          type="button"
          variant="quiet"
          icon={<RotateCcw aria-hidden="true" />}
          disabled={!isDirty && !Object.keys(applied).length}
          onClick={onClear}
        >
          Clear
        </Button>
      </div>
    </form>
  );
}
