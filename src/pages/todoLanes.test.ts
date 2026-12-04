import { describe, expect, it } from "vitest";
import type { DiseaseReport } from "../domain/report.types";
import { partitionTodoLanes } from "./todoLanes";

function report(uuid: string, state: "completed" | "unassigned" | "assigned" | "in_progress", visitedAt?: string): DiseaseReport {
  return {
    uuid, referenceCode: `CG-${uuid}`, barangay: "Aga", submittedAt: "2026-11-01T00:00:00Z",
    lifecycle: { fieldValidationState: state },
    latestValidation: visitedAt ? { visitedAt } : null,
  } as unknown as DiseaseReport;
}

const ids = (reports: DiseaseReport[]) => reports.map((entry) => entry.uuid);

describe("partitionTodoLanes", () => {
  it("puts a returned visit only in Visit Returned, newest visit first", () => {
    const lanes = partitionTodoLanes({
      awaiting: [report("old", "completed", "2026-11-02T00:00:00Z"), report("fresh", "unassigned"), report("new", "completed", "2026-11-09T00:00:00Z")],
      visit: [], overdue: [], noActiveWork: [],
    });
    expect(ids(lanes.decide)).toEqual(["new", "old"]);
    expect(ids(lanes.review)).toEqual(["fresh"]);
  });

  it("counts an assigned overdue visit once, in Overdue Visits", () => {
    const late = report("late", "assigned");
    const lanes = partitionTodoLanes({ awaiting: [], visit: [late, report("later", "assigned")], overdue: [late], noActiveWork: [] });
    expect(ids(lanes.overdue)).toEqual(["late"]);
    expect(ids(lanes.inspector)).toEqual([]);
    expect(ids(lanes.scheduled)).toEqual(["later"]);
  });

  it("lists unassigned cases from both reads once under Needs Inspector", () => {
    const both = report("both", "unassigned");
    const lanes = partitionTodoLanes({ awaiting: [], visit: [both], overdue: [], noActiveWork: [both, report("advised", "unassigned")] });
    expect(ids(lanes.inspector)).toEqual(["both", "advised"]);
  });

  it("never places a case in two lanes, whatever the reads overlap on", () => {
    const shared = report("shared", "unassigned");
    const lanes = partitionTodoLanes({ awaiting: [shared], visit: [shared], overdue: [shared], noActiveWork: [shared] });
    const all = [...lanes.review, ...lanes.inspector, ...lanes.overdue, ...lanes.decide, ...lanes.scheduled];
    expect(ids(all)).toEqual(["shared"]);
  });
});
