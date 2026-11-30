import { useEffect, useId, useRef, useState } from "react";
import { categoryLabels } from "../../domain/notificationPresentation";
import type { NotificationCategory } from "../../domain/notificationPresentation";
import { to12Hour } from "../../domain/notificationPreferences.types";
import type { NotificationPreferencesPatch } from "../../domain/notificationPreferences.types";
import {
  useNotificationPreferences,
  useUpdateNotificationPreferences,
} from "../../hooks/useNotificationPreferences";
import { Modal } from "../ui/Modal";
import { Toast } from "../ui/Toast";

const CATEGORIES: NotificationCategory[] = ["action_needed", "advisory", "update", "reminder"];

const categoryHints: Record<NotificationCategory, string> = {
  action_needed: "Something is waiting on you.",
  advisory: "Office guidance for a case.",
  update: "A case or visit changed.",
  reminder: "Scheduled reminders.",
};

function Switch({
  label,
  checked,
  disabled = false,
  describedBy,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  describedBy?: string;
  onChange?: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      className="pref-switch"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
    >
      <span className="pref-switch__thumb" aria-hidden="true" />
    </button>
  );
}

/** Edits a draft and saves once, when the field loses focus, so typing never fires a save per keystroke. */
function TimeField({
  label,
  value,
  disabled,
  onCommit,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onCommit: (next: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  // Follow the server's value when it changes (a rollback or a saved answer).
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }

  return (
    <label>
      <span>{label}</span>
      <input
        type="time"
        value={draft}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft !== value) onCommit(draft);
          if (draft === "") setDraft(value);
        }}
      />
    </label>
  );
}

export function NotificationPreferencesDialog({
  open,
  onClose,
  initialCategory,
}: {
  open: boolean;
  onClose: () => void;
  /** Highlights this category's row and moves focus to its first control. */
  initialCategory?: NotificationCategory;
}) {
  const query = useNotificationPreferences(open);
  const update = useUpdateNotificationPreferences();
  const [toast, setToast] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [timeError, setTimeError] = useState<string | null>(null);
  const noteId = useId();
  const preferences = query.data;
  const tableRef = useRef<HTMLTableElement>(null);
  const focusedInitial = useRef(false);

  // The rows exist only once the settings load, so focus the category then (once).
  const loaded = Boolean(preferences);
  useEffect(() => {
    if (!open || !loaded || !initialCategory || focusedInitial.current) return;
    const row = tableRef.current?.querySelector<HTMLElement>(`[data-category="${initialCategory}"]`);
    const control = row?.querySelector<HTMLElement>("button:not([disabled])");
    if (!control) return;
    focusedInitial.current = true;
    control.focus();
  }, [open, loaded, initialCategory]);

  const save = (patch: NotificationPreferencesPatch, confirmation: string) => {
    setFailure(null);
    update.mutate(patch, {
      onSuccess: () => setToast(confirmation),
      onError: () => setFailure("That change could not be saved and was undone. Try again."),
    });
  };

  const saveTime = (key: "start" | "end", value: string) => {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
      setTimeError("Enter a valid time.");
      return;
    }
    setTimeError(null);
    save({ quietHours: { [key]: value } }, "Quiet hours saved");
  };

  return (
    <>
      <Modal
        id="notification-preferences"
        title="Notification settings"
        description="Choose what reaches you outside CaneGuard."
        open={open}
        onClose={onClose}
        className="pref-dialog"
      >
        <p className="pref-note" id={noteId}>
          Push notifications go to the CaneGuard phone app. Office accounts do not use the phone
          app, so push has no effect for you; your notifications always appear here.
        </p>

        {query.isPending ? <p role="status">Loading settings...</p> : null}
        {query.isError ? (
          <p role="alert" className="pref-error">
            Settings could not be loaded.{" "}
            <button type="button" className="pref-link" onClick={() => void query.refetch()}>
              Try again
            </button>
          </p>
        ) : null}
        {failure ? (
          <p role="alert" className="pref-error">
            {failure}
          </p>
        ) : null}

        {preferences ? (
          <>
            <table className="pref-table" ref={tableRef}>
              <caption className="sr-only">Delivery by notification category</caption>
              <thead>
                <tr>
                  <th scope="col">Category</th>
                  <th scope="col">In the app</th>
                  <th scope="col">Push</th>
                </tr>
              </thead>
              <tbody>
                {CATEGORIES.map((category) => {
                  const label = categoryLabels[category];
                  return (
                    <tr
                      key={category}
                      data-category={category}
                      className={category === initialCategory ? "pref-table__row--focus" : undefined}
                    >
                      <th scope="row">
                        <span className="pref-table__name">{label}</span>
                        <span className="pref-table__hint">{categoryHints[category]}</span>
                      </th>
                      <td data-label="In the app">
                        <div className="pref-cell">
                          <Switch label={`${label} in the app`} checked disabled />
                          <span className="pref-cell__text">Always on</span>
                        </div>
                      </td>
                      <td data-label="Push">
                        <div className="pref-cell">
                          <Switch
                            label={`${label} push`}
                            describedBy={noteId}
                            checked={preferences.categories[category].push}
                            onChange={(next) =>
                              save(
                                { categories: { [category]: { push: next } } },
                                `${label} push ${next ? "on" : "off"}`,
                              )
                            }
                          />
                          <span className="pref-cell__text">
                            {preferences.categories[category].push ? "On" : "Off"}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <fieldset className="pref-quiet">
              <legend>Quiet hours</legend>
              <div className="pref-cell">
                <Switch
                  label="Quiet hours"
                  checked={preferences.quietHours.enabled}
                  onChange={(next) =>
                    save(
                      { quietHours: { enabled: next } },
                      next ? "Quiet hours on" : "Quiet hours off",
                    )
                  }
                />
                <span className="pref-cell__text">
                  {preferences.quietHours.enabled ? "On" : "Off"}
                </span>
              </div>
              <p className="pref-table__hint">
                Pushes are held until quiet hours end, then sent together. Times are{" "}
                {preferences.quietHours.timezone === "Asia/Manila"
                  ? "Manila time"
                  : preferences.quietHours.timezone}
                .
                {preferences.quietHours.enabled
                  ? ` Currently ${to12Hour(preferences.quietHours.start)} to ${to12Hour(preferences.quietHours.end)}.`
                  : ""}
              </p>
              <div className="pref-times">
                <TimeField
                  label="From"
                  value={preferences.quietHours.start}
                  disabled={!preferences.quietHours.enabled}
                  onCommit={(next) => saveTime("start", next)}
                />
                <TimeField
                  label="Until"
                  value={preferences.quietHours.end}
                  disabled={!preferences.quietHours.enabled}
                  onCommit={(next) => saveTime("end", next)}
                />
              </div>
              {timeError ? (
                <p role="alert" className="pref-error">
                  {timeError}
                </p>
              ) : null}
            </fieldset>
          </>
        ) : null}
      </Modal>
      {toast ? <Toast message={toast} onDismiss={() => setToast(null)} autoDismissMs={4000} /> : null}
    </>
  );
}
