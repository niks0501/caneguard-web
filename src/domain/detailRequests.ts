import { ApiError } from "../api/ApiError";
import type {
  DetailRequestFlag,
  DetailRequestField,
  DiseaseReport,
  ReportDetailRequest,
} from "./report.types";

export function detailRequestChipLabel(flag: DetailRequestFlag): string {
  return flag === "requested" ? "Details requested" : "Details received";
}

export const detailRequestFieldLabels: Record<DetailRequestField, string> = {
  sugarcane_variety: "Sugarcane variety",
  crop_age: "Crop age",
  cane_class: "Cane class",
};

/** Requestable fields the report has no value for. */
export function missingDetailFields(report: DiseaseReport): DetailRequestField[] {
  const values: Record<DetailRequestField, string | undefined> = {
    sugarcane_variety: report.sugarcaneVariety,
    crop_age: report.cropAge,
    cane_class: report.caneClass,
  };

  return (Object.keys(values) as DetailRequestField[]).filter((field) => !values[field]?.trim());
}

function caseIsClosed(report: DiseaseReport): boolean {
  return (report.lifecycle?.caseState ?? "open") === "closed";
}

/**
 * Status as the page should show it. Other close paths, such as duplicate
 * linking, can leave a request `open` on a closed case; that shows as closed.
 */
export function effectiveDetailRequestStatus(
  report: DiseaseReport,
  request: ReportDetailRequest,
): ReportDetailRequest["status"] {
  return request.status === "open" && caseIsClosed(report) ? "closed_with_case" : request.status;
}

export function openDetailRequest(report: DiseaseReport): ReportDetailRequest | undefined {
  return report.detailRequests?.find((request) => effectiveDetailRequestStatus(report, request) === "open");
}

export interface DetailProvenance {
  kind: "added" | "unknown" | "kept_office";
  at: string;
}

/** Where a requestable field's current state came from, for the Crop group labels. */
export function detailProvenanceFor(
  report: DiseaseReport,
  field: DetailRequestField,
): DetailProvenance | undefined {
  const request = report.detailRequests?.find((item) =>
    item.status === "answered" && item.answers[field] !== undefined,
  );
  const answer = request?.answers[field];
  if (!request || !answer) return undefined;
  const at = request.answeredAt ?? request.requestedAt;
  if (request.ignoredFields.includes(field)) return { kind: "kept_office", at };
  return "unknown" in answer ? { kind: "unknown", at } : { kind: "added", at };
}

/** "Ask reporter" shows only when someone can be asked and something is missing. */
export function canAskReporter(report: DiseaseReport, reviewLocked: boolean): boolean {
  return !reviewLocked
    && report.submitterRole === "field_reporter"
    && !caseIsClosed(report)
    && openDetailRequest(report) === undefined
    && missingDetailFields(report).length > 0;
}

/** One short sentence per server code; unknown failures stay generic. */
export function detailRequestErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return "The request could not be sent. Try again.";
  switch (error.code) {
    case "OPEN_REQUEST_EXISTS": return "Details were already requested for this case.";
    case "FIELD_ALREADY_PROVIDED": return "Some of these details were already provided.";
    case "CASE_CLOSED": return "This case is closed.";
    case "NO_REPORTER": return "This case has no field reporter to ask.";
    case "ALREADY_ANSWERED": return "The reporter already answered.";
    case "REQUEST_CLOSED": return "This request is already closed.";
  }
  if (error.status === 409) return "This case changed. The latest version is loaded.";
  if (error.status === 423) return "Another reviewer is reviewing this case.";
  if (error.status === 403) return "Your account cannot ask for details on this case.";
  if (error.status === 422) return "The server rejected this request.";
  return "The request could not be sent. Try again.";
}
