import { useMutation, useQueryClient } from "@tanstack/react-query";
import { HarvestConflictError } from "../api/HarvestConflictError";
import type { HarvestOutcomeInput } from "../domain/caneValue.types";
import { reportsRepository } from "../services/reports.service";
import { reportKeys } from "./reportQueries";

/** Records or corrects a field's harvest. The case itself is untouched, so only its detail is refetched (also after a 409). */
export function useRecordHarvestOutcome(reportId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (input: HarvestOutcomeInput) => reportsRepository.recordHarvestOutcome(reportId, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: reportKeys.detail(reportId) }),
    // A 409 means the case is showing an old record: refetch so the block shows the current one.
    onError: (error) => {
      if (error instanceof HarvestConflictError) void queryClient.invalidateQueries({ queryKey: reportKeys.detail(reportId) });
    },
  });
}
