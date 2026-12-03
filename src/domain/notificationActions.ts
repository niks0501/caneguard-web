import { routes } from "../app/routes";
import type { AppNotification, NotificationAction } from "./notification.types";

export interface ResolvedNotificationAction {
  id: string;
  label: string;
  to: string;
}

const labels: Record<string, string> = {
  open_assignment: "Open assignment",
  answer_request: "View request",
  review_case: "Review case",
  finish_review: "Finish review",
  read_answer: "Read answer",
  read_advisory: "Read advisory",
  view_result: "View result",
  open_weekly_report: "Open weekly report",
};

function destination(action: NotificationAction, notification: AppNotification) {
  const caseUuid = notification.caseUuid ?? action.target.uuid;
  switch (action.id) {
    case "open_assignment":
      return caseUuid ? routes.fieldOperationsForReport(caseUuid) : null;
    case "review_case":
    case "finish_review":
      return caseUuid ? routes.reportDecision(encodeURIComponent(caseUuid)) : null;
    case "answer_request":
    case "read_answer":
    case "read_advisory":
    case "view_result":
      return caseUuid ? routes.reportDetail(encodeURIComponent(caseUuid)) : null;
    case "open_weekly_report":
      // Reviewers can open printable reports; Report Approval is admin-gated.
      return routes.printableReports;
    default:
      return null;
  }
}

/**
 * The primary action the row may offer. Only ids this client knows are shown;
 * an unknown id is ignored so the row falls back to its normal navigation.
 */
export function resolvePrimaryAction(
  notification: AppNotification,
): ResolvedNotificationAction | null {
  for (const action of notification.actions ?? []) {
    if (!action.primary || !Object.hasOwn(labels, action.id)) continue;
    const to = destination(action, notification);
    if (to) return { id: action.id, label: labels[action.id], to };
  }
  return null;
}
