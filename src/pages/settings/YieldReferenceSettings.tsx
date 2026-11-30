import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { axiosClient } from "../../api/axiosClient";
import { env } from "../../config/env";
import { Button } from "../../components/ui/Button";
import { formatDateTime } from "../../lib/formatters";
import { formatPesoRange, formatPesos, formatTruckloads } from "../../lib/caneFormat";
import {
  sourceKindLabels,
  yieldReferenceSchema,
  type HistoryEntry,
  type ReferenceItem,
  type YieldReference,
} from "../../domain/yieldReference";
import { LocalEvidencePanel } from "./LocalEvidencePanel";
import { YieldReferenceEditDialog, type YieldReferenceInput, type YieldReferencePrefill } from "./YieldReferenceEditDialog";

const url = "/api/v1/settings/yield-reference";
const yieldReferenceKey = ["settings", "yield-reference"] as const;

const plain = (n: number) => n.toLocaleString("en-PH", { maximumFractionDigits: 2 });
const pesoExact = (n: number) => `₱${plain(n)}`;

function valueText(item: ReferenceItem): string {
  if (item.value === null) return "Not set";
  if (item.key === "truck_payment_php") return `${pesoExact(item.value)} – ${pesoExact(item.value_high ?? item.value)}`;
  if (item.key === "production_cost_php_per_ha") return `${pesoExact(item.value)} /ha`;
  return `${plain(item.value)} ${item.unit}`;
}

function amountText(unit: string, amount: { value: number; value_high: number | null } | null): string {
  if (!amount) return "new";
  const peso = unit.startsWith("PHP");
  const one = (n: number) => (peso ? pesoExact(n) : plain(n));
  const text = amount.value_high === null ? one(amount.value) : `${one(amount.value)} – ${one(amount.value_high)}`;
  return peso ? text : `${text} ${unit}`;
}

function subline(item: ReferenceItem, reference: YieldReference): string | null {
  const d = reference.derived;
  if (item.key === "truckload_t" && d.truckloads_per_ha !== null) return formatTruckloads(d.truckloads_per_ha).replace("truckloads", "truckloads per ha");
  if (item.key === "truck_payment_php" && d.rate_per_tonne_low !== null && d.rate_per_tonne_high !== null) {
    return `= ${formatPesos(d.rate_per_tonne_low)} – ${formatPesos(d.rate_per_tonne_high)} per t`;
  }
  return null;
}

function HistoryRow({ entry }: { entry: HistoryEntry }) {
  return (
    <li className="yield-ref__history-row">
      <div>
        <strong>{entry.label}</strong>
        <span> · set v{entry.set_version}</span>
      </div>
      <div>{entry.from ? `${amountText(entry.unit, entry.from)} → ${amountText(entry.unit, entry.to)}` : `Set to ${amountText(entry.unit, entry.to)}`}</div>
      <div className="yield-ref__history-meta">
        {entry.recorded_by ? `${entry.recorded_by} · ` : "Seeded by the system · "}
        {formatDateTime(entry.recorded_at)}
      </div>
      <div className="yield-ref__history-cite">{entry.citation}</div>
    </li>
  );
}

