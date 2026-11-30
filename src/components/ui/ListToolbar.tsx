import { useRef, type ReactNode } from "react";
import { SearchInput } from "./FormControls";
import { useFocusSearchShortcut } from "./useFocusSearchShortcut";

export interface ListToolbarProps {
  search?: {
    value: string;
    onChange: (value: string) => void;
    label?: string;
    placeholder?: string;
  };
  /** SelectFilter controls, in display order. */
  filters?: ReactNode;
  /** The sort control. */
  sort?: ReactNode;
  /** Right-aligned actions such as ExportMenu. */
  actions?: ReactNode;
  /** Names the search landmark, e.g. "Farmer accounts". */
  label: string;
}

/**
 * The one toolbar every list uses: search, then filters, then sort, then
 * actions. On a phone it wraps to two rows with search across the full width.
 */
export function ListToolbar({ search, filters, sort, actions, label }: ListToolbarProps) {
  const searchRef = useRef<HTMLInputElement>(null);
  useFocusSearchShortcut(searchRef);

  return (
    <div className="list-toolbar" role="search" aria-label={label}>
      {search ? (
        <div className="list-toolbar__search">
          <SearchInput
            ref={searchRef}
            label={search.label ?? `Search ${label.toLowerCase()}`}
            placeholder={search.placeholder}
            aria-keyshortcuts="/"
            value={search.value}
            onChange={(event) => search.onChange(event.target.value)}
          />
        </div>
      ) : null}
      {filters ? <div className="list-toolbar__filters">{filters}</div> : null}
      {sort ? <div className="list-toolbar__sort">{sort}</div> : null}
      {actions ? <div className="list-toolbar__actions">{actions}</div> : null}
    </div>
  );
}
