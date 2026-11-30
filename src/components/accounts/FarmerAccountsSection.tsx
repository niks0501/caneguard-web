import { useState } from "react";
import type { FormEvent } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { routes } from "../../app/routes";
import { ApiError } from "../../api/ApiError";
import { useAuth } from "../../auth/useAuth";
import { knownBarangays } from "../../domain/locationScope";
import { useListParams } from "../../hooks/useListParams";
import { accountsSortMemoryKey, farmerListSchema } from "../../pages/accountsUrlState";
import { changeFarmerAccount, farmerStatuses, listFarmerAccounts, resendFieldInvite } from "../../services/accountsAdmin.api";
import type { AccountCounts, FarmerAccount, FarmerFilters, FarmerStatus } from "../../services/accountsAdmin.api";
import { CaseMoreMenu } from "../reports/CaseMoreMenu";
import { Button } from "../ui/Button";
import { PasswordInput, SelectFilter } from "../ui/FormControls";
import { highlightMatch } from "../ui/highlightMatch";
import { Modal } from "../ui/Modal";
import { useToast } from "../ui/toastContext";
import { AccountsListFrame } from "./AccountsListFrame";

export function FarmerAccountsSection({ onCounts }: { onCounts?: (counts: AccountCounts) => void }) {
  const { user } = useAuth();
  const client = useQueryClient();
  const list = useListParams(farmerListSchema, { memoryKey: accountsSortMemoryKey("farmers") });
  const { q, sort, page, barangay, status } = list.params;
  const filters: FarmerFilters = { page, search: q, barangay: barangay ?? "", status: status ?? "", sort };
  const query = useQuery({ queryKey: ["accounts", user?.uuid, "farmers", filters], queryFn: ({ signal }) => listFarmerAccounts(filters, signal), retry: false, gcTime: 0, placeholderData: keepPreviousData });
  const chips = [
    ...(barangay ? [{ key: "barangay", label: `Barangay: ${barangay}` }] : []),
    ...(status ? [{ key: "status", label: `Status: ${farmerStatuses[status]}` }] : []),
  ];
  return <AccountsListFrame
    label="Farmer accounts" itemLabel="farmer accounts"
    search={list.search} onSearch={list.setSearch} sort={sort} onSort={value => list.setParams({ sort: value })} onCounts={onCounts} onClear={list.clearFilters} hasActiveFilters={list.hasActiveFilters}
    filters={<>
      <SelectFilter label="Home barangay" value={barangay ?? ""} onChange={event => list.setParams({ barangay: event.target.value || null })}>
        <option value="">All barangays</option>
        {knownBarangays.map(name => <option key={name} value={name}>{name}</option>)}
      </SelectFilter>
      <SelectFilter label="Account status" value={status ?? ""} onChange={event => list.setParams({ status: (event.target.value || null) as FarmerStatus | null })}>
        <option value="">All statuses</option>
        {Object.entries(farmerStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </SelectFilter>
    </>}
    chips={chips} onRemoveChip={key => list.setParams({ [key]: null })}
    query={query} columns={5} onPage={list.setPage}
    emptyTitle="No farmer accounts" emptyMessage="Farmer accounts you add will appear here.">
    {query.data ? <table className="report-table accounts-table">
      <caption className="sr-only">Farmer accounts</caption>
      <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Home barangay</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
      <tbody>{query.data.data.map(account => <FarmerRow key={account.uuid} account={account} search={q} onSaved={() => client.invalidateQueries({ queryKey: ["accounts"] })} />)}</tbody>
    </table> : null}
  </AccountsListFrame>;
}

function FarmerRow({ account, search, onSaved }: { account: FarmerAccount; search: string; onSaved: () => Promise<unknown> }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [resending, setResending] = useState(false);
  const id = `farmer-account-${account.uuid}`;
  const disabling = account.is_active;
  const verb = disabling ? "Disable" : "Re-enable";
  function openDialog() {
    setError("");
    setPassword("");
    setOpen(true);
  }
  function close() {
    if (pending) return;
    setOpen(false);
    setPassword("");
    setError("");
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await changeFarmerAccount(account.uuid, { is_active: !account.is_active, expected_access_version: account.access_version }, password);
      setOpen(false);
      toast.show({ message: `${account.name} ${disabling ? "disabled" : "re-enabled"}.` });
      await onSaved();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 422) {
        setError(failure.errors ? Object.values(failure.errors).flat().join(" ") : failure.message);
      } else if (failure instanceof ApiError && failure.status === 409) {
        setError("Account changed. Reload the list and review it before trying again.");
        await onSaved();
      } else {
        setOpen(false);
        toast.show({ message: "Change not confirmed. Reload the list and check the account before trying again." });
        await onSaved();
      }
    } finally {
      setPassword("");
      setPending(false);
    }
  }
  async function resend() {
    if (resending) return;
    setResending(true);
    try {
      const { invite_sent } = await resendFieldInvite(account.uuid);
      toast.show({ message: invite_sent ? "Set-password link sent." : "The set-password email could not be sent. If mail is unavailable, an operator can issue a set-password link by following the production runbook's fallback steps." });
    } catch (failure) {
      toast.show({ message: failure instanceof ApiError && failure.status === 429
        ? "Wait a minute before sending another set-password link."
        : failure instanceof ApiError && failure.status === 409
          ? "This account has no pending invite. Reload the list."
          : "The link was not confirmed sent. Check the account before trying again." });
    } finally {
      setResending(false);
    }
  }
  return <tr>
    <td data-label="Name">{highlightMatch(account.name, search)}</td>
    <td data-label="Email">{highlightMatch(account.email, search)}</td>
    <td data-label="Home barangay">{account.barangay ? highlightMatch(account.barangay, search) : "Not set"}</td>
    <td data-label="Status">{farmerStatuses[account.status]}</td>
    <td data-label="Action">
      <div className="accounts-row-actions">
        {account.status === "invite_pending" ? <Button disabled={resending} aria-label={`Resend set-password link to ${account.name}`} onClick={() => void resend()}>{resending ? "Sending…" : "Resend link"}</Button> : null}
        <CaseMoreMenu label="⋯" triggerAriaLabel={`More actions for ${account.name}`} listAriaLabel={`Actions for ${account.name}`}
          items={[
            { key: "history", label: "History", onSelect: () => navigate(routes.accountDetail(account.uuid)) },
            { key: "access", label: `${verb} account`, onSelect: openDialog },
          ]} />
      </div>
      <Modal id={id} title={`${verb} farmer account`} open={open} onClose={close} disabled={pending}>
        <form className="settings-form" onSubmit={submit}>
          <p><strong>{account.name}</strong> · {account.email}</p>
          <p>{disabling ? "This signs the farmer out of the phone and blocks sign-in until the account is re-enabled. Scans already on their phone stay there." : "This lets the farmer sign in on the phone again."}</p>
          {error ? <p id={`${id}-error`} role="alert">{error}</p> : null}
          <label className="settings-field"><span>Your current password</span>
            <PasswordInput autoComplete="current-password" value={password} required maxLength={255} disabled={pending} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined} onChange={event => setPassword(event.target.value)} />
          </label>
          <div className="accounts-actions">
            <Button type="button" variant="secondary" disabled={pending} onClick={close}>Cancel</Button>
            <Button type="submit" disabled={pending || !password}>{pending ? "Saving…" : `Confirm ${verb.toLowerCase()}`}</Button>
          </div>
        </form>
      </Modal>
    </td>
  </tr>;
}
