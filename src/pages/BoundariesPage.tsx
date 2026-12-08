import { useCallback, useMemo, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { ZodError } from "zod";
import { ApiError, isApiConnectionError } from "../api/ApiError";
import { routes } from "../app/routes";
import { BoundariesList } from "../components/boundaries/BoundariesList";
import { BoundariesMap, type FocusedCaseLocation } from "../components/boundaries/BoundariesMap";
import { detectCrossCaseOverlaps } from "../components/boundaries/boundaryGeometry";
import {
  boundaryNeedsLookup,
  boundarySelectionState,
  type BoundaryLookup,
} from "../components/boundaries/boundarySelection";
import { caseReviewState, nextWaitingPlotId } from "../components/boundaries/fieldMapNavigation";
import { groupFieldSurveys, summarizeCaseFieldMaps, summarizeFieldMapTriage } from "../components/boundaries/fieldMapFreshness";
import { FieldMapFilters, type FieldMapLayerToggles } from "../components/boundaries/FieldMapFilters";
import {
  fieldMapFiltersActive,
  fieldMapInspectors,
  filterFieldMaps,
  primaryCase,
  type FieldMapFilters as Filters,
  type FieldMapStatusFilter,
} from "../components/boundaries/fieldMapStatus";
import { FieldMapSummaryStrip } from "../components/boundaries/FieldMapSummaryStrip";
import { parseFieldMapFilters, writeFieldMapFilters } from "../components/boundaries/fieldMapUrlState";
import { FieldMapWorkbench } from "../components/boundaries/FieldMapWorkbench";
import { useFieldMapShortcuts } from "../components/boundaries/useFieldMapShortcuts";
import { PageContent, PageHeader } from "../components/layout/Page";
import { WorkspaceFreshness } from "../components/layout/WorkspaceFreshness";
import {
  createReturnContext,
  readReturnContext,
} from "../components/navigation/mapNavigationContext";
import { Button } from "../components/ui/Button";
import { ErrorState, LoadingState } from "../components/ui/States";
import { env } from "../config/env";
import {
  FIELD_SURVEYS_MAX_LIMIT,
  type FieldSurveyBoundaryFeature,
} from "../domain/fieldSurvey.types";
import { useFieldSurveyById, useFieldSurveys, useFieldSurveysByIds } from "../hooks/fieldSurveys";
import { useReport } from "../hooks/useReports";
import { formatDateTime } from "../lib/formatters";
import {
  apiEndpointDetail,
  serviceUnreachableMessage,
  serviceUnreachableWhileShowingData,
} from "../lib/serviceMessages";
import "../styles/field-map-navigation.css";

function isAccessDeniedError(error: unknown) {
  return error instanceof ApiError && error.status === 403;
}

function isUnauthorizedError(error: unknown) {
  return error instanceof ApiError && error.status === 401;
}

function isRateLimitedError(error: unknown) {
  return error instanceof ApiError && error.status === 429;
}

function errorMessage(error: unknown) {
  if (isAccessDeniedError(error)) return "Your account does not have access to field boundaries.";
  if (isUnauthorizedError(error)) return "Your office session has expired. Sign in to view field boundaries.";
  if (isRateLimitedError(error)) return "Field boundaries are receiving too many requests. Wait a moment, then try again.";
  if (error instanceof ZodError) return "CaneGuard returned an unexpected boundary format. Refresh after the service is corrected.";
  if (isApiConnectionError(error)) return serviceUnreachableMessage;
  return "Field boundaries are unavailable. Please try again.";
}

function caseContextErrorMessage(error: unknown) {
  if (isAccessDeniedError(error)) return "You do not have permission to view this case's details.";
  if (error instanceof ApiError && error.status === 404) return "This case was not found.";
  if (isApiConnectionError(error)) return serviceUnreachableMessage;
  return "Case details could not be loaded right now.";
}

function dedupeFeatures(features: FieldSurveyBoundaryFeature[]): FieldSurveyBoundaryFeature[] {
  const seen = new Set<string>();
  const result: FieldSurveyBoundaryFeature[] = [];
  for (const feature of features) {
    const id = String(feature.properties.id);
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(feature);
  }
  return result;
}

export function BoundariesPage({ embedded = false }: { embedded?: boolean }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const query = useFieldSurveys(FIELD_SURVEYS_MAX_LIMIT);
  const filters = useMemo(() => parseFieldMapFilters(searchParams), [searchParams]);
  const [selectedFromMapId, setSelectedFromMapId] = useState<string | null>(null);
  const [dismissedAutoSelectReport, setDismissedAutoSelectReport] = useState<string | null>(null);
  const [hoveredBoundaryId, setHoveredBoundaryId] = useState<string | null>(null);
  const [casesRequestedFor, setCasesRequestedFor] = useState<string | null>(null);
  const clearCasesRequest = useCallback(() => setCasesRequestedFor(null), []);
  const [compareSelection, setCompareSelection] = useState<{ baseId: string; targetId: string } | null>(null);
  const [layers, setLayers] = useState<FieldMapLayerToggles>({
    showDamage: true,
    showCasePins: true,
    isolateSelected: false,
  });

  const reportParam = searchParams.get("report")?.trim() || null;
  const reportQuery = useReport(reportParam ?? "");
  const focusedReport = reportParam && reportQuery.data ? reportQuery.data : null;
  const caseSummary = useMemo(
    () => (focusedReport ? summarizeCaseFieldMaps(focusedReport) : null),
    [focusedReport],
  );
  const casePlotIds = useMemo(
    () => (caseSummary ? caseSummary.plots.map((plot) => String(plot.fieldSurveyId)) : []),
    [caseSummary],
  );
  const casePlotIdSet = useMemo(() => new Set(casePlotIds), [casePlotIds]);

  const accessDenied = isAccessDeniedError(query.error);
  const unauthenticated = isUnauthorizedError(query.error);
  const cannotDisplayCachedData = accessDenied || unauthenticated;
  const data = cannotDisplayCachedData ? undefined : query.data;
  const hasCachedData = Boolean(query.data);

  const missingCasePlotIds = useMemo(() => {
    if (!data || casePlotIds.length === 0) return [];
    const loadedIds = new Set(data.features.map((feature) => String(feature.properties.id)));
    return casePlotIds.filter((id) => !loadedIds.has(id));
  }, [data, casePlotIds]);
  const caseExtraSurveys = useFieldSurveysByIds(missingCasePlotIds);

  const boundaryParam = searchParams.get("boundary");
  const autoBoundaryId = !boundaryParam
    && reportParam
    && caseSummary?.primaryBoundaryId !== null
    && caseSummary?.primaryBoundaryId !== undefined
    && dismissedAutoSelectReport !== reportParam
    ? String(caseSummary.primaryBoundaryId)
    : null;
  const effectiveBoundaryId = boundaryParam ?? autoBoundaryId;

  const loadedFeature = effectiveBoundaryId && data
    ? data.features.find((feature) => String(feature.properties.id) === effectiveBoundaryId) ?? null
    : null;
  const caseExtraFeature = effectiveBoundaryId
    ? caseExtraSurveys.featuresById.get(effectiveBoundaryId) ?? null
    : null;

  // A boundary older than the newest page is fetched by its number, so every
  // boundary the office can link to is also one the viewer can open. The lookup
  // target survives a refresh or a failed refresh once the newest page has been
  // shown, and drops only when there is nothing to display.
  const handledByCaseLookup = effectiveBoundaryId !== null && missingCasePlotIds.includes(effectiveBoundaryId);
  const lookupId = !handledByCaseLookup && boundaryNeedsLookup(effectiveBoundaryId, loadedFeature, data !== undefined)
    ? effectiveBoundaryId
    : null;
  const lookup = useFieldSurveyById(lookupId);
  const selectedFeature = loadedFeature ?? caseExtraFeature ?? lookup.feature;

  let lookupStatus: BoundaryLookup = "idle";
  if (handledByCaseLookup && effectiveBoundaryId !== null) {
    const idx = missingCasePlotIds.indexOf(effectiveBoundaryId);
    const plotQuery = caseExtraSurveys.queries[idx];
    if (!plotQuery) lookupStatus = "loading";
    else if (plotQuery.isError) lookupStatus = "error";
    else if (plotQuery.isSuccess && !plotQuery.isFetching) lookupStatus = "done";
    else lookupStatus = "loading";
  } else if (lookupId !== null) {
    lookupStatus = lookup.query.isError
      ? "error"
      : lookup.query.isSuccess && !lookup.query.isFetching
        ? "done"
        : "loading";
  }

  const selectedBoundaryId = selectedFeature ? effectiveBoundaryId : null;
  const selectionState = boundarySelectionState({
    requestedId: effectiveBoundaryId,
    feature: selectedFeature,
    lookup: lookupStatus,
    openedOnMap: selectedBoundaryId !== null && selectedFromMapId === selectedBoundaryId,
  });

  const selectedPrimaryCaseUuid = !reportParam && selectedFeature
    ? primaryCase(selectedFeature)?.uuid ?? ""
    : "";
  const selectedCaseReportQuery = useReport(selectedPrimaryCaseUuid);
  const pinReport = focusedReport ?? (selectedPrimaryCaseUuid && selectedCaseReportQuery.data ? selectedCaseReportQuery.data : null);

  const loadedAt = query.dataUpdatedAt ?? 0;
  const inspectors = useMemo(() => fieldMapInspectors(data?.features ?? []), [data]);

  const allLoadedGroups = useMemo(
    () => groupFieldSurveys(data?.features ?? []),
    [data],
  );
  const allCrossCaseOverlaps = useMemo(
    () => detectCrossCaseOverlaps(allLoadedGroups.map((group) => group[0])),
    [allLoadedGroups],
  );
  const overlappingBoundaryIds = useMemo(
    () =>
      new Set(
        allCrossCaseOverlaps.flatMap((pair) => [
          String(pair.first.properties.id),
          String(pair.second.properties.id),
        ]),
      ),
    [allCrossCaseOverlaps],
  );
  const triageSummary = useMemo(
    () => summarizeFieldMapTriage(data?.features ?? [], allCrossCaseOverlaps),
    [data, allCrossCaseOverlaps],
  );

  // A map opened by number or focused by case stays visible even when the filters would hide it.
  const visible = useMemo(() => {
    if (!data) return undefined;
    // "Last N days" counts back from when the maps were last loaded.
    const matching = filterFieldMaps(data.features, filters, loadedAt, overlappingBoundaryIds);
    const matchingSet = new Set(matching.map((feature) => String(feature.properties.id)));
    const kept = data.features.filter((feature) => {
      const id = String(feature.properties.id);
      if (matchingSet.has(id)) return true;
      if (loadedFeature && feature === loadedFeature) return true;
      return casePlotIdSet.has(id);
    });
    return { ...data, features: kept };
  }, [data, filters, loadedAt, overlappingBoundaryIds, loadedFeature, casePlotIdSet]);

  const mapData = useMemo(() => {
    if (!visible) return undefined;
    const extras: FieldSurveyBoundaryFeature[] = [...caseExtraSurveys.features];
    if (selectedFeature && !loadedFeature) extras.push(selectedFeature);
    if (extras.length === 0) return visible;
    return { ...visible, features: dedupeFeatures([...visible.features, ...extras]) };
  }, [visible, caseExtraSurveys.features, selectedFeature, loadedFeature]);

  const allWorkbenchFeatures = useMemo(() => {
    const base = data?.features ?? [];
    const extras: FieldSurveyBoundaryFeature[] = [...caseExtraSurveys.features];
    if (selectedFeature && !loadedFeature) extras.push(selectedFeature);
    return extras.length === 0 ? base : dedupeFeatures([...base, ...extras]);
  }, [data, caseExtraSurveys.features, selectedFeature, loadedFeature]);

  const selectedGroupMembers = useMemo(() => {
    if (!selectedFeature) return [];
    const group = allLoadedGroups.find((items) =>
      items.some((item) => item.properties.id === selectedFeature.properties.id),
    );
    return group ?? [selectedFeature];
  }, [allLoadedGroups, selectedFeature]);

  const compareTargetId = selectedBoundaryId && compareSelection?.baseId === selectedBoundaryId
    ? compareSelection.targetId
    : null;
  const compareFeature = useMemo(() => {
    if (!compareTargetId) return null;
    return allWorkbenchFeatures.find((item) => String(item.properties.id) === compareTargetId) ?? null;
  }, [allWorkbenchFeatures, compareTargetId]);

  const focusedCaseLocation = useMemo<FocusedCaseLocation | null>(() => {
    if (!pinReport || pinReport.locationUnavailable) return null;
    if (
      typeof pinReport.finalLatitude !== "number"
      || !Number.isFinite(pinReport.finalLatitude)
      || typeof pinReport.finalLongitude !== "number"
      || !Number.isFinite(pinReport.finalLongitude)
    ) {
      return null;
    }
    return {
      longitude: pinReport.finalLongitude,
      latitude: pinReport.finalLatitude,
      referenceCode: pinReport.referenceCode,
    };
  }, [pinReport]);

  const currentUrl = `${location.pathname}${location.search}` || `${routes.monitoring}?view=boundaries`;
  const currentReturnContext = useMemo(
    () => createReturnContext(currentUrl, "Field maps"),
    [currentUrl],
  );

  const stateReturn = readReturnContext(location.state);
  const backTarget = reportParam
    ? stateReturn
      ? {
          to: stateReturn.to,
          label: stateReturn.label.replace(/^Back to\s+/i, ""),
        }
      : {
          to: routes.reportDetail(reportParam),
          label: focusedReport ? `Case ${focusedReport.referenceCode}` : "Case",
        }
    : null;

  const updateFilters = (nextFilters: Filters) => {
    setSearchParams(writeFieldMapFilters(searchParams, nextFilters));
  };

  const selectTriageStatus = (status: FieldMapStatusFilter) => {
    updateFilters({ ...filters, status });
  };

  const updateBoundaryParam = (id: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (id) next.set("boundary", id);
    else next.delete("boundary");
    setSearchParams(next, { replace: true });
  };

  const selectFromList = (id: string) => {
    setDismissedAutoSelectReport(null);
    setSelectedFromMapId(null);
    setCompareSelection(null);
    updateBoundaryParam(id);
  };

  const selectFromMap = (id: string) => {
    setDismissedAutoSelectReport(null);
    setSelectedFromMapId(id);
    setCompareSelection(null);
    updateBoundaryParam(id);
  };

  const clearSelection = () => {
    setSelectedFromMapId(null);
    setCompareSelection(null);
    if (reportParam) setDismissedAutoSelectReport(reportParam);
    updateBoundaryParam(null);
  };

  const clearCaseFocus = () => {
    setDismissedAutoSelectReport(null);
    setCompareSelection(null);
    const next = new URLSearchParams(searchParams);
    next.delete("report");
    // The boundary a case focused is part of that focus; leaving it would keep it selected.
    next.delete("boundary");
    setSearchParams(next);
  };

  const showLinkedCases = (id: string) => {
    selectFromList(id);
    setCasesRequestedFor(id);
  };

  // Stepping follows the list as filtered on screen.
  const listedIds = (visible?.features ?? []).map((feature) => String(feature.properties.id));
  const stepIndex = selectedBoundaryId ? listedIds.indexOf(selectedBoundaryId) : -1;
  const previousId = stepIndex > 0 ? listedIds[stepIndex - 1] : null;
  const nextId = stepIndex >= 0 ? listedIds[stepIndex + 1] ?? null : null;
  const nextWaitingId = selectedBoundaryId && data
    ? nextWaitingPlotId(data.features, filters, loadedAt, selectedBoundaryId)
    : null;

  useFieldMapShortcuts(selectedFeature !== null, {
    onPrevious: () => {
      if (previousId) selectFromList(previousId);
    },
    onNext: () => {
      if (nextId) selectFromList(nextId);
    },
    onReview: () => {
      const linkedCase = selectedFeature ? primaryCase(selectedFeature) : null;
      if (!selectedFeature || !linkedCase) return;
      navigate(routes.reportDetail(linkedCase.uuid), {
        state: caseReviewState(selectedFeature, linkedCase.uuid, currentUrl),
      });
    },
    onClose: clearSelection,
  });

  const handleChangeCompareTarget = (targetId: string | null) => {
    if (!selectedBoundaryId || !targetId) {
      setCompareSelection(null);
      return;
    }
    setCompareSelection({ baseId: selectedBoundaryId, targetId });
  };

  return (
    <PageContent className={embedded ? "page-content--embedded" : ""}>
      {!embedded ? (
        <PageHeader
          title="Field maps"
          description="Plots the inspectors measured, newest first."
          actions={(
            <Button
              variant="secondary"
              icon={<RefreshCw aria-hidden="true" className={query.isFetching ? "spin" : undefined} />}
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              {query.isFetching ? "Refreshing field maps" : "Refresh field maps"}
            </Button>
          )}
        />
      ) : null}
      <WorkspaceFreshness
        updatedAt={cannotDisplayCachedData ? undefined : query.dataUpdatedAt}
        fetching={query.isFetching && Boolean(data)}
        refreshFailed={Boolean(query.isRefetchError) && hasCachedData && !cannotDisplayCachedData}
        onRetry={() => void query.refetch()}
      />
      {reportParam ? (
        <section className="case-context-strip" aria-label="Focused case context">
          <div className="case-context-strip__top">
            <div className="case-context-strip__nav">
              {backTarget ? (
                <Link className="case-context-strip__back" to={backTarget.to}>
                  <ArrowLeft aria-hidden="true" />
                  <span>Back to {backTarget.label}</span>
                </Link>
              ) : null}
              {focusedReport ? (
                <div className="case-context-strip__identity">
                  <strong className="case-context-strip__ref">{focusedReport.referenceCode}</strong>
                  <span className="case-context-strip__barangay">{focusedReport.barangay}</span>
                </div>
              ) : null}
            </div>
            <Button type="button" variant="quiet" onClick={clearCaseFocus}>
              Clear case focus
            </Button>
          </div>
          {reportQuery.isPending && !focusedReport ? (
            <p className="case-context-strip__loading" role="status">Loading case context...</p>
          ) : null}
          {reportQuery.isError && !focusedReport ? (
            <p className="case-context-strip__error" role="alert">
              {caseContextErrorMessage(reportQuery.error)}
            </p>
          ) : null}
          {caseSummary?.pendingSync ? (
            <p className="case-context-strip__status" role="status">
              The inspector&apos;s field map is still on their phone. It appears here once it syncs.
            </p>
          ) : caseSummary?.state === "none" ? (
            <p className="case-context-strip__status" role="status">
              No field map linked to this case yet.
            </p>
          ) : null}
          {caseSummary?.newerWaitingPlot ? (
            <p className="case-context-strip__callout" role="status">
              Newer measurement waiting for confirmation
            </p>
          ) : null}
          {caseSummary && caseSummary.plots.length > 1 ? (
            <div className="case-context-strip__plots" role="group" aria-label="Case field map plots">
              {caseSummary.plots.map((plot) => {
                const plotId = String(plot.fieldSurveyId);
                const isLatest = plot.fieldSurveyId === caseSummary.latestBoundaryId;
                const isSelected = effectiveBoundaryId === plotId;
                const plotName = plot.label || `Map ${plot.fieldSurveyId}`;
                return (
                  <button
                    key={plotId}
                    type="button"
                    className="case-context-strip__plot-btn"
                    aria-pressed={isSelected}
                    onClick={() => selectFromList(plotId)}
                  >
                    <span className="case-context-strip__plot-name">{plotName}</span>
                    {isLatest ? (
                      <span className="field-map-badge field-map-badge--latest">Latest</span>
                    ) : null}
                    <time className="case-context-strip__plot-time" dateTime={plot.capturedAt}>
                      {formatDateTime(plot.capturedAt)}
                    </time>
                    <span className={`field-map-badge field-map-badge--${plot.status}`}>
                      {plot.status === "confirmed" ? "Confirmed" : "Waiting"}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </section>
      ) : null}
      {query.isRefetchError && hasCachedData && !cannotDisplayCachedData ? (
        <p className="queue-refresh-warning" role="alert">
          {query.error instanceof ZodError
            ? "CaneGuard returned an unexpected boundary format. Refresh after the service is corrected. The most recently loaded boundaries are still shown and may be stale."
            : isApiConnectionError(query.error)
              ? serviceUnreachableWhileShowingData
              : "The latest boundary refresh failed. The most recently loaded boundaries are still shown and may be stale."}
        </p>
      ) : null}
      {selectionState === "missing" && !caseSummary?.pendingSync ? (
        <p className="queue-refresh-status" role="status">
          Boundary {effectiveBoundaryId} was not found.
        </p>
      ) : null}
      {selectionState === "unavailable" ? (
        <p className="queue-refresh-warning" role="alert">
          Boundary {effectiveBoundaryId} could not be loaded. Try again in a moment.
        </p>
      ) : null}
      {query.isPending && !data ? <LoadingState message="Loading field boundaries..." /> : null}
      {query.isError && !data ? (
        <ErrorState
          message={errorMessage(query.error)}
          detail={isApiConnectionError(query.error) ? apiEndpointDetail(env.apiBaseUrl) : undefined}
          onRetry={() => void query.refetch()}
        />
      ) : null}
      {data ? (
        <div className="boundaries-workspace boundaries-workspace--onepage" data-selection-state={selectionState}>
          <div className="field-map-command-bar">
            <FieldMapSummaryStrip
              summary={triageSummary}
              activeStatus={filters.status}
              onSelectStatus={selectTriageStatus}
            />
            <FieldMapFilters
              filters={filters}
              inspectors={inspectors}
              shown={visible?.features.length ?? 0}
              loaded={data.features.length}
              onChange={updateFilters}
              layers={layers}
              hasSelection={selectedFeature !== null}
              onChangeLayers={setLayers}
            />
          </div>
          <div className={`field-map-stage${selectedFeature ? " is-inspecting" : ""}`}>
            <div className="field-map-stage__list">
              <BoundariesList
                data={visible ?? data}
                loadedCount={data.features.length}
                filtered={fieldMapFiltersActive(filters)}
                selectedBoundaryId={selectedBoundaryId}
                hoveredBoundaryId={hoveredBoundaryId}
                onSelect={selectFromList}
                onHover={setHoveredBoundaryId}
                onShowCases={showLinkedCases}
                onLinkCase={selectFromList}
                isFetching={query.isFetching}
                onRefresh={embedded ? () => void query.refetch() : undefined}
                returnContext={currentReturnContext}
              />
            </div>
            <div className="field-map-stage__map">
              <BoundariesMap
                data={mapData ?? data}
                selectedBoundaryId={selectedBoundaryId}
                hoveredBoundaryId={hoveredBoundaryId}
                compareFeature={compareFeature}
                highlightedBoundaryIds={casePlotIds}
                focusedCaseLocation={focusedCaseLocation}
                showDamage={layers.showDamage}
                showCasePins={layers.showCasePins}
                isolateSelected={layers.isolateSelected}
                onSelect={selectFromMap}
                onClearSelection={clearSelection}
              />
            </div>
            <div
              className="field-map-stage__inspector"
              aria-hidden={selectedFeature ? undefined : true}
              inert={selectedFeature ? undefined : true}
            >
              {/* Outside the keyed panel so focus stays on a step button between plots. */}
              {stepIndex >= 0 ? (
                <nav className="field-map-stepper" aria-label="Step through field maps">
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Previous plot"
                    aria-keyshortcuts="ArrowUp ArrowLeft K"
                    title="Previous plot (K or up arrow)"
                    aria-disabled={previousId === null}
                    onClick={() => previousId && selectFromList(previousId)}
                  >
                    <ChevronLeft aria-hidden="true" />
                  </button>
                  <span aria-live="polite">{stepIndex + 1} of {listedIds.length}</span>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Next plot"
                    aria-keyshortcuts="ArrowDown ArrowRight J"
                    title="Next plot (J or down arrow)"
                    aria-disabled={nextId === null}
                    onClick={() => nextId && selectFromList(nextId)}
                  >
                    <ChevronRight aria-hidden="true" />
                  </button>
                </nav>
              ) : null}
              {selectedFeature ? (
                <FieldMapWorkbench
                  key={selectedFeature.properties.id}
                  feature={selectedFeature}
                  allFeatures={allWorkbenchFeatures}
                  groupMembers={selectedGroupMembers}
                  crossCaseOverlaps={allCrossCaseOverlaps}
                  compareTargetId={compareTargetId}
                  returnContext={currentReturnContext}
                  nextWaitingId={nextWaitingId}
                  focusCases={casesRequestedFor === selectedBoundaryId}
                  onCasesFocused={clearCasesRequest}
                  onSelectBoundary={selectFromList}
                  onChangeCompareTarget={handleChangeCompareTarget}
                  onClose={clearSelection}
                />
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </PageContent>
  );
}
