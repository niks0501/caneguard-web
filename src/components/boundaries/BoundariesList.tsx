import { useEffect, useRef } from "react";
import { RefreshCw } from "lucide-react";
import { Link } from "react-router";
import { routes } from "../../app/routes";
import type { FieldSurveyBoundariesData, FieldSurveyBoundaryFeature } from "../../domain/fieldSurvey.types";
import { Button } from "../ui/Button";
import { formatAreaHectares, formatDateTime, formatMeasuredArea, formatMeasuredPercent } from "../../lib/formatters";
import type { MapReturnContext } from "../navigation/mapNavigationContext";
import { caseReviewState, FIELD_MAPS_FALLBACK_URL } from "./fieldMapNavigation";
import { FIELD_MAP_STATUS_LABEL, fieldMapName, fieldMapStatus, isAffectedAreaMeasured, percentAffected, primaryCase } from "./fieldMapStatus";

function boundaryLabel(feature: FieldSurveyBoundaryFeature) {
  return `boundary ${feature.properties.id} captured ${formatDateTime(feature.properties.capturedAt)} by ${feature.properties.inspector.name}`;
}

export function BoundariesList({
  data,
  selectedBoundaryId,
  hoveredBoundaryId = null,
  onSelect,
  onHover,
  onShowCases,
  onLinkCase,
  isFetching = false,
  onRefresh,
  loadedCount,
  filtered = false,
  returnContext,
}: {
  data: FieldSurveyBoundariesData;
  selectedBoundaryId: string | null;
  hoveredBoundaryId?: string | null;
  onSelect: (boundaryId: string) => void;
  onHover?: (boundaryId: string | null) => void;
  /** Opens the plot's panel at its linked cases. */
  onShowCases?: (boundaryId: string) => void;
  /** Opens the plot's panel to link it to a case. */
  onLinkCase?: (boundaryId: string) => void;
  isFetching?: boolean;
  onRefresh?: () => void;
  /** Maps loaded before filters; the truncation note counts these. */
  loadedCount?: number;
  /** True when the filters are hiding some of the loaded maps. */
  filtered?: boolean;
  returnContext?: MapReturnContext;
}) {
  const shown = loadedCount ?? data.features.length;
  const selectedOutsidePage = selectedBoundaryId !== null
    && !data.features.some((feature) => String(feature.properties.id) === selectedBoundaryId);
  const fieldMapsUrl = returnContext?.to ?? FIELD_MAPS_FALLBACK_URL;
  const scrollRef = useRef<HTMLDivElement>(null);
  const selectedListed = selectedBoundaryId !== null && !selectedOutsidePage;

  // Keeps the selected row in view after a map pick or a step. Only the list
  // scrolls: scrollIntoView would also move the page away from the map.
  useEffect(() => {
    const list = scrollRef.current;
    if (!list || !selectedListed) return;
    const row = list.querySelector(`tr[data-boundary-id="${selectedBoundaryId}"]`);
    if (!row) return;
    const view = list.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    if (box.top < view.top) list.scrollTop -= view.top - box.top;
    else if (box.bottom > view.bottom) list.scrollTop += box.bottom - view.bottom;
  }, [selectedBoundaryId, selectedListed]);

  return (
    <section className="field-validation-table-card boundaries-list-card" aria-labelledby="boundaries-list-heading">
      <div className="workspace-heading boundaries-list__heading">
        <h2 id="boundaries-list-heading">Field map records</h2>
        <div className="boundaries-list__heading-actions">
          <span>{data.features.length} shown</span>
          {onRefresh ? (
            <Button
              variant="secondary"
              className="boundaries-list__refresh"
              icon={<RefreshCw aria-hidden="true" className={isFetching ? "spin" : undefined} />}
              disabled={isFetching}
              onClick={onRefresh}
            >
              {isFetching ? "Refreshing field maps" : "Refresh field maps"}
            </Button>
          ) : null}
        </div>
      </div>
      {data.metadata.truncated ? (
        <p className="boundaries-list__truncated" role="status">
          {data.metadata.totalCount > shown
            ? `Showing the newest ${shown} of ${data.metadata.totalCount} field maps. ${selectedOutsidePage ? "The selected map is also shown; the rest are not." : "The rest are not on this map."}`
            : `Showing the newest ${shown} field maps. ${selectedOutsidePage ? "The selected map is also shown; more exist beyond this view." : "More exist beyond this view."}`}
        </p>
      ) : null}
      {data.features.length === 0 ? (
        <p className="field-validation-table-card__empty">
          {filtered ? "No field maps match these filters." : "No field maps recorded yet."}
        </p>
      ) : (
        <div className="boundaries-list__scroll" ref={scrollRef}>
          <table className="field-validation-table boundaries-list__table">
            <thead>
              <tr>
                <th scope="col">Map</th>
                <th scope="col">Case</th>
                <th scope="col" aria-label="Area, device-reported">
                  Area
                  <span className="boundaries-list__source">device-reported</span>
                </th>
                <th scope="col">% affected</th>
                <th scope="col">Inspector</th>
                <th scope="col"><span className="sr-only">Map action</span></th>
              </tr>
            </thead>
            <tbody>
              {data.features.map((feature) => {
                const id = String(feature.properties.id);
                const label = boundaryLabel(feature);
                const selected = selectedBoundaryId === id;
                const status = fieldMapStatus(feature);
                const linkedCase = primaryCase(feature);
                const affectedMeasured = isAffectedAreaMeasured(
                  feature.properties.affectedAreaSqm,
                  feature.properties.affectedAreaMeasurement,
                );
                const affected = percentAffected(
                  feature.properties.areaSqm,
                  feature.properties.affectedAreaSqm,
                  feature.properties.affectedAreaMeasurement,
                );
                const affectedAreaLabel = affectedMeasured
                  ? formatMeasuredArea(feature.properties.affectedAreaSqm! / 10_000, "measured")
                  : null;
                const rowClasses = [
                  selected ? "is-selected" : "",
                  hoveredBoundaryId === id ? "is-hovered" : "",
                ].filter(Boolean).join(" ") || undefined;
                return (
                  <tr
                    key={id}
                    data-boundary-id={id}
                    className={rowClasses}
                    onMouseEnter={() => onHover?.(id)}
                    onMouseLeave={() => onHover?.(null)}
                    onFocus={() => onHover?.(id)}
                    onBlur={() => onHover?.(null)}
                  >
                    <td>
                      <button
                        type="button"
                        className="boundaries-list__select"
                        aria-pressed={selected}
                        aria-label={`${selected ? "Selected" : "Show"} ${label} on map`}
                        onClick={() => onSelect(id)}
                      >
                        {fieldMapName(feature)}
                      </button>
                      <time className="boundaries-list__source" dateTime={feature.properties.capturedAt}>
                        {formatDateTime(feature.properties.capturedAt)}
                      </time>
                    </td>
                    <td>
                      <span className={`boundaries-list__status boundaries-list__status--${status}`}>
                        {FIELD_MAP_STATUS_LABEL[status]}
                      </span>
                      <span className="boundaries-list__case-links">
                        {linkedCase ? (
                          <Link
                            className="table-action"
                            to={routes.reportDetail(linkedCase.uuid)}
                            state={caseReviewState(feature, linkedCase.uuid, fieldMapsUrl)}
                          >
                            Review {linkedCase.referenceCode}
                          </Link>
                        ) : onLinkCase ? (
                          <button
                            type="button"
                            className="table-action"
                            onClick={() => onLinkCase(id)}
                          >
                            Link to case
                          </button>
                        ) : null}
                        {feature.properties.cases.length > 1 ? (
                          <button
                            type="button"
                            className="table-action boundaries-list__more"
                            aria-label={`Show all ${feature.properties.cases.length} linked cases for ${fieldMapName(feature)}`}
                            onClick={() => onShowCases?.(id)}
                          >
                            +{feature.properties.cases.length - 1}
                          </button>
                        ) : null}
                      </span>
                    </td>
                    <td>{formatAreaHectares(feature.properties.areaSqm / 10_000)}</td>
                    <td>
                      {affected === null
                        ? "Not measured"
                        : (() => {
                            const pctLabel = formatMeasuredPercent(affected, "measured", {
                              positiveArea: (feature.properties.affectedAreaSqm ?? 0) > 0,
                            });
                            return affectedAreaLabel ? `${affectedAreaLabel} · ${pctLabel}` : pctLabel;
                          })()}
                    </td>
                    <td>{feature.properties.inspector.name}</td>
                    <td className="field-validation-table__action-cell">
                      <button
                        type="button"
                        className="table-action boundaries-list__action"
                        aria-label={`Show on map: ${label}`}
                        onClick={() => onSelect(id)}
                      >
                        Show on map
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
