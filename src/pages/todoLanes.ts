import type { DiseaseReport } from "../domain/report.types";
import { visitsFirstNewest } from "./todoLastLook";

/**
 * To do is four mutually exclusive lanes: a case sits in exactly one, so the
 * four counts add up to the office's actual backlog. The server queues overlap
 * (an overdue visit is also "needs a visit"; a case can match two reads), so the
 * overlap is resolved here, in priority order, never by a new status.
 *
 *   Visit returned (decide) > Overdue visits > Needs inspector > New to review
 */
export interface TodoLaneInputs {
  /** `needs_review`: completed visits awaiting a decision plus untouched new cases. */
  awaiting: readonly DiseaseReport[];
  /** `needs_visit`: assigned, in-progress and legacy unassigned visits. */
  visit: readonly DiseaseReport[];
  /** `follow_up_due`: open visits whose target date has passed. */
  overdue: readonly DiseaseReport[];
  /** `unverified_no_active_work`: decided cases with nobody on them. */
  noActiveWork: readonly DiseaseReport[];
}

export interface TodoLanePartition {
  review: DiseaseReport[];
  inspector: DiseaseReport[];
  overdue: DiseaseReport[];
  decide: DiseaseReport[];
  /** With an inspector and not yet due: not office work, so in no lane. */
  scheduled: DiseaseReport[];
}

export function fieldValidationStateOf(report: DiseaseReport) {
  return report.lifecycle?.fieldValidationState
    ?? (report.fieldValidationAssignment ? "assigned" : "unassigned");
}

export function partitionTodoLanes({ awaiting, visit, overdue, noActiveWork }: TodoLaneInputs): TodoLanePartition {
  const claimed = new Set<string>();
  const claim = (reports: readonly DiseaseReport[], accept: (report: DiseaseReport) => boolean = () => true) => {
    const taken: DiseaseReport[] = [];
    for (const report of reports) {
      if (claimed.has(report.uuid) || !accept(report)) continue;
      claimed.add(report.uuid);
      taken.push(report);
    }
    return taken;
  };

  const decide = visitsFirstNewest(claim(awaiting, (report) => fieldValidationStateOf(report) === "completed"));
  const overdueLane = claim(overdue);
  const unassigned = (report: DiseaseReport) => fieldValidationStateOf(report) === "unassigned";
  const inspector = claim([...visit, ...noActiveWork], unassigned);
  const review = claim(awaiting);
  const scheduled = claim(visit);
  return { review, inspector, overdue: overdueLane, decide, scheduled };
}
