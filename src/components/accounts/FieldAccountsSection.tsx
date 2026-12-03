import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { routes } from "../../app/routes";
import { ApiError } from "../../api/ApiError";
import { useAuth } from "../../auth/useAuth";
import { useListParams } from "../../hooks/useListParams";
import { accountsSortMemoryKey, fieldListSchema } from "../../pages/accountsUrlState";
import { changeFieldAccess, listFieldAccounts, resendFieldInvite } from "../../services/accountsAdmin.api";
import type { AccountCounts, FieldAccount } from "../../services/accountsAdmin.api";
import { CaseMoreMenu } from "../reports/CaseMoreMenu";
import type { CaseMoreMenuItem } from "../reports/CaseMoreMenu";
import { Button } from "../ui/Button";
import { PasswordInput } from "../ui/FormControls";
import { highlightMatch } from "../ui/highlightMatch";
import { Modal } from "../ui/Modal";
import { useToast } from "../ui/toastContext";
import { AccountsListFrame } from "./AccountsListFrame";

export function FieldAccountsSection({ onCounts }: { onCounts?: (counts: AccountCounts) => void }) {
  const { user } = useAuth();
  const client = useQueryClient();
  const list = useListParams(fieldListSchema, { memoryKey: accountsSortMemoryKey("field") });
  const { q, sort, page } = list.params;
  const filters = { page, search: q, sort };
  const query = useQuery({ queryKey: ["accounts", user?.uuid, "field", filters], queryFn: ({ signal }) => listFieldAccounts(filters, signal), retry: false, gcTime: 0, placeholderData: keepPreviousData });
  return <AccountsListFrame
    label="Field accounts" itemLabel="field accounts"
    search={list.search} onSearch={list.setSearch} sort={sort} onSort={value => list.setParams({ sort: value })} onCounts={onCounts} onClear={list.clearFilters} hasActiveFilters={list.hasActiveFilters}
    query={query} columns={4} onPage={list.setPage}
    emptyTitle="No field accounts" emptyMessage="Field accounts you add will appear here.">
    {query.data ? <table className="report-table accounts-table">
      <caption className="sr-only">Field accounts</caption>
      <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
      <tbody>{query.data.data.map(account => <FieldRow key={account.uuid} account={account} search={q} onSaved={() => client.invalidateQueries({ queryKey: ["accounts"] })} />)}</tbody>
    </table> : null}
  </AccountsListFrame>;
}

const fieldActions = {
  admit: { verb: "Admit", done: "admitted", effect: "This admits the account to the area. The person signs in again." },
  revoke: { verb: "Disable", done: "disabled", effect: "This ends the account's area membership and signs the phone out." },
  restore: { verb: "Re-enable", done: "re-enabled", effect: "This restores the account's area membership. The person signs in again. An account that never finished its invite then shows Resend link." },
} as const;

function FieldRow({ account, search, onSaved }: { account: FieldAccount; search: string; onSaved: () => Promise<unknown> }) {
  const toast = useToast();
  const navigate = useNavigate();
  const action = (["admit", "revoke", "restore"] as const).find(candidate => account.allowed_actions.includes(candidate));
  const { verb, done, effect } = fieldActions[action ?? "restore"];
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [reference, setReference] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const key = useRef("");
  const id = `field-account-${account.uuid}`;
  function openDialog() {
    setError("");
    setPassword("");
    setReference("");
    setOpen(true);
  }
  function close() {
    if (pending) return;
    setOpen(false);
    setPassword("");
    setReference("");
    setError("");
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending || !action) return;
    setPending(true);
    setError("");
    key.current ||= crypto.randomUUID();
    try {
      await changeFieldAccess(account.uuid, { operation: action, role: account.role, expected_access_version: account.access_version, office_reference: reference, idempotency_key: key.current }, password);
      key.current = "";
      setOpen(false);
      toast.show({ message: `${account.name} ${done}.` });
      await onSaved();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 422) {
        key.current = "";
        setError(failure.errors ? Object.values(failure.errors).flat().join(" ") : failure.message);
      } else if (failure instanceof ApiError && failure.status === 409) {
        key.current = "";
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
  const invitePending = account.invite_pending && account.is_active;
  const [resending, setResending] = useState(false);
  async function resend() {
    if (resending) return;
    setResending(true);
    try {
      const { invite_sent } = await resendFieldInvite(account.uuid);
      toast.show({ message: invite_sent ? "Set-password link sent." : `The set-password email could not be sent. If mail is unavailable, an operator can issue a set-password link by following the production runbook's fallback steps.` });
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
  const items: CaseMoreMenuItem[] = [{ key: "history", label: "History", onSelect: () => navigate(routes.accountDetail(account.uuid)) }];
  if (action && action !== "admit") items.push({ key: "access", label: `${verb} account`, onSelect: openDialog });
  return <tr>
    <td data-label="Name">{highlightMatch(account.name, search)}</td>
    <td data-label="Email">{highlightMatch(account.email, search)}</td>
    <td data-label="Status">{!account.is_active ? (account.email_verified === false ? "Disabled. Invite not completed." : "Disabled") : invitePending ? "Invite pending" : account.email_verified === false ? "Email unverified. Use Forgot Password." : account.membership_state === "not_issued" ? "Not admitted" : "Active"}</td>
    <td data-label="Action">
      <div className="accounts-row-actions">
        {invitePending
          ? <Button disabled={resending} aria-label={`Resend set-password link to ${account.name}`} onClick={() => void resend()}>{resending ? "Sending…" : "Resend link"}</Button>
          : action === "admit"
            ? <Button disabled={pending} aria-label={`Admit ${account.name}`} onClick={openDialog}>Admit</Button>
            : null}
        <CaseMoreMenu label="⋯" triggerAriaLabel={`More actions for ${account.name}`} listAriaLabel={`Actions for ${account.name}`} items={items} />
        {action ? null : <span>{account.denial_reasons.join(" ")}</span>}
      </div>
      {action ? <Modal id={id} title={`${verb} field account`} open={open} onClose={close} disabled={pending}>
        <form className="settings-form" onSubmit={submit}>
          <p><strong>{account.name}</strong> · {account.email}</p>
          <p>{effect}</p>
          {error ? <p id={`${id}-error`} role="alert">{error}</p> : null}
          <label className="settings-field"><span>Office reference</span>
            <input type="text" value={reference} required maxLength={160} disabled={pending} placeholder="e.g. SRA-2026-114" aria-describedby={`${id}-reference-hint`} onChange={event => setReference(event.target.value)} />
          </label>
          <p className="settings-field-hint" id={`${id}-reference-hint`}>Memo or ticket number for the audit record.</p>
          <label className="settings-field"><span>Your current password</span>
            <PasswordInput autoComplete="current-password" value={password} required maxLength={255} disabled={pending} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined} onChange={event => setPassword(event.target.value)} />
          </label>
          <div className="accounts-actions">
            <Button type="button" variant="secondary" disabled={pending} onClick={close}>Cancel</Button>
            <Button type="submit" disabled={pending || !password || !reference.trim()}>{pending ? "Saving…" : `Confirm ${verb.toLowerCase()}`}</Button>
          </div>
        </form>
      </Modal> : null}
    </td>
  </tr>;
}
