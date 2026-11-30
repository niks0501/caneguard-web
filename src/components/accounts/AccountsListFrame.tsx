import { useEffect, type ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { ACCOUNT_SORTS, ACCOUNT_SORT_LABELS, type AccountSort } from "../../pages/accountsUrlState";
import type { AccountCounts } from "../../services/accountsAdmin.api";
import { SelectFilter } from "../ui/FormControls";
import { AppliedFilterChips, type AppliedFilterChip } from "../ui/AppliedFilterChips";
import { ListState } from "../ui/ListState";
import { ListToolbar } from "../ui/ListToolbar";
import { Pagination } from "../ui/Pagination";

interface ListResult {
  data: unknown[];
  meta: { page: number; per_page: number; total: number; counts?: AccountCounts };
}

/**
 * The shared body of each User Management tab: toolbar, applied chips, one
 * "Updating…" marker, the list states and one pager. Rows stay on screen while
 * the next result loads; only the first load draws placeholder rows.
 */
export function AccountsListFrame({
  label,
  itemLabel,
  searchLabel,
  search,
  onSearch,
  filters,
  sort,
  onSort,
  onCounts,
  chips = [],
  onRemoveChip,
  onClear,
  hasActiveFilters,
  query,
  columns,
  onPage,
  emptyTitle,
  emptyMessage,
  children,
}: {
  label: string;
  itemLabel: string;
  searchLabel?: string;
  search: string;
  onSearch: (value: string) => void;
  filters?: ReactNode;
  sort: AccountSort;
  onSort: (sort: AccountSort) => void;
  /** Hands the tab badges up to the page. Called only when the response carries counts. */
  onCounts?: (counts: AccountCounts) => void;
  chips?: AppliedFilterChip[];
  onRemoveChip?: (key: string) => void;
  onClear: () => void;
  hasActiveFilters: boolean;
  query: UseQueryResult<ListResult>;
  columns: number;
  onPage: (page: number) => void;
  emptyTitle: string;
  emptyMessage: string;
  children: ReactNode;
}) {
  const result = query.data;
  const rows = result?.data.length ?? 0;
  const counts = result?.meta.counts;
  useEffect(() => { if (counts) onCounts?.(counts); }, [counts, onCounts]);
  return <>
    <ListToolbar label={label} search={{ value: search, onChange: onSearch, label: searchLabel }} filters={filters} sort={
      <SelectFilter label="Sort by" value={sort} onChange={event => onSort(event.target.value as AccountSort)}>
        {ACCOUNT_SORTS.map(value => <option key={value} value={value}>{ACCOUNT_SORT_LABELS[value]}</option>)}
      </SelectFilter>
    } />
    {chips.length > 0 && onRemoveChip ? <AppliedFilterChips label={label} chips={chips} onRemove={onRemoveChip} onClear={onClear} /> : null}
    <p className="accounts-updating" role="status">{query.isFetching && !query.isPending ? "Updating…" : ""}</p>
    <ListState
      isLoading={query.isPending}
      isError={query.isError}
      isEmpty={Boolean(result) && rows === 0}
      hasActiveFilters={hasActiveFilters}
      onClear={onClear}
      onRetry={() => void query.refetch()}
      columns={columns}
      loadingMessage={`Loading ${itemLabel}…`}
      emptyTitle={emptyTitle}
      emptyMessage={emptyMessage}
      errorMessage={`${label} could not be loaded.`}
      noResultsTitle={`No ${itemLabel} match these filters`}
      noResultsMessage="Try another keyword or clear the filters to see everyone in this list."
    />
    {result && rows > 0 && !query.isError ? <div aria-busy={query.isFetching}>
      {children}
      <Pagination currentPage={result.meta.page} pageCount={Math.max(1, Math.ceil(result.meta.total / result.meta.per_page))} itemCount={result.meta.total} itemLabel={itemLabel} onPageChange={onPage} />
    </div> : null}
  </>;
}
