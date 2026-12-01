import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { axiosClient } from "../../api/axiosClient";
import { toApiError } from "../../api/ApiError";
import { Button } from "../../components/ui/Button";
import { env } from "../../config/env";
import {
  describeLeadHours,
  followUpReminderBounds,
  manilaDatePlusDays,
  reminderLeadError,
  reminderLeadHours,
  reminderSendTime,
  type FollowUpReminderUnit,
} from "../../domain/followUp";
import { formatCalendarDate } from "../../lib/formatters";

const url = "/api/v1/settings/follow-up-reminders";
const settingsKey = ["settings", "follow-up-reminders"] as const;

const settingsSchema = z.object({
  data: z.object({
    value: z.number().int(),
    unit: z.enum(["hours", "days"]),
    lead_hours: z.number().int(),
    is_default: z.boolean(),
    default_lead_hours: z.number().int(),
    min_lead_hours: z.number().int(),
    max_lead_hours: z.number().int(),
    reminder_time: z.string(),
    timezone: z.string(),
    can_manage: z.boolean(),
  }),
});
type Settings = z.infer<typeof settingsSchema>["data"];

const presets = [
  { hours: 6, label: "6 hours" },
  { hours: 12, label: "12 hours" },
  { hours: 24, label: "1 day" },
  { hours: 48, label: "2 days" },
  { hours: 72, label: "3 days" },
] as const;

function saveErrorMessage(error: unknown): string {
  const api = toApiError(error);
  if (api.status === 403) return "Only an Admin can change the reminder lead time.";
  if (api.status === 422) return Object.values(api.errors ?? {}).flat().join(" ") || "That lead time is not allowed. Use 1 to 168 hours.";
  return "The reminder lead time could not be saved. Check the connection and try again.";
}

function ReminderForm({ settings }: { settings: Settings }) {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState(String(settings.value));
  const [unit, setUnit] = useState<FollowUpReminderUnit>(settings.unit);
  const parsed = amount.trim() === "" ? Number.NaN : Number(amount);
  const validation = reminderLeadError(parsed, unit);
  const hours = validation ? null : reminderLeadHours(parsed, unit);
  const unchanged = hours === settings.lead_hours;
  const sampleDate = manilaDatePlusDays(14);

  const save = useMutation({
    retry: false,
    mutationFn: async () => {
      if (!navigator.onLine) throw new Error("An online connection is required.");
      return settingsSchema.parse((await axiosClient.put(url, { value: parsed, unit })).data).data;
    },
    onSuccess: (next) => queryClient.setQueryData(settingsKey, { data: next }),
  });

  const choosePreset = (presetHours: number) => {
    if (presetHours % 24 === 0) { setAmount(String(presetHours / 24)); setUnit("days"); } else { setAmount(String(presetHours)); setUnit("hours"); }
    save.reset();
  };

  return (
    <form
      className="settings-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!validation && !save.isPending) save.mutate();
      }}
    >
      <fieldset className="settings-presets">
        <legend>Quick presets</legend>
        <div className="settings-presets__buttons">
          {presets.map((preset) => (
            <button
              key={preset.hours}
              type="button"
              className="follow-up-preset"
              aria-pressed={hours === preset.hours}
              onClick={() => choosePreset(preset.hours)}
            >
              {preset.label}{preset.hours === settings.default_lead_hours ? " (Default)" : ""}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="settings-field-row">
        <label className="settings-field">
          <span>Custom lead time ({followUpReminderBounds.minHours}–{followUpReminderBounds.maxHours} hours)</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={unit === "days" ? 7 : 168}
            step={1}
            value={amount}
            aria-invalid={Boolean(validation)}
            aria-describedby={validation ? "follow-up-lead-error" : undefined}
            onChange={(event) => { setAmount(event.target.value); save.reset(); }}
          />
        </label>
        <fieldset className="settings-field">
          <legend>Unit</legend>
          <div className="settings-presets__buttons">
            {(["days", "hours"] as const).map((option) => (
              <label key={option} className="report-builder__check">
                <input type="radio" name="follow-up-lead-unit" checked={unit === option} onChange={() => { setUnit(option); save.reset(); }} />
                <span>{option === "days" ? "Days" : "Hours"}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      {validation ? <p id="follow-up-lead-error" className="form-error" role="alert">{validation}</p> : null}

      <p className="settings-preview" aria-live="polite" data-testid="follow-up-preview">
        <strong>Preview</strong>{" "}
        {hours === null
          ? "Enter a valid lead time to see when the reminder goes out."
          : <>For a follow-up visit due {formatCalendarDate(sampleDate)}, the reminder goes out on {reminderSendTime(sampleDate, hours)} (Asia/Manila).</>}
      </p>
      <p className="settings-card__description">
        Applies to open follow-up visits across the district. A reminder that was already sent is not sent again. Every change is recorded in the security audit log.
      </p>

      <div className="settings-form__actions">
        <Button type="button" variant="secondary" disabled={save.isPending} onClick={() => choosePreset(settings.default_lead_hours)}>
          Reset to 1 day
        </Button>
        <Button type="submit" disabled={Boolean(validation) || unchanged || save.isPending}>
          {save.isPending ? "Saving..." : "Save lead time"}
        </Button>
      </div>
      {save.isSuccess ? <p role="status">Saved. Inspectors are reminded {describeLeadHours(save.data.lead_hours)} before the check-back date.</p> : null}
      {save.isError ? <p role="alert" className="form-error">{saveErrorMessage(save.error)}</p> : null}
    </form>
  );
}

export function FollowUpReminderSettings() {
  const query = useQuery({
    queryKey: settingsKey,
    retry: false,
    enabled: env.dataSource === "api",
    queryFn: async ({ signal }) => settingsSchema.parse((await axiosClient.get(url, { signal })).data),
  });
  if (env.dataSource !== "api") return null;
  const settings = query.data?.data;

  return (
    <section className="settings-card settings-card--wide" aria-labelledby="follow-up-settings-heading">
      <div className="section-heading"><h2 id="follow-up-settings-heading">Follow-up reminder timing</h2></div>
      <p className="settings-card__description">
        How far ahead of the check-back date CaneGuard reminds the assigned inspector to revisit and see whether the advice worked. Reminders go out at 8:00 AM Asia/Manila minus this lead time.
      </p>
      {query.isLoading ? <p role="status">Loading reminder timing...</p> : null}
      {query.isError ? (
        <p role="alert" className="form-error">
          {toApiError(query.error).status === 403
            ? "Only an Admin can view the reminder lead time."
            : "The reminder lead time could not be loaded. Try again when online."}
          {" "}<Button type="button" variant="secondary" onClick={() => void query.refetch()}>Retry</Button>
        </p>
      ) : null}
      {settings ? (
        <>
          <p>Current lead time: <strong>{describeLeadHours(settings.lead_hours)}</strong>{settings.is_default ? " (Default)" : ""}</p>
          {settings.can_manage
            ? <ReminderForm settings={settings} />
            : <p role="status">Only an Admin can change this.</p>}
        </>
      ) : null}
    </section>
  );
}
