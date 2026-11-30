import { z } from "zod";

/**
 * List view memory (list toolkit X6), modelled on `dashboardPreferences.ts`.
 *
 * A list remembers only how its owner last arranged it: the tab and the sort.
 * Search text and filters are never stored, so reopening a list never hides
 * rows behind a forgotten query. The URL always wins over a stored value;
 * `useListParams` treats these as defaults for an absent URL parameter.
 *
 * The payload is versioned and every read is validated: a truncated,
 * hand-edited or outdated value falls back to "nothing remembered".
 */

export const LIST_PREFERENCES_STORAGE_KEY = "caneguard.list.preferences";
export const LIST_PREFERENCES_VERSION = 1;

export interface ListPreferences {
  tab?: string;
  sort?: string;
}

/** Plain tokens only, as the URL carries them (`name`, `-created_at`, `farmers`). */
const tokenSchema = z.string().regex(/^-?[a-z0-9_]{1,40}$/i);

type StoredLists = Record<string, ListPreferences>;

function parseEntry(value: unknown): ListPreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const entry = value as Record<string, unknown>;
  const tab = tokenSchema.safeParse(entry.tab);
  const sort = tokenSchema.safeParse(entry.sort);
  return {
    ...(tab.success ? { tab: tab.data } : {}),
    ...(sort.success ? { sort: sort.data } : {}),
  };
}

/** Validate one stored payload; the version gate is the migration seam. */
export function parseListPreferences(value: unknown): StoredLists {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const stored = value as Record<string, unknown>;
  if (stored.version !== LIST_PREFERENCES_VERSION) return {};
  const lists = stored.lists;
  if (!lists || typeof lists !== "object" || Array.isArray(lists)) return {};
  const result: StoredLists = {};
  for (const [listId, entry] of Object.entries(lists)) {
    const parsed = parseEntry(entry);
    if (parsed.tab !== undefined || parsed.sort !== undefined) {
      result[listId] = parsed;
    }
  }
  return result;
}

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    // Blocked storage is not a page failure: lists simply forget between visits.
    return null;
  }
}

function readAll(storage: Storage | null): StoredLists {
  if (!storage) return {};
  try {
    const raw = storage.getItem(LIST_PREFERENCES_STORAGE_KEY);
    return raw ? parseListPreferences(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export function readListPreferences(
  listId: string,
  storage: Storage | null = browserStorage(),
): ListPreferences {
  return readAll(storage)[listId] ?? {};
}

/**
 * Merge a patch into one list's entry. `undefined` leaves a field alone and
 * `null` forgets it; only `tab` and `sort` can ever be written.
 */
export function saveListPreferences(
  listId: string,
  patch: { tab?: string | null; sort?: string | null },
  storage: Storage | null = browserStorage(),
) {
  if (!storage) return;
  const all = readAll(storage);
  const merged: Record<string, unknown> = { ...all[listId] };
  for (const key of ["tab", "sort"] as const) {
    const next = patch[key];
    if (next === undefined) continue;
    if (next === null) delete merged[key];
    else merged[key] = next;
  }
  const entry = parseEntry(merged);
  const lists: StoredLists = { ...all };
  if (entry.tab === undefined && entry.sort === undefined) delete lists[listId];
  else lists[listId] = entry;
  try {
    storage.setItem(
      LIST_PREFERENCES_STORAGE_KEY,
      JSON.stringify({ version: LIST_PREFERENCES_VERSION, lists }),
    );
  } catch {
    // A full or blocked store leaves the list usable without memory.
  }
}
