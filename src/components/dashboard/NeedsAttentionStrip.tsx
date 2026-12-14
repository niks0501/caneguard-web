import { CheckCircle2, TriangleAlert } from "lucide-react";
import { Link } from "react-router";
import { priorityLabel } from "../../domain/priorityLabel";
import { routes } from "../../app/routes";
import type { AttentionGroup, DashboardAttention } from "../../domain/dashboard.types";
import type { OperationalQueue } from "../../domain/operationalQueue";
import { pluralDays, queueCasesHref, type QueueScope } from "./kpiModels";

/** Items shown per group; the "View all" link opens the full list. */
export const ATTENTION_ITEMS_SHOWN = 2;

interface GroupDefinition {
  key: Exclude<keyof DashboardAttention, "openNext">;
  title: string;
  queue: OperationalQueue;
  /** "5 days overdue" or "5 days waiting". */
  daysLabel: (days: number) => string;
  empty: string;
}

const GROUPS: GroupDefinition[] = [
  {
    key: "overdueVisits",
    title: "Overdue field visits",
    queue: "follow_up_due",
    daysLabel: (days) => `${pluralDays(days)} overdue`,
    empty: "No visits past their target date",
  },
  {
    key: "unreviewed",
    title: "Oldest reports waiting for review",
    queue: "needs_review",
    daysLabel: (days) => `${pluralDays(days)} waiting`,
    empty: "No reports waiting for review",
  },
  {
    key: "unassigned",
    title: "Reports waiting for an inspector",
    queue: "unverified_no_active_work",
    daysLabel: (days) => `${pluralDays(days)} waiting`,
    empty: "No reports waiting for an inspector",
  },
];

function AttentionList({
  group,
  definition,
  scope,
}: {
  group: AttentionGroup;
  definition: GroupDefinition;
  scope: QueueScope;
}) {
  const headingId = `attention-${definition.key}`;
  return (
    <section className="attention-group" aria-labelledby={headingId}>
      <h3 id={headingId} className="attention-group__title">
        {definition.title}
        <span className="attention-group__count">{group.total}</span>
      </h3>
      {group.total === 0 ? (
        <p className="attention-group__empty">
          <CheckCircle2 aria-hidden="true" />
          {definition.empty}
        </p>
      ) : (
        <>
          <ul className="attention-group__list">
            {group.items.slice(0, ATTENTION_ITEMS_SHOWN).map((item) => (
              <li key={item.reportUuid} className="attention-item">
                <span className="attention-item__text">
                  <strong>{item.referenceCode ?? "Case"}</strong>
                  <span className="attention-item__meta">
                    {[item.barangay, item.days === null ? null : definition.daysLabel(item.days)]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <Link
                  className="button button--secondary attention-item__open"
                  to={routes.reportDetail(item.reportUuid)}
                  aria-label={`Open case ${item.referenceCode ?? item.reportUuid}`}
                >
                  Open case
                </Link>
              </li>
            ))}
          </ul>
          {group.total > ATTENTION_ITEMS_SHOWN ? (
            <Link className="attention-group__all" to={queueCasesHref(definition.queue, scope)}>
              {`View all ${group.total}`}
            </Link>
          ) : null}
        </>
      )}
    </section>
  );
}

/**
 * Level 1: what needs the office first. Overdue field visits, the oldest
 * reports waiting for review and reports waiting for an inspector, each with
 * the case ID, how many days overdue or waiting, and a button to open it.
 * Each group's total is the same live queue count as its KPI card, so the
 * strip, the card and the Cases list agree.
 */
export function NeedsAttentionStrip({
  attention,
  scope,
}: {
  attention: DashboardAttention;
  scope: QueueScope;
}) {
  const next = attention.openNext;
  const params = new URLSearchParams({ sort: "priority", case_state: "open" });
  if (scope.barangay) params.set("barangay", scope.barangay);
  if (scope.workflowStatus) params.set("workflow_status", scope.workflowStatus);
  const empty = !GROUPS.some(({ key }) => attention[key].total > 0);
  return (
    <section className="attention-strip" aria-labelledby="needs-attention-heading">
      <h2 id="needs-attention-heading" className="attention-strip__heading">
        <TriangleAlert aria-hidden="true" />
        Needs attention
      </h2>
      {next ? (
        <div className="attention-next">
          <Link className="button button--secondary" to={routes.reportDetail(next.reportUuid)}>Open next</Link>
          <strong>{next.referenceCode ?? "Case"}</strong>
          <span>{priorityLabel(next.priority, next.reason)}</span>
          <Link to={`${routes.reports}?${params}`}>Priority first</Link>
        </div>
      ) : null}
      {empty && !next ? (
        <p className="attention-group__empty" role="status">
          <CheckCircle2 aria-hidden="true" />
          Nothing needs attention right now.
        </p>
      ) : (
      <div className="attention-strip__groups">
        {GROUPS.map((definition) => (
          <AttentionList
            key={definition.key}
            group={attention[definition.key]}
            definition={definition}
            scope={scope}
          />
        ))}
      </div>
      )}
    </section>
  );
}
