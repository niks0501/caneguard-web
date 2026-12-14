import { AlarmClock, ClipboardCheck, ClipboardList, RefreshCw, UserPlus, type LucideIcon } from "lucide-react";
import { use, useEffect, useState } from "react";
import { AuthContext } from "../auth/auth.context";
import { isNewSinceLastLook, latestActivityAt, readTodoLastLook, saveTodoLastLook, waitingLabel } from "./todoLastLook";
import { partitionTodoLanes } from "./todoLanes";
import { ApiError, isApiConnectionError } from "../api/ApiError";
import { Link, useLocation } from "react-router";
import type { MouseEvent } from "react";
import { SendSomeoneDrawer } from "../components/fieldValidation/SendSomeoneDrawer";
import { fieldWorkloadItemFromReport, mergeFieldWorkload } from "../domain/fieldOperations";
import { manilaDateAt } from "../domain/reportingTime";
import type { ReviewQueueContext } from "../components/reports/reviewQueueContext";
import { PageContent, PageHeader } from "../components/layout/Page";
import "./TodoPage.css";
import { WorkspaceFreshness } from "../components/layout/WorkspaceFreshness";
import { oldestServerReadAt } from "../hooks/oldestServerRead";
import { DetailRequestTag } from "../components/reports/QueueRowCells";
import { Button } from "../components/ui/Button";
import { ErrorState, LoadingState } from "../components/ui/States";
import { followUpOutcomeLabels } from "../domain/report.metadata";
import type { DiseaseReport, FollowUpOutcome } from "../domain/report.types";
import { useReportsQueue } from "../hooks/useReports";
import { routes, type TodoLane } from "../app/routes";
import { formatCalendarDate, formatDateTime } from "../lib/formatters";
import { env } from "../config/env";
import { apiEndpointDetail, serviceUnreachableMessage, serviceUnreachableWhileShowingData } from "../lib/serviceMessages";

function outcomeLabel(outcome: FollowUpOutcome | null | undefined) {
  return outcome ? followUpOutcomeLabels[outcome] : "Outcome not recorded";
}

/** Whole office days a target date has been missed; both are Asia/Manila calendar days. */
function daysOverdue(targetDate: string | null | undefined, officeDate: string) {
  if (!targetDate) return 0;
  const days = Math.round((Date.parse(officeDate) - Date.parse(targetDate)) / 86_400_000);
  return Number.isFinite(days) ? Math.max(0, days) : 0;
}

/** Who has the visit and by when, so an assigned card never reads like an unassigned one. */
function assignmentLine(report: DiseaseReport, officeDate: string) {
  const assignment = report.fieldValidationAssignment;
  if (!assignment?.assignee) return null;
  // A visit that came back is done, so its target date is no longer "overdue".
  const returned = report.lifecycle?.fieldValidationState === "completed" || Boolean(assignment.completion);
  const late = returned ? 0 : daysOverdue(assignment.targetVisitDate, officeDate);
  const when = assignment.targetVisitDate ? `visit by ${formatCalendarDate(assignment.targetVisitDate)}` : "visit not scheduled";
  const lateText = late > 0 ? ` · ${late} ${late === 1 ? "day" : "days"} overdue` : "";
  return `With ${assignment.assignee.name} · ${when}${lateText}`;
}

function isRateLimitedError(error: unknown) {
  return error instanceof ApiError && error.status === 429;
}

type QueueRead = Pick<ReturnType<typeof useReportsQueue>, "data" | "isError">;

/** Loading, unavailable and a genuine zero are three different answers. */
function countValue(read: QueueRead, value: number): number | string {
  if (read.data) return value;
  if (read.isError) return "Unavailable";
  return "—";
}

/** `drawer` rows open the assign drawer on a plain click; the link stays for new tabs. */
interface TodoAction { label: string; to: string; state?: Record<string, unknown>; drawer?: boolean; secondary?: { label: string; to: string } }

/** A plain left click opens the drawer; modified clicks keep the link's normal behaviour. */
function openDrawerOnPlainClick(open: () => void) {
  return (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    open();
  };
}

