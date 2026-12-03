import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import type { z } from "zod";
import {
  readListPreferences,
  saveListPreferences,
} from "../components/ui/listPreferences";
import { useDebouncedValue } from "./useDebouncedValue";

/** Delay before typed search reaches the URL (and so the query). */
export const LIST_SEARCH_DEBOUNCE_MS = 300;

export type ListParamsSchema = z.ZodObject<Record<string, z.ZodType>>;

export interface ListParamsOptions {
  /** URL key that holds the search text. Default `q`. */
  searchKey?: string;
  /** URL key that holds the page. Default `page`. */
  pageKey?: string;
  debounceMs?: number;
  /**
   * Names this list in `listPreferences`. When set, the last `tab` and `sort`
   * come back as defaults for a URL that does not carry them. Search and
   * filters are never remembered.
   */
  memoryKey?: string;
  /** Keys that survive `clearFilters`. Default: the tab. */
  keepOnClear?: readonly string[];
}

export interface ParsedListParams<S extends ListParamsSchema> {
  values: z.output<S>;
  /** The value each key takes when the URL does not carry it. */
  defaults: Record<string, unknown>;
  /** URL keys whose value failed the schema and fell back to the default. */
  invalidKeys: string[];
}

function fields(schema: ListParamsSchema) {
  return Object.entries(schema.shape);
}

function blankToUndefined(raw: string | null) {
  return raw === null || raw.trim() === "" ? undefined : raw;
}

/**
 * Parse each key on its own, so one bad value never discards the others. An
 * invalid or blank value takes the key's default; `overrides` (remembered tab
 * and sort) replace the schema default only while they themselves validate.
 * Schemas must coerce their own values (`z.coerce.number()`): the URL only
 * carries strings.
 */
