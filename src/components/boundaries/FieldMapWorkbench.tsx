import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, GitCompare, Link2, MapPin, RefreshCw, Trash2, Undo2, X } from "lucide-react";
import { Link } from "react-router";
import { ZodError } from "zod";
import { ApiError, isApiConnectionError } from "../../api/ApiError";
import { routes } from "../../app/routes";
import type { FieldSurveyBoundaryFeature } from "../../domain/fieldSurvey.types";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";
import { useReport, useReports, useUpdateReportAffectedFields } from "../../hooks/useReports";
import {
  formatAreaHectares,
  formatDateTime,
  formatMeasuredArea,
  formatMeasuredPercent,
} from "../../lib/formatters";
import { serviceUnreachableMessage } from "../../lib/serviceMessages";
import type { MapReturnContext } from "../navigation/mapNavigationContext";
import { pointInBoundary } from "../reports/boundaryShape";
import { REVIEW_LOCKED_MESSAGE } from "../reports/reviewLock";
import { Button } from "../ui/Button";
import { polygonOverlap, type CrossCaseOverlapPair } from "./boundaryGeometry";
import {
  sortPlotsNewestFirst,
  supersededConfirmedIdsForNewPlot,
  supersedingPlotIds,
} from "./fieldMapFreshness";
import {
  CASE_LINK_LABEL,
  caseReviewState,
  FIELD_MAPS_FALLBACK_URL,
  linkedCases,
} from "./fieldMapNavigation";
import {
  FIELD_MAP_COMPACT_STATUS_LABEL,
  FIELD_MAP_STATUS_LABEL,
  fieldMapName,
  fieldMapStatus,
  isAffectedAreaMeasured,
  percentAffected,
  primaryCase,
} from "./fieldMapStatus";

const UNDO_WINDOW_MS = 8000;

export interface CompareOption {
  feature: FieldSurveyBoundaryFeature;
  kind: "version" | "overlap";
  label: string;
}

function mutationErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 423) return REVIEW_LOCKED_MESSAGE;
    if (error.status === 409) return "This case changed while the field map was being saved. Refresh the case before trying again.";
    if (error.status === 403) return "Your account no longer has permission to update this case's field map.";
    if (error.status === 422) return "The service rejected this field map change. Refresh and retry.";
    if (error.status === 429) return "Field maps are receiving too many requests. Wait a moment, then try again.";
  }
  if (error instanceof ZodError) return "CaneGuard returned field map data in an unexpected format. Refresh after the service is corrected.";
  if (isApiConnectionError(error)) return serviceUnreachableMessage;
  return "The field map change could not be saved.";
}

function formatSignedHa(deltaHa: number): string {
  const sign = deltaHa > 0 ? "+" : deltaHa < 0 ? "-" : "";
  return `${sign}${formatAreaHectares(Math.abs(deltaHa))}`;
}

function formatSignedPercent(deltaPct: number): string {
  const rounded = Math.round(deltaPct * 100) / 100;
  const sign = rounded > 0 ? "+" : "";
  return `${sign}${rounded}%`;
}

