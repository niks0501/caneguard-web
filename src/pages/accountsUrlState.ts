import { z } from "zod";
import { readListPreferences } from "../components/ui/listPreferences";
import { knownBarangays } from "../domain/locationScope";

export const ACCOUNT_TABS = ["web", "field", "farmers"] as const;
export type AccountTab = (typeof ACCOUNT_TABS)[number];
export const ACCOUNT_TAB_LABELS: Record<AccountTab, string> = { web: "Web users", field: "Field", farmers: "Farmers" };

/** `list_preferences` entry that remembers the last tab. Each tab remembers its own sort. */
export const ACCOUNTS_TAB_MEMORY_KEY = "accounts";
export const accountsSortMemoryKey = (tab: AccountTab) => `accounts-${tab}`;

/** The API's sort whitelist, offered by each tab's "Sort by" select. */
export const ACCOUNT_SORTS = ["name", "-created_at", "status"] as const;
export type AccountSort = (typeof ACCOUNT_SORTS)[number];
export const ACCOUNT_SORT_LABELS: Record<AccountSort, string> = { name: "Name A–Z", "-created_at": "Newest first", status: "Status" };

const tabField = z.enum(ACCOUNT_TABS);
const searchField = z.string().max(160).default("");
const sortField = z.enum(ACCOUNT_SORTS).default("name");
const pageField = z.coerce.number().int().min(1).max(100000).default(1);

/** Per-tab schemas for `useListParams`. The tab itself is resolved by `resolveAccountTab`. */
export const webListSchema = z.object({ q: searchField, sort: sortField, page: pageField });
export const fieldListSchema = z.object({ q: searchField, sort: sortField, page: pageField });
export const farmerListSchema = z.object({
  q: searchField,
  sort: sortField,
  page: pageField,
  barangay: z.string().refine((value) => knownBarangays.includes(value)).optional(),
  status: z.enum(["invite_pending", "active", "disabled"]).optional(),
});

/**
 * Which tab a URL opens. The URL wins. A missing or invalid `tab` means Web
 * users, so an old `/accounts?page=2` link still opens the list it always did.
 * Only a bare `/accounts` falls back to the remembered tab (X6).
 */
export function resolveAccountTab(params: URLSearchParams, remembered?: string): AccountTab {
  const explicit = tabField.safeParse(params.get("tab")?.trim());
  if (explicit.success) return explicit.data;
  if ([...params.keys()].length > 0) return "web";
  const last = tabField.safeParse(remembered);
  return last.success ? last.data : "web";
}

export function rememberedAccountTab(): string | undefined {
  return readListPreferences(ACCOUNTS_TAB_MEMORY_KEY).tab;
}
