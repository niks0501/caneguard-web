import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../auth/useAuth";
import { useListParams } from "../../hooks/useListParams";
import { accountsSortMemoryKey, webListSchema } from "../../pages/accountsUrlState";
import type { AccountCounts } from "../../services/accountsAdmin.api";
import { listAccounts } from "../../services/accountsAdmin.api";
import { AccountAccessTable } from "./AccountAccessTable";
import { AccountsListFrame } from "./AccountsListFrame";

export function WebAccountsSection({ onCounts }: { onCounts?: (counts: AccountCounts) => void }) {
  const { user } = useAuth();
  const client = useQueryClient();
  const list = useListParams(webListSchema, { memoryKey: accountsSortMemoryKey("web") });
  const { q, sort, page } = list.params;
  const filters = { page, search: q, sort };
  // gcTime 0 and the user in the key: personal data is never cached across sessions.
  const query = useQuery({ queryKey: ["accounts", user?.uuid, "web", filters], queryFn: ({ signal }) => listAccounts(filters, signal), retry: false, gcTime: 0, placeholderData: keepPreviousData });
  return <AccountsListFrame
    label="Web users" itemLabel="users" searchLabel="Search name or email"
    search={list.search} onSearch={list.setSearch} sort={sort} onSort={value => list.setParams({ sort: value })} onCounts={onCounts} onClear={list.clearFilters} hasActiveFilters={list.hasActiveFilters}
    query={query} columns={5} onPage={list.setPage}
    emptyTitle="No web users" emptyMessage="Web users you add will appear here.">
    {query.data ? <AccountAccessTable accounts={query.data.data} search={q} onSaved={() => client.invalidateQueries({ queryKey: ["accounts"] })} /> : null}
  </AccountsListFrame>;
}
