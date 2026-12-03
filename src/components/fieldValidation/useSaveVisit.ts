import { useUpdateReportReview, useUpdateValidationRound } from "../../hooks/useReports";
import type { FieldWorkloadItem } from "../../domain/fieldOperations";

export interface VisitDraft {
  assigneeUuid: string;
  targetDate: string;
}

/**
 * Saves a visit. A visit that already has a round is edited in place through
 * the round endpoint, which never touches the case verdict; a review is only
 * posted to create the first round.
 */
export function useSaveVisit(item: FieldWorkloadItem) {
  const review = useUpdateReportReview(item.uuid);
  const round = useUpdateValidationRound(item.uuid);
  const editInPlace = Boolean(item.assignmentUuid) && item.fieldValidationState !== "completed";
  const active = editInPlace ? round : review;

  const save = async (draft: VisitDraft): Promise<void> => {
    const expectedVersion = item.reviewVersion ?? 0;
    if (editInPlace && item.assignmentUuid) {
      const currentAssignee = item.assignee?.uuid ?? "";
      const currentDate = item.targetVisitDate ?? "";
      await round.mutateAsync({
        roundUuid: item.assignmentUuid,
        expectedVersion,
        ...(draft.assigneeUuid !== currentAssignee ? { assigneeUuid: draft.assigneeUuid } : {}),
        ...(draft.targetDate !== currentDate ? { targetVisitDate: draft.targetDate || null } : {}),
      });
      return;
    }
    await review.mutateAsync({
      fieldValidationState: "assigned",
      fieldValidationAssigneeUuid: draft.assigneeUuid,
      fieldValidationTargetDate: draft.targetDate || null,
      expectedVersion,
    });
  };

  return { save, isPending: active.isPending, isError: active.isError, error: active.error };
}