function TodoCard({ report, queueContext, action, isNew, officeDate, onAssign }: {
  report: DiseaseReport; queueContext: ReviewQueueContext; action: TodoAction; isNew: boolean; officeDate: string;
  onAssign: (report: DiseaseReport) => void;
}) {
  const openDrawer = openDrawerOnPlainClick(() => onAssign(report));
  const waiting = waitingLabel(report.submittedAt);
  const outcome = report.latestValidation?.followUpOutcome;
  const visited = Boolean(report.latestValidation) || report.lifecycle?.fieldValidationState === "completed";
  // The chip already says "Not visited"; an unvisited row carries no second line.
  const summary = report.latestValidation?.finding ?? (visited ? "Field evidence is ready for office assessment." : null);
  const assignment = assignmentLine(report, officeDate);
  return (
    <article className="needs-assessment-row">
      <div className="needs-assessment-row__identity">
        <Link className="report-link" to={routes.reportDetail(report.uuid)} state={{ reviewQueue: queueContext }}>
          <strong>{report.referenceCode}</strong>{" "}
          {report.priority ? <span className="queue-tag queue-tag--note">Priority</span> : null}
          {isNew ? <span className="todo-new-dot" role="img" aria-label="New since your last visit" /> : null}
        </Link>
        <span>{report.farmReference ?? report.barangay}</span>
        <span className="table-secondary">{report.barangay}{report.municipality ? ` · ${report.municipality}` : ""}</span>
      </div>
      <div className="needs-assessment-row__outcome">
        <span className={`outcome-pill outcome-pill--${outcome ?? "missing"}`}>{visited ? outcomeLabel(outcome) : "Not visited"}</span>
        {report.detailRequestFlag ? <DetailRequestTag flag={report.detailRequestFlag} /> : null}
        {report.latestValidation?.visitedAt ? <span className="table-secondary">Visited {formatDateTime(report.latestValidation.visitedAt)}</span> : null}
        {waiting ? <span className="table-secondary todo-waiting">{waiting}</span> : null}
        {assignment ? <span className="table-secondary todo-assignment">{assignment}</span> : null}
      </div>
      {summary ? <p>{summary}</p> : null}
      <div className="needs-assessment-row__actions">
        {action.secondary ? <Link className="report-link" to={action.secondary.to} state={{ reviewQueue: queueContext }}>{action.secondary.label}</Link> : null}
        <Link className="button button--primary button--small" to={action.to} state={{ reviewQueue: queueContext, ...action.state }} onClick={action.drawer ? openDrawer : undefined}>{action.label}</Link>
      </div>
    </article>
  );
}

interface TodoLaneData {
  key: TodoLane;
  title: string;
  icon: LucideIcon;
  reports: DiseaseReport[];
  /** The one line a lane with no cards folds into. */
  empty: string;
  /** The bounded queue read behind this lane stopped at its boundary. */
  truncated?: boolean;
  action: (report: DiseaseReport) => TodoAction;
}

/** One line stating where a bounded queue read stopped. */
function QueueBoundary({ title, loaded, total }: { title: string; loaded: number; total: number }) {
  return (
    <p className="queue-refresh-warning" role="status">
      The {title} queue loaded the first {loaded} of {total} matching cases, so this list may be incomplete.
    </p>
  );
}

function TodoLaneSection({ lane, lastLook, officeDate, onAssign }: { lane: TodoLaneData; lastLook: number | null; officeDate: string; onAssign: (report: DiseaseReport) => void }) {
  const location = useLocation();
  const Icon = lane.icon;
  const headingId = `todo-${lane.key}-heading`;
  return (
    <section id={`lane-${lane.key}`} className="needs-assessment-group" aria-labelledby={headingId}>
      <div className="needs-assessment-group__heading">
        <h2 id={headingId}><Icon aria-hidden="true" /> {lane.title}</h2>
        <strong className="needs-assessment-count">{lane.reports.length}</strong>
      </div>
      {lane.reports.length === 0 ? <p className="needs-assessment-folded">{lane.empty}</p> : (
        <div className="needs-assessment-list">
          {lane.reports.map((report) => (
            <TodoCard
              key={report.uuid}
              report={report}
              action={lane.action(report)}
              isNew={isNewSinceLastLook(latestActivityAt(report), lastLook)}
              officeDate={officeDate}
              onAssign={onAssign}
              queueContext={{
                returnTo: `${location.pathname}${location.search}`, filters: {},
                remainingIds: lane.reports.slice(lane.reports.findIndex((entry) => entry.uuid === report.uuid) + 1).map((entry) => entry.uuid),
                reviewedIds: [], snapshotOnly: true,
                loadedPosition: lane.reports.findIndex((entry) => entry.uuid === report.uuid) + 1,
                ...(lane.truncated ? { snapshotTruncated: true } : {}),
              }}
            />
          ))}
        </div>
      )}
    </section>
  );
}

