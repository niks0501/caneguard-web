export interface NotificationReasonInput {
  eventType: string;
  referenceCode: string | null;
}

/**
 * One plain-language line saying why the viewer received a notification.
 * Each line mirrors who the API sends that event to (see
 * api/app/Actions/Notifications), so it stays true for the recipient. Events
 * sent to both the assignee and the office (follow_up_due) read by role.
 */
export function getNotificationReason(
  notification: NotificationReasonInput,
  viewerRole?: string | null,
): string {
  const ref = notification.referenceCode ?? "this case";
  const isFieldReporter = viewerRole === "field_reporter";

  switch (notification.eventType) {
    case "field_validation_assigned":
    case "field_validation_assignment_changed":
      return `You're the assignee for ${ref}.`;
    case "field_validation_assignment_reassigned":
      return `You were the assignee for ${ref} before it was given to someone else.`;
    case "field_validation_completed":
      return `You review cases in your district, and the field visit for ${ref} was completed.`;
    case "follow_up_due":
      return isFieldReporter
        ? `You're the assignee for ${ref}, and its visit date has passed.`
        : `You review cases in your district, and the visit for ${ref} is past its date.`;
    case "follow_up_reminder":
      return `You're the assignee for ${ref}, and its check-back visit is coming up.`;
    case "new_case_submitted":
      return "You review new cases in your district.";
    case "details_received":
      return `You asked the reporter for details on ${ref}.`;
    case "details_requested":
      return `You reported ${ref}, so the office asked you for the details.`;
    case "details_request_withdrawn":
      return `You reported ${ref}, and the office no longer needs the details it asked for.`;
    case "advisory_available":
      return `You reported ${ref}, so the office sent its advice to you.`;
    case "office_review_completed":
      return `You reported or visited ${ref}, so you get the review result.`;
    case "weekly_report_reminder":
      return "Office staff get weekly report reminders until last week's report is approved.";
    default:
      return "You're getting this because it concerns a case or report you have access to.";
  }
}
