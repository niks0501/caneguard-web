import { z } from "zod";
import type {
  DiseaseKey,
  ReportFilters,
  ReviewStatus,
} from "../domain/report.types";
import { operationalQueueValues } from "../domain/operationalQueue";
import { workflowStatusValues } from "../domain/workflowStatus";

export const reportListPageSize = 15;

const statusSchema = z.enum([
  "submitted_unverified",
  "for_field_validation",
  "verified_by_staff",
  "unable_to_verify",
  "resolved",
]);
const queueSchema = z.enum(operationalQueueValues);
const diseaseSchema = z.enum(["healthy", "mosaic", "rust", "smut", "rssi"]);
const sortSchema = z.enum(["newest", "oldest", "due_soonest", "priority"]);
const caseStateSchema = z.enum(["open", "closed"]);
const verificationOutcomeSchema = z.enum([
  "not_determined",
  "verified",
  "unable_to_verify",
]);
const fieldValidationStateSchema = z.enum([
  "unassigned",
  "assigned",
  "in_progress",
  "completed",
]);
const staffClassifiedConditionSchema = z.enum([
  "healthy",
  "smut",
  "mosaic",
  "rust",
  "rssi",
  "mixed_or_multiple",
  "unable_to_classify",
]);
const reportedConcernSchema = z.enum(["rssi"]);
const farmerLinkSchema = z.enum(["none"]);
const workflowStatusSchema = z.enum(workflowStatusValues);
const reviewerSchema = z.string().trim().min(1).max(120);
const calendarMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const dateSchema = z.iso.date();
const locationSchema = z.enum(["located", "unlocated"]);

export interface ReportListUrlState {
  calendarMonth?: string;
  filters: ReportFilters;
  hasActiveFilters: boolean;
  invalid: boolean;
  /** From and To arrived the wrong way round; the filters use them the right way round. */
  datesSwapped: boolean;
}

function optionalValue(searchParams: URLSearchParams, key: string) {
  const value = searchParams.get(key);
  return value?.trim() ? value : undefined;
}

