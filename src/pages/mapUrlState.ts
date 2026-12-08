import { z } from "zod";
import type {
  DiseaseKey,
  ReviewStatus,
} from "../domain/report.types";
import type { FieldValidationFilters } from "../domain/fieldValidation.types";
import { fieldValidationQueueValues } from "../domain/operationalQueue";
import { workflowStatusValues } from "../domain/workflowStatus";

const statusSchema = z.enum([
  "submitted_unverified",
  "for_field_validation",
  "verified_by_staff",
  "unable_to_verify",
  "resolved",
]);
const workflowStatusSchema = z.enum(workflowStatusValues);
const queueSchema = z.enum(fieldValidationQueueValues);
const diseaseSchema = z.enum(["healthy", "mosaic", "rust", "smut", "rssi"]);
const dateSchema = z.iso.date();

export interface MapUrlState {
  filters: FieldValidationFilters;
  hasActiveFilters: boolean;
  invalid: boolean;
  /** From and To arrived the wrong way round; the filters use them the right way round. */
  datesSwapped: boolean;
}

function optionalValue(searchParams: URLSearchParams, key: string) {
  const value = searchParams.get(key);
  return value?.trim() ? value : undefined;
}

export function parseMapUrl(searchParams: URLSearchParams): MapUrlState {
  const rawQueue = optionalValue(searchParams, "queue");
  const rawStatus = optionalValue(searchParams, "status");
  const rawWorkflowStatus = optionalValue(searchParams, "workflow_status");
  const rawDisease = optionalValue(searchParams, "predicted_label");
  const rawBarangay = optionalValue(searchParams, "barangay");
  const rawDateFrom = optionalValue(searchParams, "date_from");
  const rawDateTo = optionalValue(searchParams, "date_to");
  const queue = rawQueue ? queueSchema.safeParse(rawQueue) : null;
  const status = rawStatus ? statusSchema.safeParse(rawStatus) : null;
  const workflowStatus =
    rawWorkflowStatus && rawWorkflowStatus !== "referred"
      ? workflowStatusSchema.safeParse(rawWorkflowStatus)
      : null;
  const disease = rawDisease ? diseaseSchema.safeParse(rawDisease) : null;
  const dateFrom = rawDateFrom ? dateSchema.safeParse(rawDateFrom) : null;
  const dateTo = rawDateTo ? dateSchema.safeParse(rawDateTo) : null;

  const datesSwapped = Boolean(dateFrom?.success && dateTo?.success && dateTo.data < dateFrom.data);
  const effectiveDateFrom = datesSwapped ? dateTo!.data : dateFrom?.success ? dateFrom.data : undefined;
  const effectiveDateTo = datesSwapped ? dateFrom!.data : dateTo?.success ? dateTo.data : undefined;

  return {
    datesSwapped,
    filters: {
      ...(queue?.success ? { queue: queue.data } : {}),
      status: status?.success ? (status.data as ReviewStatus) : undefined,
      workflowStatus: workflowStatus?.success ? workflowStatus.data : undefined,
      disease: disease?.success ? (disease.data as DiseaseKey) : undefined,
      barangay: rawBarangay,
      dateFrom: effectiveDateFrom,
      dateTo: effectiveDateTo,
    },
    hasActiveFilters: Boolean(
      rawQueue || rawStatus || rawWorkflowStatus || rawDisease || rawBarangay || rawDateFrom || rawDateTo,
    ),
    invalid:
      (rawBarangay?.length ?? 0) > 120 ||
      Boolean(queue && !queue.success) ||
      Boolean(status && !status.success) ||
      Boolean(workflowStatus && !workflowStatus.success) ||
      Boolean(disease && !disease.success) ||
      Boolean(dateFrom && !dateFrom.success) ||
      Boolean(dateTo && !dateTo.success),
  };
}

export function writeMapUrl(
  filters: FieldValidationFilters,
): URLSearchParams {
  const searchParams = new URLSearchParams();
  if (filters.queue) searchParams.set("queue", filters.queue);
  if (filters.status) searchParams.set("status", filters.status);
  if (filters.workflowStatus) searchParams.set("workflow_status", filters.workflowStatus);
  if (filters.disease) searchParams.set("predicted_label", filters.disease);
  if (filters.barangay?.trim()) {
    searchParams.set("barangay", filters.barangay.trim());
  }
  if (filters.dateFrom) searchParams.set("date_from", filters.dateFrom);
  if (filters.dateTo) searchParams.set("date_to", filters.dateTo);
  return searchParams;
}
