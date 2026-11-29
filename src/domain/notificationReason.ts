export interface NotificationReasonInput {
  eventType: string;
  referenceCode: string | null;
}

const roleNouns: Record<string, string> = { reviewer: "a Reviewer", admin: "an Admin" };

/**
 * One plain-language line saying why the viewer received a notification.
 * Each line mirrors who the API sends that event to (see
 * api/app/Actions/Notifications), so it stays true for the recipient.
 */
export function getNotificationReason(
  notification: NotificationReasonInput,
  viewerRole?: string | null,
): string {
  const ref = notification.referenceCode ?? "this case";
  const role = viewerRole ? roleNouns[viewerRole] : undefined;
  const asRole = role ? `, as ${role}` : "";

  switch (notification.eventType) {
    case "field_validation_assigned":
    case "field_validation_assignment_changed":
      return `You're the assignee for ${ref}.`;
    case "field_validation_assignment_reassigned":
      return `You were the assignee for ${ref} before it was given to someone else.`;
    case "field_validation_completed":
      return `You review cases in your district${asRole}, and the field visit for ${ref} was completed.`;
    case "follow_up_due":
      return `The visit date for ${ref} has passed and the visit isn't finished. The assignee and office staff are told.`;
    case "new_case_submitted":
      return `You review new cases in your district${asRole}.`;
    case "details_received":
      return `You asked the reporter for details on ${ref}.`;
    case "details_requested":
      return `The office asked for more details on ${ref}, which you reported.`;
    case "details_request_withdrawn":
      return `The office took back its request for details on ${ref}, which you reported.`;
    case "advisory_available":
      return `The office chose guidance for ${ref}, which you reported.`;
    case "office_review_completed":
      return `The office finished reviewing ${ref}, which you reported or were assigned.`;
    case "weekly_report_reminder":
      return `Weekly report reminders are sent to office staff${asRole} until last week's report is approved.`;
    default:
      return "You're getting this because it concerns a case or report you have access to.";
  }
}
