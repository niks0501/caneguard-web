import type { PriorityReason } from "./report.types";

const labels: Record<PriorityReason, string> = {
  overdue: "Overdue visit",
  today: "Visit due today",
  submitted: "Submitted · waiting for office action",
  returned: "Waiting since return",
  upcoming: "Upcoming visit",
  undated: "No visit date",
};

export function priorityLabel(marked: boolean, reason: PriorityReason) {
  if (!marked) return labels[reason];
  return reason === "overdue" || reason === "today" ? `Reviewer priority · ${labels[reason]}` : "Reviewer priority";
}
