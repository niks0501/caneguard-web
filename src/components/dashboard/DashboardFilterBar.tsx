import { RotateCcw } from "lucide-react";
import { knownBarangays } from "../../domain/locationScope";
import { workflowStatusLabels, workflowStatusValues } from "../../domain/workflowStatus";
import { Button } from "../ui/Button";
import { ScopeRuler } from "./ScopeRuler";
import type { DashboardFilters } from "./dashboardFilters";
import type { ScopeSelection } from "./dashboardScope";

/**
 * The page-wide filters (BAT 405): Date range, Barangay and Status, each active
 * selection shown as a chip, with one Reset. They sit above the tabs so the
 * Today cards, the attention strip, the recent table and every Trends chart
 * read the same selection. The server limits every figure to the cases the
 * signed-in account may see, so a filter can only narrow that set.
 */
export function DashboardFilterBar({
  selection,
  onSelectionChange,
  filters,
  onFiltersChange,
  dateLabel,
  dateIsDefault,
  onReset,
}: {
  selection: ScopeSelection;
  onSelectionChange: (selection: ScopeSelection) => void;
  filters: DashboardFilters;
  onFiltersChange: (filters: DashboardFilters) => void;
  dateLabel: string;
  dateIsDefault: boolean;
  onReset: () => void;
}) {
  const chips: Array<{ key: string; label: string }> = [
    { key: "date", label: `Date range: ${dateLabel}` },
    ...(filters.barangay ? [{ key: "barangay", label: `Barangay: ${filters.barangay}` }] : []),
    ...(filters.workflowStatus
      ? [{ key: "status", label: `Status: ${workflowStatusLabels[filters.workflowStatus]}` }]
      : []),
  ];
  const nothingToReset = dateIsDefault && !filters.barangay && !filters.workflowStatus;

  return (
    <section className="dashboard-filters" aria-label="Dashboard filters">
      <div className="dashboard-filters__controls">
        <ScopeRuler selection={selection} onChange={onSelectionChange} />
        <label className="select-filter">
          <span>Barangay</span>
          <select
            value={filters.barangay ?? ""}
            onChange={(event) =>
              onFiltersChange({ ...filters, barangay: event.target.value || undefined })
            }
          >
            <option value="">All barangays</option>
            {knownBarangays.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="select-filter">
          <span>Status</span>
          <select
            value={filters.workflowStatus ?? ""}
            onChange={(event) =>
              onFiltersChange({
                ...filters,
                workflowStatus: workflowStatusValues.find((value) => value === event.target.value),
              })
            }
          >
            <option value="">All statuses</option>
            {workflowStatusValues.map((value) => (
              <option key={value} value={value}>
                {workflowStatusLabels[value]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="dashboard-filters__active">
        <ul className="dashboard-filters__chips" aria-label="Active filters">
          {chips.map((chip) => (
            <li key={chip.key} className="dashboard-filters__chip">
              {chip.label}
            </li>
          ))}
        </ul>
        <Button
          type="button"
          icon={<RotateCcw aria-hidden="true" />}
          disabled={nothingToReset}
          onClick={onReset}
        >
          Reset filters
        </Button>
      </div>
      <p className="dashboard-filters__note">
        Date range sets the period for submitted reports, recent reports and Trends. Live queues
        always count every submission date.
      </p>
    </section>
  );
}