export function YieldReferenceSettings() {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<ReferenceItem | null>(null);
  const [prefill, setPrefill] = useState<YieldReferencePrefill | undefined>(undefined);
  const query = useQuery({
    queryKey: yieldReferenceKey,
    retry: false,
    enabled: env.dataSource === "api",
    queryFn: async ({ signal }) => yieldReferenceSchema.parse((await axiosClient.get(url, { signal })).data).data,
  });
  const save = useMutation({
    retry: false,
    mutationFn: async (input: YieldReferenceInput) => {
      if (!navigator.onLine) throw new Error("An online connection is required.");
      return yieldReferenceSchema.parse((await axiosClient.post(url, input)).data).data;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(yieldReferenceKey, data);
      setEditing(null);
      setPrefill(undefined);
    },
  });

  if (env.dataSource !== "api") return null;
  const reference = query.data;

  return (
    <section className="settings-card settings-card--wide yield-ref" aria-labelledby="yield-ref-heading">
      <div className="section-heading">
        <h2 id="yield-ref-heading">Yield reference values</h2>
        {reference ? <span className="yield-ref__badge">Set v{reference.version}</span> : null}
      </div>
      <p className="settings-card__description">
        Used to estimate cane and value on measured fields. Each change keeps a history, and sealed weekly reports keep the values they were built with.
        {reference?.recorded_at ? ` Updated ${formatDateTime(reference.recorded_at)}.` : ""}
      </p>
      {query.isLoading ? <p role="status">Loading reference values...</p> : null}
      {query.isError ? <p role="alert">The reference values could not be loaded. Try again when online.</p> : null}
      {reference && reference.missing_keys.length > 0 ? (
        <p role="alert" className="yield-ref__warning">
          Estimates are off until these are set: {reference.missing_keys.join(", ")}.
        </p>
      ) : null}
      {save.isSuccess && !editing ? <p role="status">Reference values saved as a new set.</p> : null}

      {reference ? (
        <>
          <ul className="yield-ref__list" aria-label="Reference values">
            {reference.items.map((item) => {
              const sub = subline(item, reference);
              return (
                <li key={item.key} className="yield-ref__row">
                  <div className="yield-ref__main">
                    <div className="yield-ref__label">
                      <span>{item.label}</span>
                      {item.source_kind ? <span className="yield-ref__badge">{sourceKindLabels[item.source_kind]}</span> : null}
                      {item.source_year ? <span className="yield-ref__badge">{item.source_year}</span> : null}
                    </div>
                    <div className="yield-ref__value">{valueText(item)}</div>
                    {sub ? <div className="yield-ref__sub">{sub}</div> : null}
                    <div className="yield-ref__cite">
                      {item.citation ?? "No source recorded"}
                      {item.sample_note ? ` · ${item.sample_note}` : ""}
                    </div>
                  </div>
                  {reference.can_manage ? (
                    <Button type="button" variant="secondary" aria-label={`Edit ${item.label}`} onClick={() => { save.reset(); setPrefill(undefined); setEditing(item); }}>
                      Edit
                    </Button>
                  ) : null}
                </li>
              );
            })}
            <li className="yield-ref__row">
              <div className="yield-ref__main">
                <div className="yield-ref__label"><span>Disease loss factors</span><span className="yield-ref__badge">Not planned</span></div>
                <div className="yield-ref__sub">None usable. Loss is not modelled, so cases say &ldquo;Loss: not known until harvest&rdquo;.</div>
              </div>
            </li>
          </ul>

          {reference.derived.net_return_per_ha_low !== null && reference.derived.net_return_per_ha_high !== null ? (
            <p className="yield-ref__net">
              Reference net return per ha (illustrative): {formatPesoRange(reference.derived.net_return_per_ha_low, reference.derived.net_return_per_ha_high)}.
              {" "}Combines the production cost with the current payment range. It is not shown on any case.
            </p>
          ) : null}

          <LocalEvidencePanel
            evidence={reference.local_evidence}
            canManage={reference.can_manage}
            onUseSuggestion={() => {
              const suggestion = reference.local_evidence.suggestion;
              const item = reference.items.find((i) => i.key === "reference_yield_t_per_ha");
              if (!item || !suggestion.available || suggestion.yield_t_per_ha === undefined) return;
              save.reset();
              setPrefill({
                value: suggestion.yield_t_per_ha,
                sourceKind: suggestion.source_kind ?? "office_record",
                citation: suggestion.citation ?? "",
                sourceYear: suggestion.source_year ?? new Date().getFullYear(),
                sampleNote: suggestion.sample_note ?? null,
              });
              setEditing(item);
            }}
          />

          <h3 className="yield-ref__history-title">History</h3>
          <ul className="yield-ref__history" aria-label="Change history">
            {reference.history.map((entry) => <HistoryRow key={`${entry.set_version}-${entry.key}`} entry={entry} />)}
          </ul>

          {editing ? (
            <YieldReferenceEditDialog
              key={editing.key}
              item={editing}
              reference={reference}
              prefill={prefill}
              busy={save.isPending}
              serverError={save.error}
              onClose={() => { save.reset(); setPrefill(undefined); setEditing(null); }}
              onSave={(input) => save.mutate(input)}
            />
          ) : null}
        </>
      ) : null}
    </section>
  );
}
