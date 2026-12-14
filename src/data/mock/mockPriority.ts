import type { DiseaseReport, PriorityReason } from "../../domain/report.types";
import { legacyLifecycleForReviewStatus } from "../api/mappers/lifecycle.mapper";
import { isInOperationalQueue } from "./mockOperationalQueues";

export function mockPriorityReason(report: DiseaseReport, today: string): PriorityReason | undefined {
  const state = report.lifecycle ?? legacyLifecycleForReviewStatus(report.reviewStatus);
  if (state.caseState !== "open") return undefined;
  const visit = report.fieldValidationAssignment;
  const active = state.fieldValidationState !== "completed" && !visit?.completion && !visit?.closedAt
    && (!visit?.status || visit.status === "active");
  const target = active ? visit?.targetVisitDate : undefined;
  if (target && target < today) return "overdue";
  if (target === today) return "today";
  if (state.fieldValidationState === "completed" && (report.followUp?.received || report.followUpCycle?.followUpReceived)) {
    return receipt(report) ? "returned" : "submitted";
  }
  if (isInOperationalQueue(report, "needs_review", today)
    || isInOperationalQueue(report, "unverified_no_active_work", today)
    || (state.fieldValidationState === "unassigned" && isInOperationalQueue(report, "needs_visit", today))) return "submitted";
  return target ? "upcoming" : "undated";
}

const rank = { overdue: 0, today: 1, submitted: 2, returned: 2, upcoming: 3, undated: 4 };

function receipt(report: DiseaseReport) {
  return report.followUp?.receivedAt ?? report.followUpCycle?.followUpReceivedAt;
}

function orderDate(report: DiseaseReport, reason: PriorityReason) {
  if (reason === "returned") return Date.parse(receipt(report) ?? report.submittedAt);
  if (reason === "submitted" || reason === "undated") return Date.parse(report.submittedAt);
  return Date.parse(report.fieldValidationAssignment?.targetVisitDate ?? report.submittedAt);
}

export function mockPriorityOrder(today: string) {
  return (a: DiseaseReport, b: DiseaseReport) => {
    const first = mockPriorityReason(a, today);
    const second = mockPriorityReason(b, today);
    const tie = Date.parse(a.submittedAt) - Date.parse(b.submittedAt) || a.uuid.localeCompare(b.uuid);
    if (!first || !second) return first ? -1 : second ? 1 : -tie;
    return Number(Boolean(b.priority)) - Number(Boolean(a.priority)) || rank[first] - rank[second]
      || orderDate(a, first) - orderDate(b, second) || tie;
  };
}
