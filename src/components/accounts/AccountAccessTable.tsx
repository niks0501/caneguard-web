import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { routes } from "../../app/routes";
import { useAuth } from "../../auth/useAuth";
import { ApiError } from "../../api/ApiError";
import { resendFieldInvite, roleLabels } from "../../services/accountsAdmin.api";
import type { Account } from "../../services/accountsAdmin.api";
import { CaseMoreMenu } from "../reports/CaseMoreMenu";
import { Button } from "../ui/Button";
import { highlightMatch } from "../ui/highlightMatch";
import { useToast } from "../ui/toastContext";
import { EditAccessDialog } from "./EditAccessDialog";

export function AccountAccessTable({ accounts, search, onSaved }: { accounts: Account[]; search: string; onSaved: () => Promise<unknown> }) {
  return <>
    <p className="accounts-table__note">
      A role change signs the person out; a disabled account needs a fresh sign-in
      after it is re-enabled.
    </p>
    <table className="report-table accounts-table">
      <caption className="sr-only">Web user access</caption>
      <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
      <tbody>{accounts.map(account => <AccountRow key={account.uuid} account={account} search={search} onSaved={onSaved} />)}</tbody>
    </table>
  </>;
}

function AccountRow({ account, search, onSaved }: { account: Account; search: string; onSaved: () => Promise<unknown> }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [resending, setResending] = useState(false);
  const ownAccount = user?.uuid === account.uuid;
  const invitePending = account.is_active && account.invite_pending === true;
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
    <td data-label="Name"><Link className="accounts-open" to={routes.accountDetail(account.uuid)}>{highlightMatch(account.name, search)}</Link></td>
    <td data-label="Email">{highlightMatch(account.email, search)}</td>
    <td data-label="Role">{roleLabels[account.role]}</td>
    <td data-label="Status">{!account.is_active ? "Disabled" : invitePending ? "Invite pending" : "Active"}</td>
    <td data-label="Action">
      <div className="accounts-row-actions">
        {invitePending
          ? <Button disabled={resending} aria-label={`Resend set-password link to ${account.name}`} onClick={() => void resend()}>{resending ? "Sending…" : "Resend link"}</Button>
          : null}
        <Button disabled={ownAccount} aria-label={`Edit access for ${account.name}`} onClick={() => setEditing(true)}>Edit access</Button>
        <CaseMoreMenu label="⋯" triggerAriaLabel={`More actions for ${account.name}`} listAriaLabel={`Actions for ${account.name}`}
          items={[{ key: "history", label: "History", onSelect: () => navigate(routes.accountDetail(account.uuid)) }]} />
      </div>
      {editing ? <EditAccessDialog account={account} onClose={() => setEditing(false)} onSaved={onSaved} /> : null}
    </td>
  </tr>;
}
