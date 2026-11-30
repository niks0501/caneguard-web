import { useState } from "react";
import type { FormEvent } from "react";
import { ApiError } from "../../api/ApiError";
import { changeAccount, roleLabels } from "../../services/accountsAdmin.api";
import type { Account } from "../../services/accountsAdmin.api";
import { Button } from "../ui/Button";
import { confirmDiscardUnsavedChanges } from "../ui/confirmDiscard";
import { PasswordInput, SelectFilter } from "../ui/FormControls";
import { Modal } from "../ui/Modal";
import { useToast } from "../ui/toastContext";
import { useUnsavedWorkGuard } from "../ui/unsavedWorkContext";

/**
 * Role and status for one web user, with the step-up password. It replaces the
 * inline selects, so no unsaved edit is ever left sitting in a table row.
 * Mount it only while open: each open starts from the account as it is now.
 * Closing with a changed role or status asks first (Cancel, Escape, backdrop
 * and the browser's Back button); a 409 or 422 stays here with `role="alert"`.
 */
export function EditAccessDialog({ account, onClose, onSaved }: { account: Account; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const toast = useToast();
  const [role, setRole] = useState(account.role);
  const [active, setActive] = useState(account.is_active);
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const id = `edit-access-${account.uuid}`;
  const changed = role !== account.role || active !== account.is_active;
  // Back and in-app navigation: one shared Stay / Discard prompt while a change is unsaved.
  useUnsavedWorkGuard(changed && !pending);

  function cancel() {
    if (pending || !confirmDiscardUnsavedChanges(changed)) return;
    onClose();
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending || !changed) return;
    setPending(true);
    setError("");
    try {
      await changeAccount(account.uuid, { role, is_active: active, expected_access_version: account.access_version }, password);
      toast.show({ message: `Changes saved for ${account.name}.` });
      onClose();
      await onSaved();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 422) {
        setError(failure.errors ? Object.values(failure.errors).flat().join(" ") : failure.message);
      } else if (failure instanceof ApiError && failure.status === 409) {
        setError("Account changed. Review the refreshed details before saving again.");
        await onSaved();
      } else {
        toast.show({ message: "Save not confirmed. Refresh the account and check its history before trying again." });
        onClose();
        await onSaved();
      }
    } finally {
      setPassword("");
      setPending(false);
    }
  }
  return <Modal id={id} title="Edit access" open onClose={onClose} isDirty={changed} disabled={pending}>
    <form className="settings-form" onSubmit={submit}>
      <p><strong>{account.name}</strong> · {account.email}</p>
      <SelectFilter label="Role" value={role} disabled={pending} onChange={event => setRole(event.target.value as Account["role"])}>
        <option value="reviewer">Reviewer</option><option value="admin">Admin</option>
      </SelectFilter>
      <SelectFilter label="Status" value={active ? "active" : "disabled"} disabled={pending} onChange={event => setActive(event.target.value === "active")}>
        <option value="active">Active</option><option value="disabled">Disabled</option>
      </SelectFilter>
      {changed ? <p>{roleLabels[account.role]} → {roleLabels[role]} · {account.is_active ? "Active" : "Disabled"} → {active ? "Active" : "Disabled"}</p> : null}
      <p>
        This account will be signed out. A role change ends the current session, and a
        disabled account needs a fresh login after it is re-enabled.
      </p>
      {error ? <p id={`${id}-error`} role="alert">{error}</p> : null}
      <label className="settings-field"><span>Your current password</span>
        <PasswordInput autoComplete="current-password" value={password} required maxLength={255} disabled={pending} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined} onChange={event => setPassword(event.target.value)} />
      </label>
      <div className="accounts-actions">
        <Button type="button" variant="secondary" disabled={pending} onClick={cancel}>Cancel</Button>
        <Button type="submit" disabled={pending || !changed || !password}>{pending ? "Saving…" : "Save access"}</Button>
      </div>
    </form>
  </Modal>;
}
