import { AlertTriangle, CheckCircle2, Clock, Link2Off } from "lucide-react";
import { formatAreaHectares } from "../../lib/formatters";
import type { FieldMapTriageSummary } from "./fieldMapFreshness";
import type { FieldMapStatusFilter } from "./fieldMapStatus";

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
      ? `${formatAreaHectares(summary.confirmedAreaHa)} · ${formatAreaHectares(summary.confirmedMeasuredDamageHa)} damage`
      : formatAreaHectares(summary.confirmedAreaHa)
    : "0 ha";

  return (
    <ul className="map-summary field-map-summary" aria-label="Field map triage summary">
      <li>
        <button
          type="button"
          className={`map-summary__action field-map-summary__tile${activeStatus === "confirmed" ? " is-active" : ""}`}
          aria-pressed={activeStatus === "confirmed"}
          onClick={() => onSelectStatus("confirmed")}
        >
          <span className="field-map-summary__text">
            <span className="map-summary__label">
              <CheckCircle2 aria-hidden="true" />
              Confirmed fields
            </span>
            <span className="field-map-summary__sub">{confirmedDetail}</span>
          </span>
          <strong>{summary.confirmedFieldCount}</strong>
        </button>
      </li>
      <li>
        <button
          type="button"
          className={`map-summary__action field-map-summary__tile${activeStatus === "waiting" ? " is-active" : ""}${summary.waitingCount > 0 ? " field-map-summary__tile--warn" : ""}`}
          aria-pressed={activeStatus === "waiting"}
          onClick={() => onSelectStatus("waiting")}
        >
          <span className="field-map-summary__text">
            <span className="map-summary__label">
              <Clock aria-hidden="true" />
              Waiting for office
            </span>
            <span className="field-map-summary__sub">
              {summary.waitingCount === 1 ? "1 to confirm" : `${summary.waitingCount} to confirm`}
            </span>
          </span>
          <strong>{summary.waitingCount}</strong>
        </button>
      </li>
      <li>
        <button
          type="button"
          className={`map-summary__action field-map-summary__tile${activeStatus === "overlaps" ? " is-active" : ""}${summary.overlapPairCount > 0 ? " field-map-summary__tile--warn" : ""}`}
          aria-pressed={activeStatus === "overlaps"}
          onClick={() => onSelectStatus("overlaps")}
        >
          <span className="field-map-summary__text">
            <span className="map-summary__label">
              <AlertTriangle aria-hidden="true" />
              Overlaps to check
            </span>
            <span className="field-map-summary__sub">
              {summary.overlapPairCount === 1 ? "1 pair" : `${summary.overlapPairCount} pairs`}
            </span>
          </span>
          <strong>{summary.overlapPairCount}</strong>
        </button>
      </li>
      <li>
        <button
          type="button"
          className={`map-summary__action field-map-summary__tile${activeStatus === "unlinked" ? " is-active" : ""}`}
          aria-pressed={activeStatus === "unlinked"}
          onClick={() => onSelectStatus("unlinked")}
        >
          <span className="field-map-summary__text">
            <span className="map-summary__label">
              <Link2Off aria-hidden="true" />
              Not on a case
            </span>
            <span className="field-map-summary__sub">
              {summary.unlinkedCount === 1 ? "1 unlinked" : `${summary.unlinkedCount} unlinked`}
            </span>
          </span>
          <strong>{summary.unlinkedCount}</strong>
        </button>
      </li>
    </ul>
  );
}
