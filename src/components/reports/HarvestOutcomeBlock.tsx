import { useState } from "react";
import {
  harvestSourceLabels,
  type CaneValue,
  type HarvestOutcome,
} from "../../domain/caneValue.types";
import { formatCalendarDate, formatDateTime } from "../../lib/formatters";
import { formatTonnes } from "../../lib/caneFormat";
import { Button } from "../ui/Button";
import { HarvestOutcomeDialog } from "./HarvestOutcomeDialog";

/** "8.4 t below the estimate", "1.2 t above the estimate" or "Matches the estimate". */
function shortfallLine(harvest: HarvestOutcome): string {
  if (harvest.shortfallTonnes === null) return "No estimate to compare: the reference yield or plot area is missing.";
  const rounded = Math.abs(harvest.shortfallTonnes) < 0.05 ? 0 : harvest.shortfallTonnes;
  if (rounded === 0) return "Matches the estimate.";
  return `${formatTonnes(Math.abs(rounded))} ${rounded > 0 ? "below" : "above"} the estimate.`;
}

type Dialog = { mode: "record" } | { mode: "correct"; harvest: HarvestOutcome };

/**
 * Harvest of each confirmed field. "Shortfall against estimate" is what was observed at harvest,
 * not a disease loss: weather, variety and ratoon age also affect it.
 */
export function HarvestOutcomeBlock({ reportId, caneValue }: { reportId: string; caneValue: CaneValue }) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const { fields, actualLoss } = caneValue;
  if (fields.length === 0) return null;

  const harvests = actualLoss.status === "recorded" ? actualLoss.harvests : [];
  const caption = actualLoss.status === "recorded" ? actualLoss.caption : "Weather, variety and ratoon age also affect harvest";
  const truckloadTonnes = caneValue.estimatedYield.status === "estimated" && caneValue.estimatedYield.truckloads > 0
    ? caneValue.estimatedYield.tonnes / caneValue.estimatedYield.truckloads
    : null;
  const unharvested = fields.filter((field) => !harvests.some((h) => h.lineageRootId === field.lineageRootId));

  const stated = fields.flatMap((field, index) => (field.farmerReported ? [{ field, index, ...field.farmerReported }] : []));

  return (
    <div className="harvest-outcome" aria-label="Harvest">
      {stated.map(({ field, index, truckloads, tonnes, conversion }) => (
        <p key={field.lineageRootId} className="cane-value__s harvest-outcome__stated">
          Planter says about {truckloads} truckload{truckloads === 1 ? "" : "s"}
          {tonnes !== null ? ` (≈ ${formatTonnes(tonnes)}${conversion === "approximate" ? ", approximate" : ""})` : " (tonnes unavailable)"}
          {fields.length > 1 ? ` · field ${index + 1}` : ""}
          <span className="sr-only">. This is the planter&rsquo;s own figure, not a weighed harvest.</span>
        </p>
      ))}
      {harvests.map((harvest) => (
        <div key={harvest.id} className="cane-value__cell harvest-outcome__cell">
          <p className="cane-value__k">
            Harvest · {formatCalendarDate(harvest.harvestDate)} · {harvestSourceLabels[harvest.source]}
            {fields.length > 1 ? ` · field ${fields.findIndex((f) => f.lineageRootId === harvest.lineageRootId) + 1}` : ""}
          </p>
          <p className="cane-value__v">
            {formatTonnes(harvest.tonnes)}
            {harvest.tonnesPerHectare !== null ? ` (${harvest.tonnesPerHectare.toFixed(1)} t/ha)` : ""}
          </p>
          <p className="cane-value__s">{shortfallLine(harvest)} {caption}.</p>
          {harvest.enteredUnit === "truckloads" && harvest.truckloadTonnes !== null ? (
            <p className="cane-value__s">Entered as {harvest.enteredAmount} truckloads at {harvest.truckloadTonnes} t each.</p>
          ) : null}
          {harvest.note ? <p className="cane-value__s">{harvest.note}</p> : null}
          <p className="cane-value__s harvest-outcome__meta">
            Recorded{harvest.recordedByName ? ` by ${harvest.recordedByName}` : ""} · {formatDateTime(harvest.recordedAt)}
            <Button type="button" variant="secondary" onClick={() => setDialog({ mode: "correct", harvest })}>
              Correct harvest
            </Button>
          </p>
        </div>
      ))}
      <div className="harvest-outcome__actions">
        <Button type="button" variant="secondary" onClick={() => setDialog({ mode: "record" })}>
          {unharvested.length > 0 ? "Record harvest" : "Record another crop year"}
        </Button>
      </div>
      {dialog ? (
        <HarvestOutcomeDialog
          reportId={reportId}
          // Every field stays choosable: a field with a harvest can still take another crop year.
          fields={fields}
          fieldNumber={(field) => fields.findIndex((entry) => entry.lineageRootId === field.lineageRootId) + 1}
          harvestedFieldIds={fields.filter((field) => !unharvested.includes(field)).map((field) => field.fieldSurveyId)}
          defaultFieldSurveyId={unharvested.length === 1 ? unharvested[0].fieldSurveyId : undefined}
          existing={dialog.mode === "correct" ? dialog.harvest : undefined}
          truckloadTonnes={truckloadTonnes}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}