export function parseListParams<S extends ListParamsSchema>(
  schema: S,
  searchParams: URLSearchParams,
  overrides: Record<string, string | undefined> = {},
): ParsedListParams<S> {
  const values: Record<string, unknown> = {};
  const defaults: Record<string, unknown> = {};
  const invalidKeys: string[] = [];

  for (const [key, field] of fields(schema)) {
    const schemaDefault = field.safeParse(undefined);
    let effective = schemaDefault.success ? schemaDefault.data : undefined;
    const override = overrides[key];
    if (override !== undefined) {
      const remembered = field.safeParse(override);
      if (remembered.success) effective = remembered.data;
    }
    defaults[key] = effective;

    const raw = blankToUndefined(searchParams.get(key));
    if (raw === undefined) {
      values[key] = effective;
      continue;
    }
    const parsed = field.safeParse(raw);
    if (parsed.success) {
      values[key] = parsed.data;
    } else {
      invalidKeys.push(key);
      values[key] = effective;
    }
  }
  return { values: values as z.output<S>, defaults, invalidKeys };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export type ListParamsPatch<S extends ListParamsSchema> = {
  [K in keyof z.output<S>]?: z.output<S>[K] | null;
};

/**
 * A list's view state, kept in the URL so reload, Back and a shared link all
 * restore it. One zod schema per list; an invalid value falls back to its
 * default. Changing anything but the page returns to page 1. Typing in search
 * uses `replace` so it does not fill the back stack, and reaches the URL 300 ms
 * after the last keystroke. Generalises `pages/reportListUrlState.ts`.
 */
export function useListParams<S extends ListParamsSchema>(
  schema: S,
  options: ListParamsOptions = {},
) {
  const {
    searchKey = "q",
    pageKey = "page",
    debounceMs = LIST_SEARCH_DEBOUNCE_MS,
    memoryKey,
    keepOnClear = ["tab"],
  } = options;
  const [searchParams, setSearchParams] = useSearchParams();

  const [overrides] = useState<Record<string, string | undefined>>(() => {
    if (!memoryKey) return {};
    const { tab, sort } = readListPreferences(memoryKey);
    return { tab, sort };
  });

  const parsed = useMemo(
    () => parseListParams(schema, searchParams, overrides),
    [schema, searchParams, overrides],
  );
  const { values, defaults } = parsed;

  const urlSearch = String(
    (values as Record<string, unknown>)[searchKey] ?? "",
  );

  const [draft, setDraft] = useState(urlSearch);
  const lastWritten = useRef(urlSearch);
  const debouncedDraft = useDebouncedValue(draft, debounceMs);

  // The URL changed from outside (Back, Clear filters, a link): adopt it.
  // Our own writes are recorded in `lastWritten` and skipped, so typing ahead
  // of the debounce is never overwritten by the value that just landed.
  useEffect(() => {
    if (urlSearch !== lastWritten.current) {
      lastWritten.current = urlSearch;
      setDraft(urlSearch);
    }
  }, [urlSearch]);

  const encode = useCallback(
    (key: string, value: unknown): string | undefined => {
      if (value === undefined || value === null || value === "") return undefined;
      const field = schema.shape[key];
      if (!field) return undefined;
      const result = field.safeParse(String(value));
      if (!result.success) return undefined;
      return same(result.data, defaults[key]) ? undefined : String(value);
    },
    [schema, defaults],
  );

  const setParams = useCallback(
    (patch: ListParamsPatch<S>, config: { replace?: boolean } = {}) => {
      const entries = Object.entries(patch) as [string, unknown][];
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          for (const [key, value] of entries) {
            const encoded = encode(key, value);
            if (encoded === undefined) next.delete(key);
            else next.set(key, encoded);
          }
          // A different view starts at its first page.
          if (entries.some(([key]) => key !== pageKey) && !(pageKey in patch)) {
            next.delete(pageKey);
          }
          return next;
        },
        { replace: config.replace ?? false },
      );
      if (memoryKey) {
        const remember: { tab?: string | null; sort?: string | null } = {};
        for (const key of ["tab", "sort"] as const) {
          if (!(key in patch)) continue;
          const value = (patch as Record<string, unknown>)[key];
          const text = value === undefined || value === null ? "" : String(value);
          const valid = text !== "" && schema.shape[key]?.safeParse(text).success;
          remember[key] = valid ? text : null;
        }
        if ("tab" in remember || "sort" in remember) {
          saveListPreferences(memoryKey, remember);
        }
      }
    },
    [encode, memoryKey, pageKey, schema, setSearchParams],
  );

  // Typed search reaches the URL once typing pauses, replacing the entry. The
  // effect runs only when the debounced text changes: re-running it for a new
  // `setParams` identity would write a stale value over an external change.
  const writeSearch = useRef<(text: string) => void>(() => {});
  useEffect(() => {
    writeSearch.current = (text) =>
      setParams({ [searchKey]: text } as ListParamsPatch<S>, { replace: true });
  });
  useEffect(() => {
    const next = debouncedDraft.trim();
    if (next === lastWritten.current) return;
    lastWritten.current = next;
    writeSearch.current(next);
  }, [debouncedDraft]);

  const setPage = useCallback(
    (page: number) => setParams({ [pageKey]: page } as ListParamsPatch<S>),
    [pageKey, setParams],
  );

  /** Back to the list's default view; the tab (or `keepOnClear`) stays. */
  const clearFilters = useCallback(() => {
    // Search typed but not yet in the URL must not come back after the reset.
    if (!keepOnClear.includes(searchKey)) {
      lastWritten.current = String(defaults[searchKey] ?? "");
      setDraft(lastWritten.current);
    }
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      for (const [key] of fields(schema)) {
        if (!keepOnClear.includes(key)) next.delete(key);
      }
      return next;
    });
  }, [defaults, keepOnClear, schema, searchKey, setSearchParams]);

  /** True when any key other than the page, tab and sort differs from its default. */
  const hasActiveFilters = fields(schema).some(
    ([key]) =>
      key !== pageKey &&
      key !== "tab" &&
      key !== "sort" &&
      !same((values as Record<string, unknown>)[key], defaults[key]),
  );

  return {
    params: values,
    defaults,
    invalidKeys: parsed.invalidKeys,
    hasActiveFilters,
    /** The text in the search box: ahead of the URL while typing. */
    search: draft,
    setSearch: setDraft,
    setParams,
    setPage,
    clearFilters,
  };
}
