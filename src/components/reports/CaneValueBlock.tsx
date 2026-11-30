import { use } from "react";
import { Link } from "react-router";
import { AuthContext } from "../../auth/auth.context";
import { routes } from "../../app/routes";
import type { CaneNotEstimatedReason, CaneValue } from "../../domain/caneValue.types";
import {
  formatPesoRange,
  formatTonnes,
  formatTruckloads,
  formatHectares,
  pesoRangeLabel,
} from "../../lib/caneFormat";
import { formatDateTime } from "../../lib/formatters";
import { HarvestOutcomeBlock } from "./HarvestOutcomeBlock";

const keyLabels: Record<string, string> = {
  reference_yield_t_per_ha: "reference yield",
  truckload_t: "truckload",
  truck_payment_php: "truck payment",
  production_cost_php_per_ha: "production cost",
};

/** Section 10 copy: every missing state names its reason and the next step. */
function reasonCopy(reason: CaneNotEstimatedReason, missingKeys: string[]): string {
  switch (reason) {
    case "field_not_confirmed":
      return "Confirm the field above to estimate cane on it.";
    case "no_field_map":
      return "Link a field map to estimate cane.";
    case "plot_not_measured":
      return "Not estimated: plot not measured";
    case "affected_not_measured":
      return "Not estimated: affected area not measured";
    case "reference_incomplete": {
      const names = missingKeys.map((key) => keyLabels[key] ?? key);
      return `Estimates are off until an admin sets ${names.length > 0 ? names.join(", ") : "the yield reference values"}.`;
    }
  }
}

/** Plain numbers for the formula lines; the server sends only results, so inputs are read back from them. */
const plain = (value: number) => Number(value.toPrecision(5)).toLocaleString("en-PH", { maximumFractionDigits: 4 });

/**
 * Cane on the confirmed field: estimated yield of the whole plot and the value of cane on the
 * measured affected ground. That value is what is at stake there. It is never a loss figure.
 */
export function CaneValueBlock({ caneValue, reportId }: { caneValue: CaneValue; reportId?: string }) {
  const isAdmin = use(AuthContext)?.user?.role === "admin";
  const { estimatedYield: yieldPart, exposure, referenceSet, missingKeys } = caneValue;
  const settingsLink = isAdmin && (yieldPart.status === "not_estimated" && yieldPart.reason === "reference_incomplete") ? (
    <> <Link to={routes.settingsSection("yield-reference")}>Open yield reference values</Link></>
  ) : null;

  const yieldPerHa = yieldPart.status === "estimated" && yieldPart.plotHectares > 0
    ? yieldPart.tonnes / yieldPart.plotHectares
    : exposure.status === "estimated" && exposure.affectedHectares > 0
      ? exposure.tonnes / exposure.affectedHectares
      : null;
  const truckTonnes = yieldPart.status === "estimated" && yieldPart.truckloads > 0 ? yieldPart.tonnes / yieldPart.truckloads : null;
  const ratePerTonne = exposure.status === "estimated" && exposure.tonnes > 0
    ? { low: exposure.phpLow / exposure.tonnes, high: exposure.phpHigh / exposure.tonnes }
    : null;

  return (
    <div className="cane-value" aria-labelledby="cane-value-heading">
      <h3 id="cane-value-heading" className="cane-value__heading">Cane on this field</h3>
      <div className="cane-value__rows">
        <div className="cane-value__cell">
          <p className="cane-value__k">Estimated yield, whole plot</p>
          {yieldPart.status === "estimated" ? (
            <>
              <p className="cane-value__v">{formatTonnes(yieldPart.tonnes)}</p>
              <p className="cane-value__s">about {formatTruckloads(yieldPart.truckloads)}</p>
            </>
          ) : (
            <p className="cane-value__none">{reasonCopy(yieldPart.reason, missingKeys)}{settingsLink}</p>
          )}
        </div>
        <div className="cane-value__cell cane-value__cell--exposure">
          <p className="cane-value__k">Value on affected ground</p>
          {exposure.status === "estimated" ? (
            exposure.affectedHectares === 0 ? (
              <>
                <p className="cane-value__v">₱0</p>
                <p className="cane-value__s">No affected area found</p>
              </>
            ) : (
              <>
                <p className="cane-value__v">
                  <span aria-hidden="true">{formatPesoRange(exposure.phpLow, exposure.phpHigh)}</span>
                  <span className="sr-only">{pesoRangeLabel(exposure.phpLow, exposure.phpHigh)}</span>
                </p>
                <p className="cane-value__s">{formatTonnes(exposure.tonnes)} at stake · not a loss figure</p>
              </>
            )
          ) : (
            <p className="cane-value__none">{reasonCopy(exposure.reason, missingKeys)}</p>
          )}
        </div>
      </div>
      {reportId !== undefined ? <HarvestOutcomeBlock reportId={reportId} caneValue={caneValue} /> : null}
      <div className="cane-value__foot">
        <span>{caneValue.actualLoss.status === "recorded" ? "Shortfall against estimate: from the recorded harvest" : "Loss: not known until harvest"}</span>
        <span>
          Reference set v{referenceSet.version}
          {referenceSet.recordedAt ? ` · ${formatDateTime(referenceSet.recordedAt)}` : ""}
        </span>
      </div>
      {yieldPart.status === "estimated" || exposure.status === "estimated" ? (
        <details className="cane-value__how">
          <summary>How this is calculated</summary>
          <ul>
            {yieldPart.status === "estimated" && yieldPerHa !== null ? (
              <>
                <li>{formatHectares(yieldPart.plotHectares)} × {plain(yieldPerHa)} t/ha = {formatTonnes(yieldPart.tonnes)}</li>
                {truckTonnes !== null ? (
                  <li>{formatTonnes(yieldPart.tonnes)} ÷ {plain(truckTonnes)} t per truck = {formatTruckloads(yieldPart.truckloads)}</li>
                ) : null}
              </>
            ) : null}
            {exposure.status === "estimated" && yieldPerHa !== null ? (
              <li>{formatHectares(exposure.affectedHectares)} × {plain(yieldPerHa)} t/ha = {formatTonnes(exposure.tonnes)} on the affected ground</li>
            ) : null}
            {exposure.status === "estimated" && ratePerTonne !== null ? (
              <li>
                {formatTonnes(exposure.tonnes)} × ₱{plain(ratePerTonne.low)}–₱{plain(ratePerTonne.high)} per t
                {truckTonnes !== null
                  ? ` (₱${plain(ratePerTonne.low * truckTonnes)}–₱${plain(ratePerTonne.high * truckTonnes)} per ${plain(truckTonnes)} t truck)`
                  : ""}
              </li>
            ) : null}
          </ul>
          <p>
            This is the value of cane growing on the measured affected area. It does not say how much will be lost.
            Sources are listed in Settings › Yield reference values.
            {isAdmin ? <> <Link to={routes.settingsSection("yield-reference")}>Open yield reference values</Link></> : null}
          </p>
        </details>
      ) : null}
    </div>
  );
}
