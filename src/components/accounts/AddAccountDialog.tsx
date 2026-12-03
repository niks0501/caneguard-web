import { useState } from "react";
import type { FormEvent } from "react";
import { ApiError } from "../../api/ApiError";
import { createAccount, newAccountRoles } from "../../services/accountsAdmin.api";
import type { NewAccountRole } from "../../services/accountsAdmin.api";
import { knownBarangays } from "../../domain/locationScope";
import { Button } from "../ui/Button";
import { PasswordInput } from "../ui/FormControls";
import { Modal } from "../ui/Modal";
import { confirmDiscardUnsavedChanges } from "../ui/confirmDiscard";
import { useUnsavedWorkGuard } from "../ui/unsavedWorkContext";

const emptyForm = { name: "", email: "", role: "reviewer" as NewAccountRole, password: "", barangay: "" };
const nextSteps: Record<NewAccountRole, string> = {
  farmer: "Next steps: 1. They set a password from their set-password link, on their phone. 2. They sign in on CaneGuard Mobile to scan sugarcane. They cannot use the web workspace or file official reports.",
  field_reporter: "Next steps: 1. They set a password from their set-password link. 2. They sign in on the phone. They are added to the pilot district automatically.",
  reviewer: "Next step: Tell them to sign in at the web sign-in page, then use the web workspace.",
  admin: "Next step: Tell them to sign in at the web sign-in page, then use the web workspace.",
};
const inviteFallback = "If mail is unavailable, an operator can issue a set-password link by following the production runbook's fallback steps.";

export function AddAccountDialog({ onCreated }: { onCreated: (notice: string) => Promise<void> | void }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const id = "add-account";
  const update = (patch: Partial<typeof emptyForm>) => setForm(current => ({ ...current, ...patch }));
  // Typed details are unsaved work: Cancel, Escape and in-app navigation ask before dropping them.
  const dirty = open && !pending && (form.name !== "" || form.email !== "" || form.role !== emptyForm.role || form.barangay !== "");
  useUnsavedWorkGuard(dirty);
  function close() {
    if (pending) return;
    setOpen(false);
    setForm(emptyForm);
    setError("");
  }
  function cancel() {
    if (confirmDiscardUnsavedChanges(dirty)) close();
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const { name, email, role, password, barangay } = form;
      const created = await createAccount({ name: name.trim(), email: email.trim(), role, ...(role === "farmer" && barangay ? { barangay } : {}) }, password);
      setOpen(false);
      setForm(emptyForm);
      const inviteNotice = created.invite_sent
        ? `Account created for ${created.data.name}. A set-password link was emailed.`
        : `Account created for ${created.data.name}, but the set-password email could not be sent. ${inviteFallback}`;
      await onCreated(`${inviteNotice} ${nextSteps[created.data.role]}`);
    } catch (failure) {
      setError(failure instanceof ApiError && failure.status === 422
        ? (failure.errors ? Object.values(failure.errors).flat().join(" ") : failure.message)
        : "Account creation not confirmed. Search for the email before trying again.");
      update({ password: "" });
    } finally {
      setPending(false);
    }
  }
  return <>
    <Button onClick={() => setOpen(true)}>Add account</Button>
    <Modal id={id} title="Add account" open={open} onClose={close} isDirty={dirty} disabled={pending}>
      <form className="settings-form" onSubmit={submit}>
        {error ? <p id={`${id}-error`} role="alert">{error}</p> : null}
        <label className="settings-field"><span>Full name</span>
          <input type="text" autoComplete="off" value={form.name} required maxLength={255} disabled={pending} onChange={event => update({ name: event.target.value })} />
        </label>
        <label className="settings-field"><span>{form.role === "farmer" ? "Email" : "Work email"}</span>
          <input type="email" autoComplete="off" value={form.email} required maxLength={255} disabled={pending} onChange={event => update({ email: event.target.value })} />
        </label>
        <label className="settings-field"><span>Role</span>
          <select value={form.role} disabled={pending} onChange={event => update({ role: event.target.value as NewAccountRole })}>
            {Object.entries(newAccountRoles).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {form.role === "farmer" ? <>
          <label className="settings-field"><span>Home barangay (optional)</span>
            <select value={form.barangay} disabled={pending} onChange={event => update({ barangay: event.target.value })}>
              <option value="">Not set</option>
              {knownBarangays.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <p className="settings-field-hint">The farmer can change this later in the app.</p>
        </> : null}
        <label className="settings-field"><span>Your current password</span>
          <PasswordInput autoComplete="current-password" value={form.password} required maxLength={255} disabled={pending} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined} onChange={event => update({ password: event.target.value })} />
        </label>
        <div className="accounts-actions">
          <Button type="button" variant="secondary" disabled={pending} onClick={cancel}>Cancel</Button>
          <Button type="submit" disabled={pending || !form.name.trim() || !form.email.trim() || !form.password}>{pending ? "Creating…" : "Create account"}</Button>
        </div>
      </form>
    </Modal>
  </>;
}