export function FieldMapWorkbench({
  feature,
  allFeatures,
  groupMembers,
  crossCaseOverlaps,
  compareTargetId,
  returnContext,
  nextWaitingId = null,
  focusCases = false,
  onCasesFocused,
  onSelectBoundary,
  onChangeCompareTarget,
  onClose,
}: {
  feature: FieldSurveyBoundaryFeature;
  allFeatures: readonly FieldSurveyBoundaryFeature[];
  groupMembers: readonly FieldSurveyBoundaryFeature[];
  crossCaseOverlaps: readonly CrossCaseOverlapPair[];
  compareTargetId: string | null;
  returnContext?: MapReturnContext;
  /** The plot to offer after a confirm or link saves. */
  nextWaitingId?: string | null;
  /** True when the list asked for this plot's linked cases. */
  focusCases?: boolean;
  onCasesFocused?: () => void;
  onSelectBoundary: (boundaryId: string) => void;
  onChangeCompareTarget: (boundaryId: string | null) => void;
  onClose: () => void;
}) {
  const online = useOnlineStatus();
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const [caseSearch, setCaseSearch] = useState("");
  const [pickedCaseUuid, setPickedCaseUuid] = useState<string>("");
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [offerNextWaiting, setOfferNextWaiting] = useState(false);
  const [undo, setUndo] = useState<{ caseUuid: string; version: number; fieldIds: number[] } | null>(null);
  const [undoError, setUndoError] = useState<unknown>(null);
  const casesRef = useRef<HTMLDivElement>(null);
  const undoButtonRef = useRef<HTMLButtonElement>(null);

  const status = fieldMapStatus(feature);
  const linkedCase = primaryCase(feature);
  const targetCaseUuid = linkedCase?.uuid ?? (linkPickerOpen ? pickedCaseUuid : "");
  const reportQuery = useReport(targetCaseUuid);
  const activeReport = targetCaseUuid && reportQuery.data ? reportQuery.data : null;
  const updateMutation = useUpdateReportAffectedFields(targetCaseUuid);

  const casesPickerQuery = useReports(
    { search: caseSearch.trim() || undefined, page: 1, perPage: 10 },
    { enabled: linkPickerOpen },
  );

  // Undo has its own mutation: removing can leave the map with no case, or with
  // a different primary case, while the undo still belongs to the removed one.
  const undoMutation = useUpdateReportAffectedFields(undo?.caseUuid ?? "");
  const undoPending = undoMutation.isPending;

  const cases = linkedCases(feature);
  const fieldMapsUrl = returnContext?.to ?? FIELD_MAPS_FALLBACK_URL;
  const reviewState = (caseUuid: string) => caseReviewState(feature, caseUuid, fieldMapsUrl);

  useEffect(() => {
    if (!focusCases) return;
    casesRef.current?.focus();
    onCasesFocused?.();
  }, [focusCases, onCasesFocused]);

  useEffect(() => {
    if (!undo || undoPending) return;
    undoButtonRef.current?.focus({ preventScroll: true });
    const timer = window.setTimeout(() => setUndo(null), UNDO_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [undo, undoPending]);

  const orderedVersions = useMemo(
    () =>
      sortPlotsNewestFirst(
        groupMembers.map((item) => ({
          id: item.properties.id,
          capturedAt: item.properties.capturedAt,
          outlineFromSurveyId: item.properties.outlineFromSurveyId,
          feature: item,
        })),
      ).map((item) => item.feature),
    [groupMembers],
  );

  const supersedingByPlotId = useMemo(
    () =>
      supersedingPlotIds(
        allFeatures.map((item) => ({
          id: item.properties.id,
          capturedAt: item.properties.capturedAt,
          outlineFromSurveyId: item.properties.outlineFromSurveyId,
        })),
      ),
    [allFeatures],
  );

  const overlapsForFeature = useMemo(() => {
    const id = feature.properties.id;
    return crossCaseOverlaps
      .filter((pair) => pair.first.properties.id === id || pair.second.properties.id === id)
      .map((pair) => ({
        other: pair.first.properties.id === id ? pair.second : pair.first,
        ratioOfSmaller: pair.ratioOfSmaller,
      }));
  }, [crossCaseOverlaps, feature.properties.id]);

  const compareOptions = useMemo<CompareOption[]>(() => {
    const options: CompareOption[] = [];
    const seen = new Set<number>([feature.properties.id]);
    for (const member of orderedVersions) {
      if (seen.has(member.properties.id)) continue;
      seen.add(member.properties.id);
      const memberStatus = FIELD_MAP_COMPACT_STATUS_LABEL[fieldMapStatus(member)];
      options.push({
        feature: member,
        kind: "version",
        label: `${fieldMapName(member)} · Map ${member.properties.id} (${memberStatus})`,
      });
    }
    for (const entry of overlapsForFeature) {
      if (seen.has(entry.other.properties.id)) continue;
      seen.add(entry.other.properties.id);
      const ref = primaryCase(entry.other)?.referenceCode;
      options.push({
        feature: entry.other,
        kind: "overlap",
        label: `${fieldMapName(entry.other)}${ref ? ` · ${ref}` : ""} (Overlap)`,
      });
    }
    return options;
  }, [feature.properties.id, orderedVersions, overlapsForFeature]);

  const compareOption = compareTargetId
    ? compareOptions.find((option) => String(option.feature.properties.id) === compareTargetId) ?? null
    : null;
  const compareFeature = compareOption?.feature ?? null;

  const defaultCompareTargetId = useMemo(() => {
    const confirmedOther = compareOptions.find(
      (option) => option.kind === "version" && fieldMapStatus(option.feature) === "confirmed",
    );
    return confirmedOther
      ? String(confirmedOther.feature.properties.id)
      : compareOptions[0]
        ? String(compareOptions[0].feature.properties.id)
        : null;
  }, [compareOptions]);

  const caseLocation = useMemo(() => {
    if (!activeReport || activeReport.locationUnavailable) return null;
    if (
      typeof activeReport.finalLatitude !== "number"
      || !Number.isFinite(activeReport.finalLatitude)
      || typeof activeReport.finalLongitude !== "number"
      || !Number.isFinite(activeReport.finalLongitude)
    ) {
      return null;
    }
    return { latitude: activeReport.finalLatitude, longitude: activeReport.finalLongitude };
  }, [activeReport]);

  const gpsInsideSelected = caseLocation ? pointInBoundary(feature.geometry, caseLocation) : null;
  const gpsInsideCompare = caseLocation && compareFeature ? pointInBoundary(compareFeature.geometry, caseLocation) : null;

  const affectedMeasured = isAffectedAreaMeasured(
    feature.properties.affectedAreaSqm,
    feature.properties.affectedAreaMeasurement,
  );
  const affectedPct = percentAffected(
    feature.properties.areaSqm,
    feature.properties.affectedAreaSqm,
    feature.properties.affectedAreaMeasurement,
  );
  const confirmedZero = affectedMeasured && feature.properties.affectedAreaSqm === 0;
  const reusedFromId = feature.properties.outlineFromSurveyId;
  const newerSurveyIds = supersedingByPlotId.get(feature.properties.id) ?? [];

  const existingConfirmed = useMemo(
    () =>
      (activeReport?.affectedFields ?? []).map((item) => ({
        id: item.fieldSurveyId,
        outlineFromSurveyId: item.outlineFromSurveyId ?? null,
        geometry: item.geometry,
      })),
    [activeReport],
  );

  const supersededForConfirm = useMemo(() => {
    if (!activeReport) return new Set<number>();
    return supersededConfirmedIdsForNewPlot(
      {
        id: feature.properties.id,
        outlineFromSurveyId: feature.properties.outlineFromSurveyId ?? null,
        geometry: feature.geometry,
      },
      existingConfirmed,
    );
  }, [activeReport, existingConfirmed, feature.geometry, feature.properties.id, feature.properties.outlineFromSurveyId]);

  const reviewClaimedByOther = Boolean(activeReport?.reviewClaim && !activeReport.reviewClaim.heldByMe);
  const staleVersion = updateMutation.error instanceof ApiError && updateMutation.error.status === 409;
  const reviewLocked = updateMutation.error instanceof ApiError && updateMutation.error.status === 423;
  const caseLoadError = Boolean(targetCaseUuid) && reportQuery.isError && !activeReport;
  const missingReviewVersion = Boolean(activeReport) && activeReport?.reviewVersion === undefined;
  const actionDisabled = updateMutation.isPending || undoPending || !online || !activeReport || missingReviewVersion || reviewClaimedByOther;

  const clearSavedState = () => {
    setSavedNotice(null);
    setOfferNextWaiting(false);
    setUndo(null);
    setUndoError(null);
  };

  const runMutation = async (nextIds: number[], notice: string) => {
    if (!activeReport || activeReport.reviewVersion === undefined) return null;
    clearSavedState();
    try {
      const result = await updateMutation.mutateAsync({
        expectedVersion: activeReport.reviewVersion,
        affectedFields: nextIds.map((fieldSurveyId) => ({ fieldSurveyId })),
      });
      setSavedNotice(notice);
      setLinkPickerOpen(false);
      setPickedCaseUuid("");
      return result;
    } catch {
      return null;
    }
  };

  const handleConfirm = async () => {
    if (!activeReport) return;
    const currentIds = (activeReport.affectedFields ?? []).map((item) => item.fieldSurveyId);
    const kept = currentIds.filter((id) => !supersededForConfirm.has(id) && id !== feature.properties.id);
    const nextIds = [...kept, feature.properties.id];
    const baseNotice = status === "unlinked"
      ? `Linked to ${activeReport.referenceCode}.`
      : "Field confirmed.";
    const notice = supersededForConfirm.size > 0
      ? `${baseNotice} Earlier version replaced.`
      : baseNotice;
    if (await runMutation(nextIds, notice)) setOfferNextWaiting(true);
  };

  const handleUnlink = async () => {
    if (!activeReport) return;
    const currentIds = (activeReport.affectedFields ?? []).map((item) => item.fieldSurveyId);
    const nextIds = currentIds.filter((id) => id !== feature.properties.id);
    const caseUuid = targetCaseUuid;
    const result = await runMutation(nextIds, "Field map removed from case.");
    if (result) setUndo({ caseUuid, version: result.version, fieldIds: currentIds });
  };

  const handleUndo = async () => {
    if (!undo) return;
    setUndoError(null);
    try {
      await undoMutation.mutateAsync({
        expectedVersion: undo.version,
        affectedFields: undo.fieldIds.map((fieldSurveyId) => ({ fieldSurveyId })),
      });
      setUndo(null);
      setSavedNotice("Field map restored to the case.");
    } catch (error) {
      setUndoError(error);
    }
  };

  const handleRefreshCase = async () => {
    updateMutation.reset();
    await reportQuery.refetch();
  };

  const compareStats = useMemo(() => {
    if (!compareFeature) return null;
    const selectedHa = feature.properties.areaSqm / 10_000;
    const compareHa = compareFeature.properties.areaSqm / 10_000;
    const deltaHa = selectedHa - compareHa;
    const comparePct = percentAffected(
      compareFeature.properties.areaSqm,
      compareFeature.properties.affectedAreaSqm,
      compareFeature.properties.affectedAreaMeasurement,
    );
    const deltaPct = affectedPct !== null && comparePct !== null ? affectedPct - comparePct : null;
    const overlap = polygonOverlap(feature.geometry, compareFeature.geometry);
    return {
      selectedHa,
      compareHa,
      deltaHa,
      comparePct,
      deltaPct,
      overlapPercent: overlap.intersects ? Math.round(overlap.ratioOfSmaller * 100) : 0,
    };
  }, [affectedPct, compareFeature, feature.geometry, feature.properties.areaSqm]);

  return (
    <aside className="map-sidebar field-map-workbench" aria-labelledby="field-map-workbench-heading">
      <div className="map-sidebar__heading field-map-workbench__heading">
        <div>
          <h2 id="field-map-workbench-heading">{fieldMapName(feature)}</h2>
          <div className="field-map-workbench__badges">
            <span className={`field-map-badge field-map-badge--${status}`}>
              {FIELD_MAP_STATUS_LABEL[status]}
            </span>
          </div>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Close field map details"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </button>
      </div>

      {linkedCase ? (
        <Link
          className="button button--primary field-map-workbench__review"
          to={routes.reportDetail(linkedCase.uuid)}
          state={reviewState(linkedCase.uuid)}
        >
          Review {linkedCase.referenceCode}
          <ArrowRight aria-hidden="true" />
        </Link>
      ) : null}

      {cases.length > 1 ? (
        <div
          ref={casesRef}
          className="field-map-workbench__linked-cases"
          role="group"
          aria-labelledby="field-map-linked-cases-heading"
          tabIndex={-1}
        >
          <h3 id="field-map-linked-cases-heading">Linked cases ({cases.length})</h3>
          <ul>
            {cases.map((link) => (
              <li key={link.uuid}>
                <span className="field-map-workbench__linked-ref">{link.referenceCode}</span>
                <span className={`field-map-badge field-map-badge--${link.link === "confirmed" ? "confirmed" : "waiting"}`}>
                  {CASE_LINK_LABEL[link.link]}
                </span>
                <Link
                  className="table-action"
                  to={routes.reportDetail(link.uuid)}
                  state={reviewState(link.uuid)}
                  aria-label={`Review linked case ${link.referenceCode}`}
                >
                  Review
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {overlapsForFeature.length > 0 ? (
        <div className="field-map-workbench__overlap-alert" role="status">
          <strong>Cross-case overlap detected</strong>
          <ul>
            {overlapsForFeature.map(({ other, ratioOfSmaller }) => {
              const otherId = String(other.properties.id);
              const otherRef = primaryCase(other)?.referenceCode;
              const isCompared = compareTargetId === otherId;
              return (
                <li key={otherId}>
                  <span>
                    {fieldMapName(other)}
                    {otherRef ? ` (${otherRef})` : ""} · {Math.round(ratioOfSmaller * 100)}% overlap
                  </span>
                  <div className="field-map-workbench__overlap-actions">
                    <button
                      type="button"
                      className="table-action"
                      aria-pressed={isCompared}
                      onClick={() => onChangeCompareTarget(isCompared ? null : otherId)}
                    >
                      {isCompared ? "Stop comparing" : "Compare"}
                    </button>
                    <button
                      type="button"
                      className="table-action"
                      onClick={() => onSelectBoundary(otherId)}
                    >
                      Inspect
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {compareOptions.length > 0 ? (
        <div className="field-map-workbench__compare-bar">
          <Button
            type="button"
            variant={compareFeature ? "primary" : "secondary"}
            icon={<GitCompare aria-hidden="true" />}
            aria-pressed={Boolean(compareFeature)}
            onClick={() => onChangeCompareTarget(compareFeature ? null : defaultCompareTargetId)}
          >
            {compareFeature ? "Exit compare" : "Compare"}
          </Button>
          {compareFeature && compareOptions.length > 1 ? (
            <label className="field-map-workbench__compare-select">
              <span className="sr-only">Compare against</span>
              <select
                aria-label="Compare against"
                value={compareTargetId ?? ""}
                onChange={(event) => onChangeCompareTarget(event.target.value || null)}
              >
                {compareOptions.map((option) => (
                  <option key={option.feature.properties.id} value={String(option.feature.properties.id)}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      ) : null}

      {compareFeature && compareStats ? (
        <section className="field-map-workbench__compare-card" aria-label="Boundary comparison">
          <p className="field-map-workbench__compare-title">
            Comparing {fieldMapName(feature)} (Map {feature.properties.id}) vs {fieldMapName(compareFeature)} (Map {compareFeature.properties.id})
          </p>
          <dl className="field-map-workbench__compare-metrics">
            <div>
              <dt>Plot area</dt>
              <dd>
                {formatAreaHectares(compareStats.compareHa)} -&gt; {formatAreaHectares(compareStats.selectedHa)} ({formatSignedHa(compareStats.deltaHa)})
              </dd>
            </div>
            <div>
              <dt>Measured damage</dt>
              <dd>
                {compareStats.deltaPct !== null && affectedPct !== null && compareStats.comparePct !== null
                  ? `${formatMeasuredPercent(compareStats.comparePct, "measured")} -> ${formatMeasuredPercent(affectedPct, "measured")} (${formatSignedPercent(compareStats.deltaPct)})`
                  : "Not measured on both plots"}
              </dd>
            </div>
            <div>
              <dt>Polygon overlap</dt>
              <dd>{compareStats.overlapPercent}% of smaller plot</dd>
            </div>
            {gpsInsideSelected !== null ? (
              <div>
                <dt>Case GPS pin</dt>
                <dd>
                  {gpsInsideSelected ? "Inside selected plot" : "Outside selected plot"}
                  {gpsInsideCompare !== null
                    ? ` · ${gpsInsideCompare ? "inside" : "outside"} compared plot`
                    : ""}
                </dd>
              </div>
            ) : null}
          </dl>
        </section>
      ) : null}

      <section className="field-map-workbench__actions" aria-label="Field map actions">
        {reviewClaimedByOther ? (
          <p className="field-map-workbench__notice field-map-workbench__notice--warn" role="status">
            {REVIEW_LOCKED_MESSAGE}
          </p>
        ) : null}

        {status === "waiting" && linkedCase ? (
          <div className="field-map-workbench__action-row">
            <Button
              type="button"
              disabled={actionDisabled}
              onClick={() => void handleConfirm()}
            >
              {updateMutation.isPending
                ? "Confirming..."
                : supersededForConfirm.size > 0
                  ? "Confirm & replace old version"
                  : "Confirm field"}
            </Button>
          </div>
        ) : null}

        {status === "confirmed" && linkedCase ? (
          <div className="field-map-workbench__action-row">
            <Button
              type="button"
              variant="quiet"
              icon={<Trash2 aria-hidden="true" />}
              disabled={actionDisabled}
              onClick={() => void handleUnlink()}
            >
              {updateMutation.isPending ? "Removing..." : "Remove from case"}
            </Button>
          </div>
        ) : null}

        {status === "unlinked" ? (
          <div className="field-map-workbench__link-flow">
            <p className="field-map-workbench__meta">
              {orderedVersions.some((member) => fieldMapStatus(member) === "confirmed")
                ? "Not linked to a case. Another survey for this plot is already confirmed."
                : "Walked in the field without a case. Link it to a case to confirm it."}
            </p>
            {!linkPickerOpen ? (
              <Button
                type="button"
                variant="primary"
                icon={<Link2 aria-hidden="true" />}
                disabled={!online}
                onClick={() => {
                  clearSavedState();
                  updateMutation.reset();
                  setLinkPickerOpen(true);
                }}
              >
                Link to a case
              </Button>
            ) : (
              <div className="field-map-workbench__picker" role="group" aria-label="Link plot to a case">
                <label>
                  <span>Find a case</span>
                  <input
                    type="search"
                    value={caseSearch}
                    placeholder="Case reference or barangay"
                    onChange={(event) => setCaseSearch(event.target.value)}
                  />
                </label>
                {casesPickerQuery.isPending ? (
                  <p className="field-map-workbench__meta" role="status">Loading cases...</p>
                ) : null}
                {casesPickerQuery.isError ? (
                  <p className="form-error" role="alert">Cases could not be loaded right now.</p>
                ) : null}
                {casesPickerQuery.data ? (
                  <ul className="field-map-workbench__case-choices">
                    {casesPickerQuery.data.reports.map((reportItem) => {
                      const isPicked = pickedCaseUuid === reportItem.uuid;
                      return (
                        <li key={reportItem.uuid}>
                          <button
                            type="button"
                            className={`field-map-workbench__case-choice${isPicked ? " is-selected" : ""}`}
                            aria-pressed={isPicked}
                            onClick={() => {
                              updateMutation.reset();
                              setPickedCaseUuid(reportItem.uuid);
                            }}
                          >
                            <strong>{reportItem.referenceCode}</strong>
                            <span>{reportItem.barangay}</span>
                            {reportItem.farmerOrFarmOwnerName ? (
                              <span>{reportItem.farmerOrFarmOwnerName}</span>
                            ) : null}
                            {reportItem.submittedAt && !Number.isNaN(Date.parse(reportItem.submittedAt)) ? (
                              <span>{formatDateTime(reportItem.submittedAt)}</span>
                            ) : null}
                          </button>
                        </li>
                      );
                    })}
                    {casesPickerQuery.data.reports.length === 0 ? (
                      <li className="field-map-workbench__meta">No matching cases found.</li>
                    ) : null}
                  </ul>
                ) : null}
                {pickedCaseUuid && reportQuery.isPending ? (
                  <p className="field-map-workbench__meta" role="status">
                    Loading case details...
                  </p>
                ) : null}
                {pickedCaseUuid && activeReport ? (
                  <p className="field-map-workbench__meta">
                    {supersededForConfirm.size > 0
                      ? "Replaces the earlier confirmed plot on this case."
                      : gpsInsideSelected === false
                        ? "Case GPS pin sits outside this plot."
                        : gpsInsideSelected === true
                          ? "Case GPS pin is inside this plot."
                          : "Ready to link to this case."}
                  </p>
                ) : null}
                <div className="field-map-workbench__action-row">
                  <Button
                    type="button"
                    disabled={actionDisabled || !pickedCaseUuid}
                    onClick={() => void handleConfirm()}
                  >
                    {updateMutation.isPending
                      ? "Linking..."
                      : supersededForConfirm.size > 0
                        ? "Link & replace old version"
                        : "Confirm link to case"}
                  </Button>
                  <Button
                    type="button"
                    variant="quiet"
                    onClick={() => {
                      setLinkPickerOpen(false);
                      setPickedCaseUuid("");
                      updateMutation.reset();
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : null}

        {!online ? (
          <p className="form-error" role="alert">
            You are offline. Reconnect to save field map changes.
          </p>
        ) : null}

        {caseLoadError ? (
          <div className="field-map-workbench__error" role="alert">
            <p>Case details could not be loaded right now. Retry before changing its field map.</p>
            <Button
              type="button"
              variant="secondary"
              icon={<RefreshCw aria-hidden="true" />}
              onClick={() => void reportQuery.refetch()}
            >
              Retry case
            </Button>
          </div>
        ) : null}

        {missingReviewVersion ? (
          <div className="field-map-workbench__error" role="alert">
            <p>Refresh this case before changing its field map.</p>
            <Button
              type="button"
              variant="secondary"
              icon={<RefreshCw aria-hidden="true" />}
              onClick={() => void handleRefreshCase()}
            >
              Refresh case
            </Button>
          </div>
        ) : null}

        {updateMutation.isError ? (
          <div className="field-map-workbench__error" role="alert">
            <p>{mutationErrorMessage(updateMutation.error)}</p>
            {staleVersion || reviewLocked ? (
              <Button
                type="button"
                variant="secondary"
                icon={<RefreshCw aria-hidden="true" />}
                onClick={() => void handleRefreshCase()}
              >
                Refresh case
              </Button>
            ) : null}
          </div>
        ) : null}

        {undoError ? (
          <div className="field-map-workbench__error" role="alert">
            <p>{mutationErrorMessage(undoError)}</p>
          </div>
        ) : null}

        {savedNotice ? (
          <div className="success-banner field-map-workbench__saved" role="status">
            <span>{savedNotice}</span>
            {undo ? (
              <button
                ref={undoButtonRef}
                type="button"
                className="button button--secondary"
                disabled={!online || undoPending}
                onClick={() => void handleUndo()}
              >
                <Undo2 aria-hidden="true" />
                {undoPending ? "Restoring..." : "Undo"}
              </button>
            ) : null}
            {offerNextWaiting && nextWaitingId ? (
              <button
                type="button"
                className="button button--secondary"
                onClick={() => onSelectBoundary(nextWaitingId)}
              >
                Next waiting plot
                <ArrowRight aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}
      </section>

      {orderedVersions.length >= 2 ? (
        <div className="boundaries-map__overlap" role="group" aria-label="Survey history">
          <p className="boundaries-map__overlap-title">
            {orderedVersions.length} surveys (newest first)
          </p>
          <div className="boundaries-map__overlap-list">
            {orderedVersions.map((item, index) => {
              const id = String(item.properties.id);
              const itemStatus = fieldMapStatus(item);
              const isActive = item.properties.id === feature.properties.id;
              return (
                <button
                  key={id}
                  type="button"
                  className="boundaries-map__overlap-pill"
                  aria-pressed={isActive}
                  onClick={() => onSelectBoundary(id)}
                >
                  <span className="boundaries-map__overlap-name">{fieldMapName(item)}</span>
                  {index === 0 ? <span className="field-map-badge field-map-badge--latest">Latest</span> : null}
                  <time className="boundaries-map__overlap-time" dateTime={item.properties.capturedAt}>
                    {formatDateTime(item.properties.capturedAt)}
                  </time>
                  <span className={`field-map-badge field-map-badge--${itemStatus}`}>
                    {FIELD_MAP_COMPACT_STATUS_LABEL[itemStatus]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <dl className="field-map-workbench__details">
        <div>
          <dt>Captured</dt>
          <dd>
            <time dateTime={feature.properties.capturedAt}>
              {formatDateTime(feature.properties.capturedAt)}
            </time>
          </dd>
        </div>
        <div>
          <dt>Area · device-reported</dt>
          <dd>{formatAreaHectares(feature.properties.areaSqm / 10_000)}</dd>
        </div>
        <div>
          <dt>Damage · device-reported</dt>
          <dd>
            {confirmedZero
              ? "0 ha (none found) · 0%"
              : affectedMeasured
                ? formatMeasuredArea(feature.properties.affectedAreaSqm! / 10_000, "measured")
                : feature.properties.affectedAreas.length > 0
                  ? `${feature.properties.affectedAreas.length} drawn`
                  : "Not measured"}
          </dd>
        </div>
        {!confirmedZero && affectedPct !== null ? (
          <div>
            <dt>% affected</dt>
            <dd>
              {formatMeasuredPercent(affectedPct, "measured", {
                positiveArea: (feature.properties.affectedAreaSqm ?? 0) > 0,
              })}
            </dd>
          </div>
        ) : null}
        <div>
          <dt>Inspector</dt>
          <dd>{feature.properties.inspector.name}</dd>
        </div>
        {gpsInsideSelected !== null ? (
          <div>
            <dt>Case GPS pin</dt>
            <dd className={`field-map-workbench__gps${gpsInsideSelected ? "" : " field-map-workbench__gps--outside"}`}>
              <MapPin aria-hidden="true" />
              {gpsInsideSelected ? "Case location is inside this plot" : "Case location is outside this plot"}
            </dd>
          </div>
        ) : null}
      </dl>

      {(reusedFromId !== null && reusedFromId !== undefined) || newerSurveyIds.length > 0 ? (
        <div className="boundaries-map__lineage">
          {reusedFromId !== null && reusedFromId !== undefined ? (
            <p>Reused plot outline from Map {reusedFromId}</p>
          ) : null}
          {newerSurveyIds.length > 0 ? (
            <p>Newer survey exists: {newerSurveyIds.map((id) => `Map ${id}`).join(", ")}</p>
          ) : null}
        </div>
      ) : null}
    </aside>
  );
}
