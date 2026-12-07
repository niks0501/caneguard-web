import { Button } from "../ui/Button";
import {
  DEFAULT_FIELD_MAP_FILTERS,
  FIELD_MAP_PERIOD_LABEL,
  FIELD_MAP_STATUS_LABEL,
  fieldMapFiltersActive,
  type FieldMapFilters as Filters,
  type FieldMapPeriod,
  type FieldMapStatus,
  type FieldMapStatusFilter,
} from "./fieldMapStatus";

export interface FieldMapLayerToggles {
  showDamage: boolean;
  showCasePins: boolean;
  isolateSelected: boolean;
}

/** Narrows the loaded field maps. It never refetches, so the counts say how many of the loaded maps match. */
export function FieldMapFilters({
  filters,
  inspectors,
  shown,
  loaded,
  onChange,
  layers,
  hasSelection = false,
  onChangeLayers,
}: {
  filters: Filters;
  inspectors: Array<{ uuid: string; name: string }>;
  shown: number;
  loaded: number;
  onChange: (next: Filters) => void;
  layers?: FieldMapLayerToggles;
  hasSelection?: boolean;
  onChangeLayers?: (next: FieldMapLayerToggles) => void;
}) {
  return (
    <form className="field-map-filters field-map-filters--compact" role="search" aria-label="Filter field maps" onSubmit={(event) => event.preventDefault()}>
      <label className="field-map-filters__search">
        <span className="sr-only">Search</span>
        <input
          type="search"
          value={filters.search ?? ""}
          placeholder="Search plot, case, ID, or inspector"
          onChange={(event) => onChange({ ...filters, search: event.target.value || undefined })}
        />
      </label>
      <label className="field-map-filters__select">
        <span className="sr-only">Inspector</span>
        <select value={filters.inspector} onChange={(event) => onChange({ ...filters, inspector: event.target.value })}>
          <option value="all">All inspectors</option>
          {inspectors.map((inspector) => (
            <option key={inspector.uuid} value={inspector.uuid}>{inspector.name}</option>
          ))}
        </select>
      </label>
      <label className="field-map-filters__select">
        <span className="sr-only">Status</span>
        <select value={filters.status} onChange={(event) => onChange({ ...filters, status: event.target.value as FieldMapStatusFilter })}>
          <option value="all">All statuses</option>
          {(Object.keys(FIELD_MAP_STATUS_LABEL) as FieldMapStatus[]).map((status) => (
            <option key={status} value={status}>{FIELD_MAP_STATUS_LABEL[status]}</option>
          ))}
          <option value="overlaps">Overlaps to check</option>
        </select>
      </label>
      <label className="field-map-filters__select">
        <span className="sr-only">Measured</span>
        <select value={filters.period} onChange={(event) => onChange({ ...filters, period: event.target.value as FieldMapPeriod })}>
          {(Object.keys(FIELD_MAP_PERIOD_LABEL) as FieldMapPeriod[]).map((period) => (
            <option key={period} value={period}>{FIELD_MAP_PERIOD_LABEL[period]}</option>
          ))}
        </select>
      </label>
      {layers && onChangeLayers ? (
        <div className="field-map-filters__layers" role="group" aria-label="Map layers">
          <button
            type="button"
            className="field-map-layer-toggle"
            aria-pressed={layers.showDamage}
            onClick={() => onChangeLayers({ ...layers, showDamage: !layers.showDamage })}
          >
            Damage patches
          </button>
          <button
            type="button"
            className="field-map-layer-toggle"
            aria-pressed={layers.showCasePins}
            onClick={() => onChangeLayers({ ...layers, showCasePins: !layers.showCasePins })}
          >
            Case GPS pins
          </button>
          <button
            type="button"
            className="field-map-layer-toggle"
            aria-pressed={layers.isolateSelected}
            disabled={!hasSelection && !layers.isolateSelected}
            onClick={() => onChangeLayers({ ...layers, isolateSelected: !layers.isolateSelected })}
          >
            Isolate plot
          </button>
        </div>
      ) : null}
      {fieldMapFiltersActive(filters) ? (
        <Button type="button" variant="quiet" onClick={() => onChange(DEFAULT_FIELD_MAP_FILTERS)}>Clear filters</Button>
      ) : null}
      <span className="field-map-filters__count" role="status">
        {shown !== loaded || fieldMapFiltersActive(filters) ? `${shown} of ${loaded} loaded maps` : `${loaded} loaded ${loaded === 1 ? "map" : "maps"}`}
      </span>
    </form>
  );
}
