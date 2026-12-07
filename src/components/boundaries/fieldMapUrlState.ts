import {
  DEFAULT_FIELD_MAP_FILTERS,
  type FieldMapFilters,
  type FieldMapPeriod,
  type FieldMapStatusFilter,
} from "./fieldMapStatus";

export const FIELD_MAP_URL_KEYS = ["fm_inspector", "fm_status", "fm_period", "fm_q"] as const;

const STATUSES: readonly FieldMapStatusFilter[] = ["all", "confirmed", "waiting", "unlinked", "overlaps"];
const PERIODS: readonly FieldMapPeriod[] = ["7", "30", "90"];

export function parseFieldMapFilters(searchParams: URLSearchParams): FieldMapFilters {
  const inspector = searchParams.get("fm_inspector")?.trim();
  const status = searchParams.get("fm_status");
  const period = searchParams.get("fm_period");
  const search = searchParams.get("fm_q")?.trim();
  const base: FieldMapFilters = {
    inspector: inspector || DEFAULT_FIELD_MAP_FILTERS.inspector,
    status: STATUSES.find((value) => value === status) ?? DEFAULT_FIELD_MAP_FILTERS.status,
    period: PERIODS.find((value) => value === period) ?? DEFAULT_FIELD_MAP_FILTERS.period,
  };
  if (search) base.search = search;
  return base;
}

export function writeFieldMapFilters(current: URLSearchParams, filters: FieldMapFilters): URLSearchParams {
  const next = new URLSearchParams(current);
  if (filters.inspector === DEFAULT_FIELD_MAP_FILTERS.inspector) next.delete("fm_inspector");
  else next.set("fm_inspector", filters.inspector);

  if (filters.status === DEFAULT_FIELD_MAP_FILTERS.status) next.delete("fm_status");
  else next.set("fm_status", filters.status);

  if (filters.period === DEFAULT_FIELD_MAP_FILTERS.period) next.delete("fm_period");
  else next.set("fm_period", filters.period);

  const query = filters.search?.trim();
  if (!query) next.delete("fm_q");
  else next.set("fm_q", query);

  return next;
}