export function TodoPage() {
  // Complete bounded reads: a queue is never described by its first page alone.
  const awaitingQuery = useReportsQueue({ queue: "needs_review", sort: "oldest" });
  const visitQuery = useReportsQueue({ queue: "needs_visit", sort: "oldest" });
  const overdueQuery = useReportsQueue({ queue: "follow_up_due", sort: "due_soonest" });
  const noActiveWorkQuery = useReportsQueue({ queue: "unverified_no_active_work", sort: "oldest" });

  // The four server reads overlap, so the lanes are partitioned here: a case
  // sits in exactly one lane and the four counts add up to the backlog.
  const officeDate = manilaDateAt();
  const lanesLoaded = Boolean(awaitingQuery.data && visitQuery.data && overdueQuery.data && noActiveWorkQuery.data);
  const partition = partitionTodoLanes({
    awaiting: awaitingQuery.data?.reports ?? [],
    visit: visitQuery.data?.reports ?? [],
    overdue: overdueQuery.data?.reports ?? [],
    noActiveWork: noActiveWorkQuery.data?.reports ?? [],
  });
  const noActiveWorkIds = new Set((noActiveWorkQuery.data?.reports ?? []).map((report) => report.uuid));
  const awaitingLoaded = awaitingQuery.data?.reports.length ?? 0;

  // A truncated read is reported once per queue, attributed to that queue: a
  // group's row count is never paired with a denominator it does not match.
  const awaitingTruncation = awaitingQuery.data?.truncated
    ? { loaded: awaitingLoaded, total: awaitingQuery.data.total }
    : undefined;
  const visitTruncation = visitQuery.data?.truncated
    ? { loaded: visitQuery.data.reports.length, total: visitQuery.data.total }
    : undefined;
  const overdueTruncation = overdueQuery.data?.truncated
    ? { loaded: partition.overdue.length, total: overdueQuery.data.total }
    : undefined;
  const noActiveWorkTruncated = Boolean(noActiveWorkQuery.data?.truncated);

  const lanes: TodoLaneData[] = [
    {
      key: "review", title: "New to Review", icon: ClipboardCheck, reports: partition.review,
      empty: "No new reports are waiting for review.", truncated: Boolean(awaitingTruncation),
      action: (report) => ({ label: "Review", to: routes.reportDetail(report.uuid) }),
    },
    {
      key: "inspector", title: "Needs Inspector", icon: UserPlus, reports: partition.inspector,
      empty: "Every case that needs a visit has an inspector.", truncated: Boolean(visitTruncation || noActiveWorkTruncated),
      // Cases the office already decided on have no visit to assign: open the case to choose the next step.
      action: (report) => noActiveWorkIds.has(report.uuid)
        ? { label: "Open case", to: routes.reportDecision(report.uuid), state: { preselectAction: "field" } }
        : { label: "Assign inspector", to: routes.fieldOperationsForReport(report.uuid), drawer: true },
    },
    {
      key: "overdue", title: "Overdue Visits", icon: AlarmClock, reports: partition.overdue,
      empty: "No open visits are overdue.", truncated: Boolean(overdueTruncation),
      action: (report) => ({
        label: "Reschedule / Reassign", to: routes.fieldOperationsForReport(report.uuid), drawer: true,
        secondary: { label: "Open visit", to: routes.fieldOperationsForReport(report.uuid) },
      }),
    },
    {
      key: "decide", title: "Visit Returned — Decide", icon: ClipboardList, reports: partition.decide,
      empty: "No completed visits are waiting for a decision.", truncated: Boolean(awaitingTruncation),
      action: (report) => ({ label: "Decide", to: routes.reportDecision(report.uuid) }),
    },
  ];
  const ready = !awaitingQuery.isPending && !visitQuery.isPending && !overdueQuery.isPending && !noActiveWorkQuery.isPending;
  // The previous look is fixed for this visit, so dots stay put while the
  // lists refresh. It advances only once fresh lists have been shown: a mount
  // on cached data that is still refetching has not shown anything new yet.
  const viewerId = use(AuthContext)?.user?.uuid ?? "anonymous";
  const [lastLook] = useState(() => readTodoLastLook(viewerId));
  const isRefreshing = awaitingQuery.isFetching || visitQuery.isFetching || overdueQuery.isFetching || noActiveWorkQuery.isFetching;
  const shown = ready && lanesLoaded && !isRefreshing;
  useEffect(() => {
    if (shown) saveTodoLastLook(viewerId);
  }, [shown, viewerId]);
  // The drawer's counts reuse the visit and overdue reads already loaded here.
  const [assigning, setAssigning] = useState<DiseaseReport | null>(null);
  const [assignedNotice, setAssignedNotice] = useState<string | null>(null);
  const workload = mergeFieldWorkload(
    (visitQuery.data?.reports ?? []).map(fieldWorkloadItemFromReport),
    (overdueQuery.data?.reports ?? []).map(fieldWorkloadItemFromReport),
  );
  const { hash } = useLocation();
  useEffect(() => {
    if (!ready || !hash.startsWith("#lane-")) return;
    document.getElementById(hash.slice(1))?.scrollIntoView?.();
  }, [ready, hash]);

  const isLoading = awaitingQuery.isPending || visitQuery.isPending || overdueQuery.isPending || noActiveWorkQuery.isPending;
  const hasInitialError = (awaitingQuery.isError && !awaitingQuery.data)
    || (visitQuery.isError && !visitQuery.data)
    || (overdueQuery.isError && !overdueQuery.data)
    || (noActiveWorkQuery.isError && !noActiveWorkQuery.data);
  const unavailable = awaitingQuery.isError || visitQuery.isError || overdueQuery.isError || noActiveWorkQuery.isError;
  const initialConnectionError = (awaitingQuery.isError && !awaitingQuery.data && isApiConnectionError(awaitingQuery.error))
    || (visitQuery.isError && !visitQuery.data && isApiConnectionError(visitQuery.error))
    || (overdueQuery.isError && !overdueQuery.data && isApiConnectionError(overdueQuery.error))
    || (noActiveWorkQuery.isError && !noActiveWorkQuery.data && isApiConnectionError(noActiveWorkQuery.error));
  const initialRateLimitedError = (awaitingQuery.isError && !awaitingQuery.data && isRateLimitedError(awaitingQuery.error))
    || (visitQuery.isError && !visitQuery.data && isRateLimitedError(visitQuery.error))
    || (overdueQuery.isError && !overdueQuery.data && isRateLimitedError(overdueQuery.error))
    || (noActiveWorkQuery.isError && !noActiveWorkQuery.data && isRateLimitedError(noActiveWorkQuery.error));
  const refetchConnectionError = (awaitingQuery.isRefetchError && isApiConnectionError(awaitingQuery.error))
    || (visitQuery.isRefetchError && isApiConnectionError(visitQuery.error))
    || (overdueQuery.isRefetchError && isApiConnectionError(overdueQuery.error))
    || (noActiveWorkQuery.isRefetchError && isApiConnectionError(noActiveWorkQuery.error));
  const refetchRateLimitedError = (awaitingQuery.isRefetchError && isRateLimitedError(awaitingQuery.error))
    || (visitQuery.isRefetchError && isRateLimitedError(visitQuery.error))
    || (overdueQuery.isRefetchError && isRateLimitedError(overdueQuery.error))
    || (noActiveWorkQuery.isRefetchError && isRateLimitedError(noActiveWorkQuery.error));

  const laneReads: Record<TodoLane, QueueRead[]> = {
    review: [awaitingQuery],
    decide: [awaitingQuery],
    overdue: [overdueQuery],
    inspector: [visitQuery, noActiveWorkQuery, overdueQuery],
  };

  return (
    <PageContent className="todo-page">
      <PageHeader
        title="To do"
        actions={(
          <Button
            variant="secondary"
            icon={<RefreshCw aria-hidden="true" className={isRefreshing ? "spin" : undefined} />}
            disabled={isRefreshing}
            onClick={() => void Promise.all([awaitingQuery.refetch(), visitQuery.refetch(), overdueQuery.refetch(), noActiveWorkQuery.refetch()])}
          >
            {isRefreshing ? "Refreshing" : "Refresh"}
          </Button>
        )}
      />
      <div className="needs-assessment-summary" aria-label="To do summary">
        {lanes.map((lane) => {
          const Icon = lane.icon;
          const reads = laneReads[lane.key];
          const read = { data: reads.every((query) => query.data) ? reads[0].data : undefined, isError: reads.some((query) => query.isError) };
          return (
            <Link key={lane.key} to={routes.todoLane(lane.key)} className={lane.key === "overdue" ? "needs-assessment-summary__overdue" : undefined}>
              <Icon aria-hidden="true" /><strong>{countValue(read, lane.reports.length)}</strong><span>{lane.title}</span>
            </Link>
          );
        })}
      </div>
      <WorkspaceFreshness
        updatedAt={oldestServerReadAt([awaitingQuery, visitQuery, overdueQuery, noActiveWorkQuery])}
        fetching={isRefreshing && Boolean(awaitingQuery.data)}
        refreshFailed={awaitingQuery.isRefetchError || visitQuery.isRefetchError || overdueQuery.isRefetchError || noActiveWorkQuery.isRefetchError}
        onRetry={() => void Promise.all([awaitingQuery.refetch(), visitQuery.refetch(), overdueQuery.refetch(), noActiveWorkQuery.refetch()])}
      />
      {unavailable && !hasInitialError && !refetchConnectionError && !refetchRateLimitedError ? (
        <p className="queue-refresh-warning" role="alert">
          Some counts could not be loaded. Values marked Unavailable are not zero.
        </p>
      ) : null}
      {awaitingQuery.isRefetchError || visitQuery.isRefetchError || overdueQuery.isRefetchError || noActiveWorkQuery.isRefetchError
        ? (
          <p className="queue-refresh-warning" role="alert">
            {refetchConnectionError
              ? serviceUnreachableWhileShowingData
              : refetchRateLimitedError
                ? "The To do refresh was rate limited. Wait a moment before trying again; the previous queues remain visible."
                : "New updates could not load. Showing the list from before."}
          </p>
        )
        : null}
      {assignedNotice ? <p className="field-operations-editor__saved" role="status">{assignedNotice}</p> : null}
      {assigning ? (
        <SendSomeoneDrawer
          key={assigning.uuid}
          item={fieldWorkloadItemFromReport(assigning)}
          workload={workload}
          truncated={Boolean(visitTruncation || overdueTruncation)}
          officeDate={officeDate}
          onClose={() => setAssigning(null)}
          onSaved={(name) => {
            setAssignedNotice(`${assigning.referenceCode} is now with ${name}.`);
            setAssigning(null);
          }}
        />
      ) : null}
      {isLoading && !awaitingQuery.data ? <LoadingState message="Loading..." /> : null}
      {hasInitialError ? (
        <ErrorState
          message={initialConnectionError
            ? serviceUnreachableMessage
            : initialRateLimitedError
              ? "To do is receiving too many requests. Wait a moment, then try again."
              : "This list could not be loaded. Please try again."}
          detail={initialConnectionError ? apiEndpointDetail(env.apiBaseUrl) : undefined}
          onRetry={() => void Promise.all([awaitingQuery.refetch(), visitQuery.refetch(), overdueQuery.refetch(), noActiveWorkQuery.refetch()])}
        />
      ) : null}
      {!hasInitialError && lanesLoaded ? (
        <>
          {awaitingTruncation ? <QueueBoundary title="New to Review and Visit Returned" {...awaitingTruncation} /> : null}
          {visitTruncation ? <QueueBoundary title="Needs Inspector" {...visitTruncation} /> : null}
          {noActiveWorkQuery.data?.truncated ? <QueueBoundary title="Needs Inspector" loaded={noActiveWorkQuery.data.reports.length} total={noActiveWorkQuery.data.total} /> : null}
          {overdueTruncation ? <QueueBoundary title="Overdue Visits" {...overdueTruncation} /> : null}
          {partition.scheduled.length > 0 ? (
            <p className="todo-scheduled-note">
              {visitTruncation ? "At least " : ""}{partition.scheduled.length} {partition.scheduled.length === 1 ? "visit is" : "visits are"} with an inspector and not yet due, so not on this list.{" "}
              <Link className="report-link" to={routes.fieldOperations}>See Assignments</Link>
            </p>
          ) : null}
          <div className="needs-assessment-queue">
            {lanes.map((lane) => <TodoLaneSection key={lane.key} lane={lane} lastLook={lastLook} officeDate={officeDate} onAssign={(report) => { setAssignedNotice(null); setAssigning(report); }} />)}
          </div>
        </>
      ) : null}
    </PageContent>
  );
}
