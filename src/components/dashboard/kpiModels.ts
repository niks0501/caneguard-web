import { routes } from "../../app/routes";
import type {
  DashboardSummary,
  DashboardTargets,
  ReportAnalytics,
} from "../../domain/dashboard.types";
import type { OperationalQueue } from "../../domain/operationalQueue";
import { reportCount } from "./countUnits";

/**
 * KPI definitions for the Today tab (BAT 405). Every card is a plain-language
 * title, a value, a target, a period, a status and the Cases list it opens.
 *
 * The value is read from the same live queue count the Cases drill-down uses,
 * with the same Barangay and Status filters, so the number on a card equals the
 * rows after clicking it. Nothing here invents a target: the review target and
 * the unassigned target come from the office's settings, and a target that is
 * not set is shown as a marked placeholder, never as a number.
 */

export type KpiTone = "ok" | "behind" | "unset";

export interface KpiStatus {
  text: string;
  tone: KpiTone;
}

export const STATUS_ON_TRACK = "On track";
export const STATUS_BEHIND = "Behind target";
export const STATUS_NO_TARGET = "No target set";
export const NOTHING_WAITING_COPY = "Nothing waiting";
export const TARGET_NOT_SET = "Target not set (placeholder)";

/** The cross-filters that narrow the live queues and the attention list. */
export interface QueueScope {
  barangay?: string;
  workflowStatus?: string;
}

export function pluralDays(days: number): string {
  return `${days} ${days === 1 ? "day" : "days"}`;
}

/** The Cases list for one operational queue, carrying the page's cross-filters. */
export function queueCasesHref(queue: OperationalQueue, scope: QueueScope = {}): string {
  const params = new URLSearchParams({ queue });
  if (scope.barangay) params.set("barangay", scope.barangay);
  if (scope.workflowStatus) params.set("workflow_status", scope.workflowStatus);
  return `${routes.reports}?${params.toString()}`;
}

export function scopeCaption(scope: QueueScope): string {
  const parts = ["Live queue, all submission dates"];
  if (scope.barangay) parts.push(scope.barangay);
  return parts.join(" · ");
}

/** Review: reports waiting for a decision against the office's review target. */
export function reviewKpi(summary: DashboardSummary): {
  value: number;
  status: KpiStatus;
  detail: string;
  target: string;
} {
  const value = summary.queues.needs_review;
  const targetDays = summary.targets?.reviewDays;
  const oldest = summary.attention?.unreviewed.oldestDays ?? null;
  const target = targetDays === undefined
    ? "Review target unavailable"
    : `Target: reviewed within ${pluralDays(targetDays)}${summary.targets?.reviewDaysConfigured ? "" : " (system default)"}`;
  if (value === 0) {
    return { value, status: { text: STATUS_ON_TRACK, tone: "ok" }, detail: NOTHING_WAITING_COPY, target };
  }
  const detail = oldest === null ? "Oldest waiting age unavailable" : `Oldest waiting: ${pluralDays(oldest)}`;
  if (targetDays === undefined || oldest === null) {
    return { value, status: { text: STATUS_NO_TARGET, tone: "unset" }, detail, target };
  }
  return {
    value,
    status: oldest > targetDays
      ? { text: STATUS_BEHIND, tone: "behind" }
      : { text: STATUS_ON_TRACK, tone: "ok" },
    detail,
    target,
  };
}

/** Field visits past the target date each assignment already carries. */
export function visitKpi(summary: DashboardSummary): {
  value: number;
  status: KpiStatus;
  detail: string;
  target: string;
} {
  const value = summary.queues.follow_up_due;
  const open = summary.queues.needs_visit;
  const oldest = summary.attention?.overdueVisits.oldestDays ?? null;
  const target = "Target: none past their target visit date";
  if (value === 0) {
    return {
      value,
      status: { text: STATUS_ON_TRACK, tone: "ok" },
      detail: open === 0 ? NOTHING_WAITING_COPY : `${reportCount(open)} open, none past their date`,
      target,
    };
  }
  const days = oldest === null ? "" : ` · longest ${pluralDays(oldest)} past`;
  return {
    value,
    status: { text: STATUS_BEHIND, tone: "behind" },
    detail: `of ${open} open field ${open === 1 ? "visit" : "visits"}${days}`,
    target,
  };
}

/** Open reports with no inspector or referral yet. The target is the office's own, or a placeholder. */
export function unassignedKpi(summary: DashboardSummary): {
  value: number;
  status: KpiStatus;
  detail: string;
  target: string;
} {
  const value = summary.queues.unverified_no_active_work;
  const targetDays: DashboardTargets["unassignedDays"] = summary.targets?.unassignedDays ?? null;
  const oldest = summary.attention?.unassigned.oldestDays ?? null;
  const target = targetDays === null
    ? TARGET_NOT_SET
    : `Target: assigned within ${pluralDays(targetDays)}`;
  if (value === 0) {
    return {
      value,
      status: targetDays === null
        ? { text: STATUS_NO_TARGET, tone: "unset" }
        : { text: STATUS_ON_TRACK, tone: "ok" },
      detail: NOTHING_WAITING_COPY,
      target,
    };
  }
  const detail = oldest === null ? "Oldest waiting age unavailable" : `Oldest waiting: ${pluralDays(oldest)}`;
  if (targetDays === null || oldest === null) {
    return { value, status: { text: STATUS_NO_TARGET, tone: "unset" }, detail, target };
  }
  return {
    value,
    status: oldest > targetDays
      ? { text: STATUS_BEHIND, tone: "behind" }
      : { text: STATUS_ON_TRACK, tone: "ok" },
    detail,
    target,
  };
}

export function submittedTooltip(analytics: ReportAnalytics | undefined): string {
  return analytics
    ? `Submitted reports: reports sent in during the period, not counting linked duplicates. The change compares with the previous ${analytics.comparison.previousFrom} to ${analytics.comparison.previousTo} window of the same length.`
    : "Submitted reports: reports sent in during the period, not counting linked duplicates.";
}

export const REVIEW_TOOLTIP =
  "Waiting for review: open reports with no review decision yet, plus follow-up visits that came back and have not been reviewed. Oldest is the days since submission. The target is how many days the office allows before a first review.";
export const VISIT_TOOLTIP =
  "Field visits past target date: open field visits whose target visit date is earlier than today. Each visit carries its own target date, set when it was assigned.";
export const UNASSIGNED_TOOLTIP =
  "Waiting for an inspector: open reports that are not yet verified and have no inspector or expert referral assigned. Oldest is the days since submission.";
