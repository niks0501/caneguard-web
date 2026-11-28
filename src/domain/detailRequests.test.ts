import { describe, expect, it } from "vitest";
import { ApiError } from "../api/ApiError";
import { reportDetailResponseSchema } from "../data/api/schemas/report.schema";
import { mapReportDetail } from "../data/api/mappers/report.mapper";
import { reportDetailDto } from "../test/fixtures";
import {
  canAskReporter,
  detailProvenanceFor,
  detailRequestErrorMessage,
  effectiveDetailRequestStatus,
  missingDetailFields,
  openDetailRequest,
} from "./detailRequests";
import type { DiseaseReport, ReportDetailRequest } from "./report.types";

const base = mapReportDetail(reportDetailResponseSchema.parse({ data: reportDetailDto }).data);
const missingAge: DiseaseReport = { ...base, cropAge: undefined, sugarcaneVariety: undefined };
const request: ReportDetailRequest = {
  uuid: "r1", fields: ["crop_age"], message: null, status: "open", answers: {}, ignoredFields: [],
  requestedBy: null, answeredBy: null, requestedAt: "2026-11-28T06:00:00Z", answeredAt: null, closedAt: null,
};

describe("detail request rules", () => {
  it("lists only the fields without a value", () => {
    expect(missingDetailFields(base)).toEqual([]);
    expect(missingDetailFields(missingAge)).toEqual(["sugarcane_variety", "crop_age"]);
  });

  it("offers Ask reporter only when someone can answer and something is missing", () => {
    expect(canAskReporter(missingAge, false)).toBe(true);
    expect(canAskReporter(base, false)).toBe(false);
    expect(canAskReporter(missingAge, true)).toBe(false);
    expect(canAskReporter({ ...missingAge, submitterRole: "reviewer" }, false)).toBe(false);
    expect(canAskReporter({ ...missingAge, detailRequests: [request] }, false)).toBe(false);
    expect(canAskReporter({ ...missingAge, lifecycle: { ...missingAge.lifecycle!, caseState: "closed" } }, false)).toBe(false);
  });

  it("shows an open request on a closed case as closed", () => {
    const closed = { ...missingAge, lifecycle: { ...missingAge.lifecycle!, caseState: "closed" as const }, detailRequests: [request] };
    expect(effectiveDetailRequestStatus(closed, request)).toBe("closed_with_case");
    expect(openDetailRequest(closed)).toBeUndefined();
    expect(openDetailRequest({ ...missingAge, detailRequests: [request] })).toBe(request);
  });

  it("labels where an answer came from", () => {
    const answered: ReportDetailRequest = {
      ...request, status: "answered", answeredAt: "2026-11-29T01:00:00Z", fields: ["crop_age", "cane_class", "sugarcane_variety"],
      answers: { crop_age: { value: "7 months" }, cane_class: { unknown: true }, sugarcane_variety: { value: "PSR" } },
      ignoredFields: ["sugarcane_variety"],
    };
    const report = { ...base, detailRequests: [answered] };
    expect(detailProvenanceFor(report, "crop_age")?.kind).toBe("added");
    expect(detailProvenanceFor(report, "cane_class")?.kind).toBe("unknown");
    expect(detailProvenanceFor(report, "sugarcane_variety")?.kind).toBe("kept_office");
  });

  it.each([
    [409, "OPEN_REQUEST_EXISTS", /already requested/],
    [409, undefined, /case changed/],
    [422, "FIELD_ALREADY_PROVIDED", /already provided/],
    [422, "CASE_CLOSED", /closed/],
    [422, "NO_REPORTER", /no field reporter/],
    [423, undefined, /Another reviewer/],
  ])("maps %s %s to a short message", (status, code, pattern) => {
    expect(detailRequestErrorMessage(new ApiError("x", { status, code }))).toMatch(pattern);
  });
});
