import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, ClipboardList, LandPlot, MapPinned, RefreshCw } from "lucide-react";
import { lazy, Suspense } from "react";
import type { ReactNode } from "react";
import { Link, Navigate, useLocation, useSearchParams } from "react-router";
import { PageContent, PageHeader } from "../components/layout/Page";
import "./MonitoringWorkspacePage.css";
import { MonitoringCalendar } from "../components/reports/MonitoringCalendar";
import { Button } from "../components/ui/Button";
import { LoadingState } from "../components/ui/States";
import { FieldOperationsPage } from "./FieldOperationsPage";
import {
  monitoringViewFromUrl,
  legacyRegisterRedirect,
  monitoringViewLink,
  scopeNoticeMessage,
  type WorkspaceView,
} from "./workspaceScope";

const FieldValidationMapPage = lazy(() =>
  import("./FieldValidationMapPage").then(({ FieldValidationMapPage: Page }) => ({ default: Page })),
);
const BoundariesPage = lazy(() =>
  import("./BoundariesPage").then(({ BoundariesPage: Page }) => ({ default: Page })),
);

const views: Array<{ key: WorkspaceView; label: string; icon: ReactNode }> = [
  { key: "field-operations", label: "Assignments", icon: <ClipboardList aria-hidden="true" /> },
  { key: "calendar", label: "Calendar", icon: <CalendarDays aria-hidden="true" /> },
  { key: "map", label: "Map", icon: <MapPinned aria-hidden="true" /> },
  { key: "boundaries", label: "Field maps", icon: <LandPlot aria-hidden="true" /> },
];

/**
 * Field visits: Assignments, Calendar, Map and Field maps. The case list is
 * Cases (/reports), so a legacy `view=register` link, or a bare link carrying
 * state only the list honors, is sent there with its filters.
 */
export function MonitoringWorkspacePage() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const queryClient = useQueryClient();
  // Embedded views hide their own header, so one Refresh covers whichever is open.
  const fetching = useIsFetching({ predicate: (query) => query.isActive() }) > 0;
  const view = monitoringViewFromUrl(searchParams);
  if (view === "register") return <Navigate to={legacyRegisterRedirect(searchParams)} replace />;
  // Navigation state survives Back/Forward, so the removed-filter notice lasts
  // exactly as long as the scope change it explains.
  const scopeNotice = scopeNoticeMessage(
    (location.state as { scopeNotice?: string[] } | null)?.scopeNotice ?? [],
  );

  return (
    <PageContent className="field-visits-page">
      <PageHeader
        title="Field visits"
        actions={(
          <Button
            variant="secondary"
            icon={<RefreshCw aria-hidden="true" className={fetching ? "spin" : undefined} />}
            disabled={fetching}
            onClick={() => void queryClient.refetchQueries({ type: "active" })}
          >
            {fetching ? "Refreshing" : "Refresh"}
          </Button>
        )}
      />
      <nav className="monitoring-workspace-tabs" aria-label="Field visit views">
        <span className="monitoring-workspace-tabs__label">Workspace views</span>
        {views.map(({ key, label, icon }) => {
          const link = monitoringViewLink(key, searchParams);
          return (
            <Link
              key={key}
              to={link.to}
              state={link.removed.length > 0 ? { scopeNotice: link.removed } : undefined}
              className={view === key ? "is-active" : undefined}
              aria-current={view === key ? "page" : undefined}
            >
              {icon}<span>{label}</span>
            </Link>
          );
        })}
      </nav>
      {scopeNotice ? <p className="queue-refresh-warning" role="status">{scopeNotice}</p> : null}
      {view === "calendar" ? <MonitoringCalendar /> : null}
      {view === "map" ? (
        <Suspense fallback={<LoadingState message="Loading the monitoring map..." />}>
          <FieldValidationMapPage embedded />
        </Suspense>
      ) : null}
      {view === "field-operations" ? <FieldOperationsPage embedded /> : null}
      {view === "boundaries" ? (
        <Suspense fallback={<LoadingState message="Loading field maps..." />}>
          <BoundariesPage embedded />
        </Suspense>
      ) : null}
    </PageContent>
  );
}
