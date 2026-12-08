import { AlertTriangle, CheckCircle2, Clock, Link2Off } from "lucide-react";
import { formatAreaHectares } from "../../lib/formatters";
import type { FieldMapTriageSummary } from "./fieldMapFreshness";
import { FIELD_MAP_SUMMARY_STATUS_LABEL, type FieldMapStatusFilter } from "./fieldMapStatus";

export function FieldMapSummaryStrip({
  summary,
  activeStatus,
  onSelectStatus,
}: {
  summary: FieldMapTriageSummary;
  activeStatus: FieldMapStatusFilter;
  onSelectStatus: (status: FieldMapStatusFilter) => void;
}) {
  const confirmedDetail = summary.confirmedFieldCount > 0
    ? summary.hasMeasuredDamage
      ? `${formatAreaHectares(summary.confirmedAreaHa)} · ${formatAreaHectares(summary.confirmedMeasuredDamageHa)} dmg`
      : formatAreaHectares(summary.confirmedAreaHa)
    : "0 ha";

  return (
    <ul className="field-map-summary" aria-label="Field map triage summary">
      <li>
        <button
          type="button"
          className={`field-map-summary__pill${activeStatus === "confirmed" ? " is-active" : ""}`}
          aria-pressed={activeStatus === "confirmed"}
          onClick={() => onSelectStatus("confirmed")}
        >
          <CheckCircle2 aria-hidden="true" />
          <span className="field-map-summary__label">Confirmed fields</span>
          <strong className="field-map-summary__count">{summary.confirmedFieldCount}</strong>
          <span className="field-map-summary__meta">{confirmedDetail}</span>
        </button>
      </li>
      <li>
        <button
          type="button"
          className={`field-map-summary__pill${activeStatus === "waiting" ? " is-active" : ""}${summary.waitingCount > 0 ? " field-map-summary__pill--warn" : ""}`}
          aria-pressed={activeStatus === "waiting"}
          onClick={() => onSelectStatus("waiting")}
        >
          <Clock aria-hidden="true" />
          <span className="field-map-summary__label">Waiting for office</span>
          <strong className="field-map-summary__count">{summary.waitingCount}</strong>
        </button>
      </li>
      <li>
        <button
          type="button"
          className={`field-map-summary__pill${activeStatus === "overlaps" ? " is-active" : ""}${summary.overlapPairCount > 0 ? " field-map-summary__pill--warn" : ""}`}
          aria-pressed={activeStatus === "overlaps"}
          onClick={() => onSelectStatus("overlaps")}
        >
          <AlertTriangle aria-hidden="true" />
          <span className="field-map-summary__label">Overlaps to check</span>
          <strong className="field-map-summary__count">{summary.overlapPairCount}</strong>
        </button>
      </li>
      <li>
        <button
          type="button"
          className={`field-map-summary__pill${activeStatus === "unlinked" ? " is-active" : ""}`}
          aria-pressed={activeStatus === "unlinked"}
          onClick={() => onSelectStatus("unlinked")}
        >
          <Link2Off aria-hidden="true" />
          <span className="field-map-summary__label">{FIELD_MAP_SUMMARY_STATUS_LABEL.unlinked}</span>
          <strong className="field-map-summary__count">{summary.unlinkedCount}</strong>
        </button>
      </li>
    </ul>
  );
}
