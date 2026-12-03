import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FieldWorkloadItem } from "../../domain/fieldOperations";
import { useSaveVisit } from "./useSaveVisit";

const review = vi.fn();
const round = vi.fn();
vi.mock("../../hooks/useReports", () => ({
  useUpdateReportReview: () => ({ mutateAsync: review, isPending: false, isError: false, error: null }),
  useUpdateValidationRound: () => ({ mutateAsync: round, isPending: false, isError: false, error: null }),
}));

const item = {
  uuid: "report-1",
  reviewVersion: 7,
  fieldValidationState: "assigned",
  assignmentUuid: "round-2",
  assignee: { uuid: "inspector-a", name: "A" },
  targetVisitDate: "2026-12-10",
} as unknown as FieldWorkloadItem;

beforeEach(() => { review.mockReset().mockResolvedValue(undefined); round.mockReset().mockResolvedValue(undefined); });

describe("useSaveVisit", () => {
  // INV-01: re-pointing an existing round must not re-post a review (which reset the verdict).
  it("edits an existing round in place and sends only what changed", async () => {
    const { result } = renderHook(() => useSaveVisit(item));
    await result.current.save({ assigneeUuid: "inspector-b", targetDate: "2026-12-10" });
    expect(round).toHaveBeenCalledWith({ roundUuid: "round-2", expectedVersion: 7, assigneeUuid: "inspector-b" });
    expect(review).not.toHaveBeenCalled();
  });

  it("clears the target date with null when it is emptied", async () => {
    const { result } = renderHook(() => useSaveVisit(item));
    await result.current.save({ assigneeUuid: "inspector-a", targetDate: "" });
    expect(round).toHaveBeenCalledWith({ roundUuid: "round-2", expectedVersion: 7, targetVisitDate: null });
  });

  it("falls back to a review only when no round exists yet", async () => {
    const { result } = renderHook(() => useSaveVisit({ ...item, assignmentUuid: null, assignee: null, targetVisitDate: null, fieldValidationState: "unassigned" }));
    await result.current.save({ assigneeUuid: "inspector-b", targetDate: "2026-12-12" });
    expect(review).toHaveBeenCalledWith({
      fieldValidationState: "assigned", fieldValidationAssigneeUuid: "inspector-b", fieldValidationTargetDate: "2026-12-12", expectedVersion: 7,
    });
    expect(round).not.toHaveBeenCalled();
  });
});
