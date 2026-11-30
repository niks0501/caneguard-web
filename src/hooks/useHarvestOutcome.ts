import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { HarvestOutcomeInput } from "../domain/caneValue.types";
import { reportsRepository } from "../services/reports.service";
import { reportKeys } from "./reportQueries";

/** Records or corrects a field's harvest. The case itself is untouched, so only its detail is refetched. */
export function useRecordHarvestOutcome(reportId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (input: HarvestOutcomeInput) => reportsRepository.recordHarvestOutcome(reportId, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: reportKeys.detail(reportId) }),
  });
}
