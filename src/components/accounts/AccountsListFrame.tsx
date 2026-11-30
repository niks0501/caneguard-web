import type { ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { AppliedFilterChips, type AppliedFilterChip } from "../ui/AppliedFilterChips";
import { ListState } from "../ui/ListState";
import { ListToolbar } from "../ui/ListToolbar";
import { Pagination } from "../ui/Pagination";

interface ListResult {
  data: unknown[];
  meta: { page: number; per_page: number; total: number };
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
  return <>
    <ListToolbar label={label} search={{ value: search, onChange: onSearch, label: searchLabel }} filters={filters} />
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
