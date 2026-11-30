import { EmptyState, ErrorState, LoadingState, NoResultsState, type ErrorKind } from "./States";

export interface ListStateProps {
  isLoading: boolean;
  isError: boolean;
  /** The list has no rows to show. */
  isEmpty: boolean;
  /** A search or filter is narrowing the list. */
  hasActiveFilters: boolean;
  /** Returns the list to its default view. Always offered when nothing matches. */
  onClear: () => void;
  onRetry?: () => void;
  /** Column count, so the first load draws placeholder rows instead of a spinner. */
  columns?: number;
  loadingMessage?: string;
  emptyTitle?: string;
  emptyMessage?: string;
  errorMessage?: string;
  errorKind?: ErrorKind;
  scopeLabel?: string;
  /** Wording for lists that are not reports; defaults to the report-queue text. */
  noResultsTitle?: string;
  noResultsMessage?: string;
}

/**
 * The one place a list picks between loading, error, empty and no-results.
 * Renders nothing while rows are showing. Each branch keeps its `data-state`
 * marker. Callers keep prior rows on screen during a refetch and pass
 * `isLoading` only for the first load.
 */
export function ListState({
  isLoading,
  isError,
  isEmpty,
  hasActiveFilters,
  onClear,
  onRetry,
  columns,
  loadingMessage,
  emptyTitle,
  emptyMessage,
  errorMessage,
  errorKind,
  scopeLabel,
  noResultsTitle,
  noResultsMessage,
}: ListStateProps) {
  if (isLoading) {
    return columns ? (
      <LoadingState variant="rows" columns={columns} message={loadingMessage} />
    ) : (
      <LoadingState message={loadingMessage} />
    );
  }
  if (isError) {
    return <ErrorState message={errorMessage} kind={errorKind} onRetry={onRetry} />;
  }
  if (!isEmpty) return null;
  if (hasActiveFilters) return <NoResultsState onClear={onClear} scopeLabel={scopeLabel} title={noResultsTitle} message={noResultsMessage} />;
  return <EmptyState title={emptyTitle} message={emptyMessage} />;
}
