import { useState } from "react";
import type { FormEvent } from "react";
import { ApiError } from "../../api/ApiError";
import { revokeInspectorMobile } from "../../services/accountsAdmin.api";
import { Button } from "../ui/Button";
import { PasswordInput } from "../ui/FormControls";
import { Modal } from "../ui/Modal";
import { useToast } from "../ui/toastContext";

/**
 * Ends an inspector's phone session on purpose. Disabling an inspector leaves
 * the phone signed in (its uploads are refused instead), so this is the one
 * place an administrator signs the phone out.
 */
export function InspectorPhoneSignOut({ uuid, name }: { uuid: string; name: string }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const id = `inspector-signout-${uuid}`;

  function close() {
    if (pending) return;
    setOpen(false);
    setPassword("");
    setError("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending || !password) return;
    setPending(true);
    setError("");
    try {
      const { revoked } = await revokeInspectorMobile(uuid, password);
      setOpen(false);
      toast.show({ message: revoked > 0 ? `${name}'s phone was signed out.` : `${name} had no phone signed in.` });
    } catch (failure) {
      setError(failure instanceof ApiError && failure.status === 422
        ? (failure.errors ? Object.values(failure.errors).flat().join(" ") : failure.message)
        : "The phone sign-out was not confirmed. Check and try again.");
    } finally {
      setPassword("");
      setPending(false);
    }
  }

  return <section className="accounts-phone-signout" aria-labelledby={`${id}-heading`}>
    <h2 id={`${id}-heading`}>Phone sign-in</h2>
    <p>Sign this inspector out of the CaneGuard phone app. They must sign in again before uploading.</p>
    <Button type="button" variant="secondary" onClick={() => { setError(""); setOpen(true); }}>Sign out phone</Button>
    <Modal id={id} title="Sign out phone" open={open} onClose={close} disabled={pending}>
      <form className="settings-form" onSubmit={submit}>
        <p><strong>{name}</strong></p>
        {error ? <p id={`${id}-error`} role="alert">{error}</p> : null}
        <label className="settings-field"><span>Your current password</span>
          <PasswordInput autoComplete="current-password" value={password} required maxLength={255} disabled={pending}
            aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined} onChange={event => setPassword(event.target.value)} />
        </label>
        <div className="accounts-actions">
          <Button type="button" variant="secondary" disabled={pending} onClick={close}>Cancel</Button>
          <Button type="submit" disabled={pending || !password}>{pending ? "Signing out…" : "Confirm sign out"}</Button>
        </div>
      </form>
    </Modal>
  </section>;
}
