import { knownBarangays } from "../../domain/locationScope";
import { workflowStatusValues, type WorkflowStatus } from "../../domain/workflowStatus";

export interface DashboardFilters {
  barangay?: string;
  workflowStatus?: WorkflowStatus;
}

/** Reads Barangay and Status from the page URL, dropping any unknown value. */
export function parseDashboardFilters(params: URLSearchParams): DashboardFilters {
  const barangay = params.get("barangay") ?? undefined;
  const status = params.get("workflow_status") ?? undefined;
  return {
    barangay: barangay && knownBarangays.includes(barangay) ? barangay : undefined,
    workflowStatus: workflowStatusValues.find((value) => value === status),
  };
}
