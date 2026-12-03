import { useEffect } from "react";
import { useParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/useAuth";
import { routes } from "../app/routes";
import { BackLink } from "../components/layout/BackLink";
import { PageContent, PageHeader } from "../components/layout/Page";
import { InspectorPhoneSignOut } from "../components/accounts/InspectorPhoneSignOut";
import { AccountAccessInline } from "../components/accounts/AccountAccessInline";
import { ErrorState, LoadingState } from "../components/ui/States";
import { formatDateTime } from "../lib/formatters";
import type { Account } from "../services/accountsAdmin.api";
import { getAccount, getAccountEvents, roleLabels } from "../services/accountsAdmin.api";

export function AccountDetailPage() {
  const { uuid = "" } = useParams();
  const { user } = useAuth();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["accounts", user?.uuid, uuid], queryFn: ({ signal }) => getAccount(uuid, signal), retry: false, gcTime: 0 });
  const account = query.data?.data;
  useEffect(() => { document.title = "User access | CaneGuard"; }, []);
  return <PageContent className="accounts-page">
    <BackLink className="accounts-back" fallback={{ to: routes.accounts, label: "User Management" }} accepts={(path) => path === routes.accounts} />
    {query.isPending ? <LoadingState message="Loading user…" /> : query.isError ? <ErrorState message="User details could not be loaded." onRetry={() => void query.refetch()} /> : account ? <>
      <PageHeader title={account.name} />
      {account.role === "field_reporter" || account.role === "farmer" ? <dl className="accounts-summary">
        <dt>Email</dt><dd>{account.email}</dd>
        <dt>Role</dt><dd>{account.role === "farmer" ? "Farmer" : "Field inspector"}</dd>
        {account.role === "farmer" ? <><dt>Home barangay</dt><dd>{account.barangay ?? "Not set"}</dd></> : null}
        <dt>Account</dt><dd>{account.is_active ? "Enabled" : "Disabled"}</dd>
      </dl> : <AccountAccessInline accounts={[{ ...account, role: account.role as Account["role"] }]} onSaved={async () => { await client.invalidateQueries({ queryKey: ["accounts"] }); }} />}
      {account.role === "field_reporter" ? <InspectorPhoneSignOut uuid={account.uuid} name={account.name} /> : null}
      <AccountHistory key={uuid} uuid={uuid} />
    </> : null}
  </PageContent>;
}

function AccountHistory({ uuid }: { uuid: string }) {
  const { user } = useAuth();
  const query = useQuery({ queryKey: ["accounts", user?.uuid, uuid, "history"], queryFn: ({ signal }) => getAccountEvents(uuid, signal), retry: false, gcTime: 0 });
  return <section className="accounts-history" aria-labelledby="account-history-heading">
    <h2 id="account-history-heading">Recent account history</h2>
    {query.isPending ? <LoadingState message="Loading history…" /> : query.isError ? <ErrorState message="Account history could not be loaded." onRetry={() => void query.refetch()} /> : query.data ? (
      query.data.data.length === 0 ? <p>No recorded account changes.</p> : <ol className="accounts-timeline">{query.data.data.map(event => <li key={event.id}>
        <header><strong>{event.action.replaceAll("_", " ")}</strong><time dateTime={event.created_at}>{formatDateTime(event.created_at)}</time></header>
        <p>{event.actor_name} · {event.outcome}</p>
        {event.before && event.after ? <p>{roleLabels[event.before.role as keyof typeof roleLabels] ?? event.before.role} → {roleLabels[event.after.role as keyof typeof roleLabels] ?? event.after.role} · {event.before.is_active ? "Active" : "Disabled"} → {event.after.is_active ? "Active" : "Disabled"}</p> : null}
      </li>)}</ol>
    ) : null}
  </section>;
}