export function parseReportListUrl(
  searchParams: URLSearchParams,
): ReportListUrlState {
  const rawPage = optionalValue(searchParams, "page");
  const rawQueue = optionalValue(searchParams, "queue");
  const rawSearch = optionalValue(searchParams, "search");
  const rawStatus = optionalValue(searchParams, "status");
  const rawDisease = optionalValue(searchParams, "predicted_label");
  const rawBarangay = optionalValue(searchParams, "barangay");
  const rawDateFrom = optionalValue(searchParams, "date_from");
  const rawDateTo = optionalValue(searchParams, "date_to");
  const rawLocation = optionalValue(searchParams, "location");
  const rawSort = optionalValue(searchParams, "sort");
  const rawCaseState = optionalValue(searchParams, "case_state");
  const rawVerificationOutcome = optionalValue(
    searchParams,
    "verification_outcome",
  );
  const rawFieldValidationState = optionalValue(
    searchParams,
    "field_validation_state",
  );
  const rawStaffClassifiedCondition = optionalValue(
    searchParams,
    "authority_classified_condition",
  );
  const rawReportedConcern = optionalValue(searchParams, "concern");
  const rawFarmerLink = optionalValue(searchParams, "farmer_link");
  const rawWorkflowStatus = optionalValue(searchParams, "workflow_status");
  const rawReviewer = optionalValue(searchParams, "reviewer");
  const rawCalendarMonth = optionalValue(searchParams, "calendar_month");

  const page =
    rawPage && /^\d+$/.test(rawPage) ? Number.parseInt(rawPage, 10) : 1;
  const queue = rawQueue ? queueSchema.safeParse(rawQueue) : null;
  const status = rawStatus ? statusSchema.safeParse(rawStatus) : null;
  const disease = rawDisease ? diseaseSchema.safeParse(rawDisease) : null;
  const sort = rawSort ? sortSchema.safeParse(rawSort) : null;
  const caseState = rawCaseState ? caseStateSchema.safeParse(rawCaseState) : null;
  const verificationOutcome = rawVerificationOutcome
    ? verificationOutcomeSchema.safeParse(rawVerificationOutcome)
    : null;
  const fieldValidationState = rawFieldValidationState
    ? fieldValidationStateSchema.safeParse(rawFieldValidationState)
    : null;
  const staffClassifiedCondition = rawStaffClassifiedCondition
    ? staffClassifiedConditionSchema.safeParse(rawStaffClassifiedCondition)
    : null;
  const reportedConcern = rawReportedConcern
    ? reportedConcernSchema.safeParse(rawReportedConcern)
    : null;
  const farmerLink = rawFarmerLink ? farmerLinkSchema.safeParse(rawFarmerLink) : null;
  const workflowStatus =
    rawWorkflowStatus && rawWorkflowStatus !== "referred"
      ? workflowStatusSchema.safeParse(rawWorkflowStatus)
      : null;
  const reviewer = rawReviewer ? reviewerSchema.safeParse(rawReviewer) : null;
  const calendarMonth = rawCalendarMonth
    ? calendarMonthSchema.safeParse(rawCalendarMonth)
    : null;
  const dateFrom = rawDateFrom ? dateSchema.safeParse(rawDateFrom) : null;
  const dateTo = rawDateTo ? dateSchema.safeParse(rawDateTo) : null;
  const location = rawLocation ? locationSchema.safeParse(rawLocation) : null;
  // An inverted range is a slip, not a broken link: read it the right way round.
  const datesSwapped = Boolean(dateFrom?.success && dateTo?.success && dateTo.data < dateFrom.data);
  const effectiveDateFrom = datesSwapped ? dateTo!.data : dateFrom?.success ? dateFrom.data : undefined;
  const effectiveDateTo = datesSwapped ? dateFrom!.data : dateTo?.success ? dateTo.data : undefined;
  const invalid =
    (rawPage !== undefined &&
      (!/^\d+$/.test(rawPage) ||
        !Number.isSafeInteger(page) ||
        page < 1)) ||
    (rawSearch?.length ?? 0) > 120 ||
    (rawBarangay?.length ?? 0) > 120 ||
    Boolean(queue && !queue.success) ||
    Boolean(status && !status.success) ||
    Boolean(disease && !disease.success) ||
    Boolean(sort && !sort.success) ||
    Boolean(caseState && !caseState.success) ||
    Boolean(verificationOutcome && !verificationOutcome.success) ||
    Boolean(fieldValidationState && !fieldValidationState.success) ||
    Boolean(staffClassifiedCondition && !staffClassifiedCondition.success) ||
    Boolean(reportedConcern && !reportedConcern.success) ||
    Boolean(farmerLink && !farmerLink.success) ||
    Boolean(workflowStatus && !workflowStatus.success) ||
    Boolean(reviewer && !reviewer.success) ||
    Boolean(calendarMonth && !calendarMonth.success) ||
    Boolean(dateFrom && !dateFrom.success) ||
    Boolean(dateTo && !dateTo.success) ||
    Boolean(location && !location.success);

  return {
    ...(calendarMonth?.success ? { calendarMonth: calendarMonth.data } : {}),
    filters: {
      page,
      perPage: reportListPageSize,
      ...(queue?.success ? { queue: queue.data } : {}),
      search: rawSearch,
      status: status?.success
        ? (status.data as ReviewStatus)
        : undefined,
      disease: disease?.success
        ? (disease.data as DiseaseKey)
        : undefined,
      barangay: rawBarangay,
      location: location?.success ? location.data : undefined,
      dateFrom: effectiveDateFrom,
      dateTo: effectiveDateTo,
      caseState: caseState?.success ? caseState.data : undefined,
      verificationOutcome: verificationOutcome?.success
        ? verificationOutcome.data
        : undefined,
      fieldValidationState: fieldValidationState?.success
        ? fieldValidationState.data
        : undefined,
      staffClassifiedCondition: staffClassifiedCondition?.success
        ? staffClassifiedCondition.data
        : undefined,
      reportedConcern: reportedConcern?.success
        ? reportedConcern.data
        : undefined,
      farmerLink: farmerLink?.success ? farmerLink.data : undefined,
      workflowStatus: workflowStatus?.success
        ? workflowStatus.data
        : undefined,
      reviewer: reviewer?.success ? reviewer.data : undefined,
      // The reviewer queue opens on the newest submitted cases first.
      sort: sort?.success ? sort.data : "newest",
    },
    hasActiveFilters: Boolean(
      rawQueue ||
        rawSearch ||
        rawStatus ||
        rawDisease ||
        rawBarangay ||
        rawLocation ||
        rawDateFrom ||
        rawDateTo ||
        rawCaseState ||
        rawVerificationOutcome ||
        rawFieldValidationState ||
        rawStaffClassifiedCondition ||
        rawReportedConcern ||
        rawFarmerLink ||
        rawWorkflowStatus ||
        rawReviewer,
    ),
    invalid,
    datesSwapped,
  };
}
