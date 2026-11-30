import { useEffect, useMemo } from "react";
import type { KeyboardEvent } from "react";
import { useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { PageContent, PageHeader } from "../components/layout/Page";
import { AddAccountDialog } from "../components/accounts/AddAccountDialog";
import { FarmerAccountsSection } from "../components/accounts/FarmerAccountsSection";
import { FieldAccountsSection } from "../components/accounts/FieldAccountsSection";
import { WebAccountsSection } from "../components/accounts/WebAccountsSection";
import { saveListPreferences } from "../components/ui/listPreferences";
import { useToast } from "../components/ui/toastContext";
import { ACCOUNT_TABS, ACCOUNT_TAB_LABELS, ACCOUNTS_TAB_MEMORY_KEY, rememberedAccountTab, resolveAccountTab } from "./accountsUrlState";
import type { AccountTab } from "./accountsUrlState";

export function AccountsPage() {
  const client = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tab = useMemo(() => resolveAccountTab(params, rememberedAccountTab()), [params]);
  useEffect(() => { document.title = "User Management | CaneGuard"; }, []);
  // A new tab starts clean: search, filters and page belong to the tab they were set on.
  function selectTab(next: AccountTab) {
    if (next === tab && params.get("tab") === next) return;
    saveListPreferences(ACCOUNTS_TAB_MEMORY_KEY, { tab: next });
    setParams({ tab: next });
  }
  function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = ACCOUNT_TABS[(ACCOUNT_TABS.indexOf(tab) + step + ACCOUNT_TABS.length) % ACCOUNT_TABS.length];
    selectTab(next);
    requestAnimationFrame(() => document.getElementById(`accounts-tab-${next}`)?.focus());
  }
  return <PageContent className="accounts-page">
    <PageHeader title="User Management" actions={<AddAccountDialog onCreated={async message => { toast.show({ message }); await client.invalidateQueries({ queryKey: ["accounts"] }); }} />} />
    <div className="accounts-views" role="tablist" aria-label="Account types" onKeyDown={moveFocus}>
      {ACCOUNT_TABS.map(name => <button key={name} type="button" role="tab" id={`accounts-tab-${name}`} aria-selected={tab === name} aria-controls="accounts-panel" tabIndex={tab === name ? 0 : -1} onClick={() => selectTab(name)}>{ACCOUNT_TAB_LABELS[name]}</button>)}
    </div>
    <div id="accounts-panel" role="tabpanel" aria-labelledby={`accounts-tab-${tab}`} className="accounts-field">
      {tab === "web" ? <WebAccountsSection /> : tab === "field" ? <FieldAccountsSection /> : <FarmerAccountsSection />}
    </div>
  </PageContent>;
}
