import { describe, expect, it } from "vitest";
import { deriveWorkflowTrackReached } from "../../../domain/workflowStatus";
import {
  completedFieldValidationAssignmentDto,
  paginatedReportsDto,
  reportDetailDto,
  reportReferralDto,
  staffClassifiedReportDetailDto,
} from "../../../test/fixtures";
import { reportDetailResponseSchema } from "../schemas/report.schema";
import {
  mapPaginationMeta,
  mapReportDetail,
  mapReportListItem,
  resolveReportImageUrl,
  symptomKeyLabel,
} from "./report.mapper";

describe("report mappers", () => {
  it("rebases host-local image URLs onto the configured API host", () => {
    expect(
      resolveReportImageUrl(
        "http://localhost/storage/reports/photo.jpg",
        "https://api.caneguard.test/api/v1",
      ),
    ).toBe("https://api.caneguard.test/storage/reports/photo.jpg");
    expect(
      resolveReportImageUrl(
        "http://127.0.0.1:8000/storage/reports/photo.jpg",
        "https://api.caneguard.test/api/v1",
      ),
    ).toBe("https://api.caneguard.test/storage/reports/photo.jpg");
    expect(
      resolveReportImageUrl(
        "https://cdn.caneguard.test/storage/reports/photo.jpg",
        "https://api.caneguard.test/api/v1",
      ),
    ).toBe("https://cdn.caneguard.test/storage/reports/photo.jpg");
  });

  it("resolves app-relative image links against localhost and LAN API bases", () => {
    const imagePath = "/api/v1/reports/report-uuid/image";

    expect(imagePath.startsWith("/")).toBe(true);
    expect(resolveReportImageUrl(imagePath, "http://localhost:8000")).toBe(
      "http://localhost:8000/api/v1/reports/report-uuid/image",
    );
    expect(resolveReportImageUrl(imagePath, "http://192.168.1.42:8000")).toBe(
      "http://192.168.1.42:8000/api/v1/reports/report-uuid/image",
    );
  });

  it("maps snake_case list fields into the domain model", () => {
    const report = mapReportListItem(paginatedReportsDto.data[0]);

    expect(report).toMatchObject({
      uuid: reportDetailDto.identity.uuid,
      referenceCode: "CG-2026-0001",
      submittedByName: "Ana Reporter",
      predictedDisease: "rust",
      province: "Batangas",
      municipality: "Nasugbu",
      observedAt: "2026-07-20T09:58:00.000Z",
      reviewStatus: "submitted_unverified",
      lifecycle: {
        caseState: "open",
        verificationOutcome: "not_determined",
        fieldValidationState: "unassigned",
        referralState: "not_referred",
      },
      mismatchReported: true,
    });
    expect(report.confidence).toBeUndefined();
  });

  it("maps the reporter role, falling back for a missing or unrecognised one", () => {
    const withRole = (role?: string) => ({
      ...paginatedReportsDto.data[0],
      reporter: { ...paginatedReportsDto.data[0].reporter, role },
    });
    for (const role of ["farmer", "field_reporter", "reviewer", "admin"] as const) {
      expect(mapReportListItem(withRole(role)).submitterRole).toBe(role);
    }
    expect(mapReportListItem(withRole(undefined)).submitterRole).toBe("field_reporter");
    expect(mapReportListItem(withRole("surveyor")).submitterRole).toBe("unknown");
    expect(mapReportListItem(withRole("constructor")).submitterRole).toBe("unknown");

    const detail = reportDetailResponseSchema.parse({
      data: { ...reportDetailDto, reporter: { ...reportDetailDto.reporter, role: "reviewer" } },
    }).data;
    expect(mapReportDetail(detail).submitterRole).toBe("reviewer");
    const legacy = reportDetailResponseSchema.parse({ data: reportDetailDto }).data;
    expect(mapReportDetail(legacy).submitterRole).toBe("field_reporter");
  });

  it("maps the list detail_request flag", () => {
    const chip = (flag: "requested" | "received") => ({
      flag,
      fields: ["crop_age"],
      requested_at: "2026-11-28T09:40:00.000Z",
      answered_at: flag === "received" ? "2026-11-28T10:00:00.000Z" : null,
    });
    const base = paginatedReportsDto.data[0];
    expect(mapReportListItem({ ...base, detail_request: chip("requested") }).detailRequestFlag).toBe("requested");
    expect(mapReportListItem({ ...base, detail_request: chip("received") }).detailRequestFlag).toBe("received");
    expect(mapReportListItem({ ...base, detail_request: null }).detailRequestFlag).toBeUndefined();
    expect(mapReportListItem(base).detailRequestFlag).toBeUndefined();
  });

  it("normalizes legacy list completion evidence for the workflow track", () => {
    const report = mapReportListItem({
      ...paginatedReportsDto.data[0],
      lifecycle: undefined,
      latest_validation: {
        visited_at: "2026-08-14T09:30:00.000Z",
        field_observation: "Field evidence recorded.",
        finding: "Requires office review.",
        action_taken: "Guidance provided.",
        assignee: null,
        fresh_photo: { available: false, url: null },
      },
    });

    expect(report.fieldValidationCompleted).toBe(true);
    expect(deriveWorkflowTrackReached(report)).toBe(2);
  });

  it("resolves relative detail image URLs against the configured API base", () => {
    const relativePath = "/storage/reports/detail-photo.jpg";
    const relativeReport = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: { ...reportDetailDto, image: { ...reportDetailDto.image, url: relativePath } },
      }).data,
    );
    const lanReport = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: { ...reportDetailDto, image: { ...reportDetailDto.image, url: relativePath } },
      }).data,
      "http://192.168.1.42:8000",
    );
    const absoluteReport = mapReportDetail(
      reportDetailResponseSchema.parse({ data: reportDetailDto }).data,
    );

    expect(relativeReport.imageUrl).toBe(
      "http://localhost:8000/storage/reports/detail-photo.jpg",
    );
    expect(lanReport.imageUrl).toBe(
      "http://192.168.1.42:8000/storage/reports/detail-photo.jpg",
    );
    expect(absoluteReport.imageUrl).toBe(reportDetailDto.image.url);
  });

  it("labels mobile checklist symptom keys and falls back to humanized text", () => {
    expect(symptomKeyLabel("rssi")).toBe("Small red-striped scale insects clustered on the underside of lower leaves");
    expect(symptomKeyLabel("yellow-midrib")).toMatch(/^Bright yellow midrib/);
    expect(symptomKeyLabel("unable-to-tell")).toBe("Unable to tell");
    expect(symptomKeyLabel("none")).toBe("None of the pictured signs are visible");
    expect(symptomKeyLabel("mosaic")).not.toBe("Mosaic");
    expect(symptomKeyLabel("constructor")).toBe("Constructor");
    expect(symptomKeyLabel("orange_spots")).toBe("Orange Spots");
  });

  it("maps detail observations and review data", () => {
    const report = mapReportDetail(
      reportDetailResponseSchema.parse({ data: reportDetailDto }).data,
    );

    expect(report.capturedAt).toBe("2026-07-20T09:55:00.000Z");
    expect(report.observedAt).toBe("2026-07-20T09:58:00.000Z");
    expect(report.scanRecordClientUuid).toBe(
      reportDetailDto.identity.scan_record_client_uuid,
    );
    expect(report.symptoms[0]).toEqual({
      id: "orange_spots",
      label: "Orange Spots",
      answer: "yes",
    });
    expect(report.imageSourceType).toBe("camera");
    expect(report.classScores).toEqual(reportDetailDto.model.class_scores);
    expect(report.modelVersion).toBe("caneguard-v1");
    expect(report.processingTimingsMs?.total).toBe(30);
    expect(report.checklistConsistency).toBe("consistent");
    expect(report.farmerOrFarmOwnerName).toBe("Juan Dela Cruz");
    expect(report.province).toBe("Batangas");
    expect(report.municipality).toBe("Nasugbu");
    expect(report.finalLatitude).toBe(14.126);
    expect(report.finalLongitude).toBe(120.6039);
    expect(report.locationSource).toBe("gps");
    expect(report.gpsAccuracy).toBe(4.25);
    expect(report.sugarcaneVariety).toBe("PSR 86");
    expect(report.cropAge).toBe("6 months");
    expect(report.caneClass).toBe("Class A");
    expect(report.affectedAreaHectares).toBe(12.5);
    expect(report.affectedAreaMeasurement).toBe("measured");
    expect(report.affectedPortionPercent).toBe(42.75);
    expect(report.affectedPortionMeasurement).toBe("measured");
    expect(report.fieldNotes).toContain("Rust symptoms");
    expect(report.mismatchReported).toBe(true);
    expect(report.reporterSuspectedCondition).toBe("smut");
    expect(report.reporterObservationText).toContain("Dark whip-like growths");
    expect(report.authorityClassifiedCondition).toBeNull();
    expect(report.actionTaken).toBeUndefined();
    expect(report.metadataCorrectionAudits).toEqual([]);
    expect(report.lifecycle).toEqual({
      caseState: "open",
      verificationOutcome: "not_determined",
      fieldValidationState: "unassigned",
      referralState: "not_referred",
    });
    expect(report.updatedAt).toBe(reportDetailDto.updated_at);
    expect(report.reviewVersion).toBe(0);
  });

  it("maps linked field surveys without recalculating their device-reported area", () => {
    const report = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          affected_fields: [{
            field_survey_id: 123,
            geometry: {
              type: "Polygon",
              coordinates: [[[122.95, 10.7], [122.951, 10.7], [122.95, 10.701], [122.95, 10.7]]],
            },
            captured_at: "2026-10-04T02:30:12.123456Z",
            area_sqm: 6075.12,
            area_source: "device_reported",
            inspector: { uuid: "inspector-1", name: "Field Inspector" },
            label: "North lot",
            outline_from_survey_id: 41,
            affected_area_sqm: 1580,
            affected_percent: 26,
            loss_rate_percent: 18.5,
          }],
        },
      }).data,
    );

    expect(report.affectedFields).toEqual([{
      fieldSurveyId: 123,
      label: "North lot",
      outlineFromSurveyId: 41,
      geometry: {
        type: "Polygon",
        coordinates: [[[122.95, 10.7], [122.951, 10.7], [122.95, 10.701], [122.95, 10.7]]],
      },
      capturedAt: "2026-10-04T02:30:12.123456Z",
      areaSqm: 6075.12,
      areaSource: "device_reported",
      inspector: { uuid: "inspector-1", name: "Field Inspector" },
      affectedAreaSqm: 1580,
      affectedPercent: 26,
      lossRatePercent: 18.5,
    }]);
  });

  // Intent: aerial_analyses stays absent (feature off) unless the server sends it.
  it("maps aerial analyses only when the server sends them", () => {
    const off = mapReportDetail(reportDetailResponseSchema.parse({ data: reportDetailDto }).data);
    expect(off.aerialAnalyses).toBeUndefined();

    const on = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          aerial_analyses: [{
            uuid: "a1",
            image_url: "/api/v1/reports/r/aerial-analyses/a1/image",
            mask_url: "/api/v1/reports/r/aerial-analyses/a1/mask",
            image_width: 400,
            image_height: 300,
            mask_width: 400,
            mask_height: 300,
            enough_canopy: true,
            normal_canopy_percent: 82,
            abnormal_canopy_percent: 18,
            canopy_coverage_percent: 71,
            model_version: "aerial-v3",
            uploaded_by: { uuid: "u1", name: "Rey" },
            created_at: "2026-11-11T04:11:03.000000Z",
          }],
        },
      }).data,
    );
    expect(on.aerialAnalyses).toHaveLength(1);
    expect(on.aerialAnalyses?.[0]).toMatchObject({
      uuid: "a1",
      enoughCanopy: true,
      abnormalCanopyPercent: 18,
      canopyCoveragePercent: 71,
    });
    expect(on.aerialAnalyses?.[0].imageUrl).toMatch(/^https?:\/\/.+\/aerial-analyses\/a1\/image$/);
    expect(on.affectedFields).toEqual([]);
  });

  it("maps the boundary the inspector attached, arrived or not", () => {
    const attached = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          inspector_attachment: {
            client_uuid: "client-1",
            arrived: true,
            confirmed: false,
            field_survey: {
              field_survey_id: 41,
              geometry: {
                type: "Polygon",
                coordinates: [[[122.95, 10.7], [122.951, 10.7], [122.95, 10.701], [122.95, 10.7]]],
              },
              captured_at: "2026-10-04T02:30:12.123456Z",
              area_sqm: 5000.5,
              area_source: "device_reported",
              inspector: { uuid: "inspector-1", name: "Field Inspector" },
              affected_area_sqm: 1250.125,
              affected_percent: 25,
            },
          },
        },
      }).data,
    );
    expect(attached.inspectorAttachment).toMatchObject({
      clientUuid: "client-1",
      arrived: true,
      confirmed: false,
      boundary: { fieldSurveyId: 41, areaSqm: 5000.5, affectedAreaSqm: 1250.125, affectedPercent: 25 },
    });

    const waiting = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          inspector_attachment: { client_uuid: "client-2", arrived: false, confirmed: false, field_survey: null },
        },
      }).data,
    );
    expect(waiting.inspectorAttachment).toEqual({
      clientUuid: "client-2",
      arrived: false,
      confirmed: false,
      boundary: null,
    });
    expect(mapReportDetail(reportDetailResponseSchema.parse({ data: reportDetailDto }).data).inspectorAttachment).toBeNull();
  });

  it("preserves RSSI as reporter observation evidence while keeping the model result unchanged", () => {
    const rssi = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          model: {
            ...reportDetailDto.model,
            predicted_label: "rust",
          },
          reporter_observation: {
            mismatch_reported: true,
            reporter_suspected_condition: "RSSI",
            reporter_observation_text: "RSSI concern observed in the field.",
          },
        },
      }).data,
    );

    expect(rssi.reporterSuspectedCondition).toBe("RSSI");
    expect(rssi.reporterObservationText).toBe("RSSI concern observed in the field.");
    expect(rssi.mismatchReported).toBe(true);
    expect(rssi.predictedDisease).toBe("rust");
    expect(rssi.classScores).toEqual(reportDetailDto.model.class_scores);
  });

  it("maps completed field validation evidence into the review model", () => {
    const report = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          lifecycle: undefined,
          field_validation_assignment: completedFieldValidationAssignmentDto,
        },
      }).data,
    );

    expect(report.fieldValidationCompleted).toBe(true);
    expect(deriveWorkflowTrackReached(report)).toBe(2);
    expect(report.fieldValidationAssignment?.completion).toEqual({
      fieldObservation:
        "Fresh observation from the assigned validation visit.",
      fieldFinding: "The field finding is preserved as separate evidence.",
      actionTaken: "Provided field guidance and recorded the next action.",
      followUpOutcome: "improved",
      visitedAt: "2026-08-14T09:30:00.000Z",
      freshPhoto: {
        available: false,
        url: undefined,
      },
    });
  });

  it("maps the referral lifecycle and preserves the office snapshot", () => {
    const report = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          referral: reportReferralDto,
          lifecycle: { ...reportDetailDto.lifecycle, referral_state: "referred" },
        },
      }).data,
    );

    expect(report.referral).toMatchObject({
      destination: "Regional crop protection office",
      reference: "SRA-2026-0042",
      referralDate: "2026-09-04",
      note: "Please review the mismatch.",
      officeContext: {
        caseState: "open",
        verificationOutcome: "not_determined",
        actionTaken: "referred_for_expert_validation",
        notes: "The office is awaiting expert input.",
        reviewer: { name: "Maria Reviewer" },
      },
    });
    expect(report.lifecycle?.referralState).toBe("referred");
  });

  it("maps canonical linkage without changing submitted model evidence", () => {
    const linked = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          duplicate_linkage: {
            is_duplicate: true,
            canonical_case: {
              uuid: "canonical-report",
              reference_code: "CG-2026-0002",
              submitted_at: "2026-07-20T10:00:00.000Z",
            },
            linked_by: { uuid: "reviewer-1", name: "Maria Reviewer" },
            linked_at: "2026-07-20T11:00:00.000Z",
            reason: "The cases may describe the same field observation.",
          },
        },
      }).data,
    );

    expect(linked.canonicalLinkage).toEqual({
      isDuplicate: true,
      canonicalCase: {
        uuid: "canonical-report",
        referenceCode: "CG-2026-0002",
        submittedAt: "2026-07-20T10:00:00.000Z",
      },
      linkedBy: { uuid: "reviewer-1", name: "Maria Reviewer" },
      linkedAt: "2026-07-20T11:00:00.000Z",
      reason: "The cases may describe the same field observation.",
    });
    expect(linked.predictedDisease).toBe("rust");
  });

  it("derives lifecycle dimensions when an older API omits them", () => {
    const legacyDetail = Object.fromEntries(
      Object.entries(reportDetailDto).filter(([key]) => key !== "lifecycle"),
    );
    const report = mapReportDetail(
      reportDetailResponseSchema.parse({ data: legacyDetail }).data,
    );

    expect(report.lifecycle?.caseState).toBe("open");
    expect(report.lifecycle?.verificationOutcome).toBe("not_determined");
  });

  it("maps an audited metadata correction without changing submitted evidence", () => {
    const report = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          audit: {
            metadata_corrections: [
              {
                id: 4,
                field: "barangay",
                original_value: "Mabini",
                corrected_value: "Poblacion",
                actor: { uuid: "reviewer-1", name: "Maria Reviewer" },
                created_at: "2026-07-20T10:30:00.000Z",
                reason: "The location sheet had a transcription error.",
              },
            ],
          },
        },
      }).data,
    );

    expect(report.metadataCorrectionAudits).toEqual([
      {
        id: 4,
        field: "barangay",
        originalValue: "Mabini",
        correctedValue: "Poblacion",
        actorName: "Maria Reviewer",
        createdAt: "2026-07-20T10:30:00.000Z",
        reason: "The location sheet had a transcription error.",
      },
    ]);
    expect(report.predictedDisease).toBe("rust");
  });

  it("maps an authority classification without changing the model result", () => {
    const report = mapReportDetail(
      reportDetailResponseSchema.parse({ data: staffClassifiedReportDetailDto }).data,
    );

    expect(report.authorityClassifiedCondition).toBe("rssi");
    expect(report.predictedDisease).toBe("rust");
  });

  it("maps Laravel pagination metadata", () => {
    expect(mapPaginationMeta(paginatedReportsDto.meta)).toEqual({
      currentPage: 1,
      from: 1,
      lastPage: 1,
      perPage: 15,
      to: 1,
      total: 1,
    });
  });

  it("maps plot area and measurement provenance while still parsing older payloads without them", () => {
    const withNewFields = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: {
          ...reportDetailDto,
          observations: {
            ...reportDetailDto.observations,
            plot_area_hectares: 1.2,
            plot_area_measurement: "measured",
            affected_area_hectares: 0.3,
            affected_area_measurement: "measured",
            affected_portion_percent: 25,
            affected_portion_measurement: "measured",
          },
          affected_fields: [{
            field_survey_id: 99,
            geometry: {
              type: "Polygon",
              coordinates: [[[122.95, 10.7], [122.951, 10.7], [122.95, 10.701], [122.95, 10.7]]],
            },
            captured_at: "2026-10-04T02:30:12.123456Z",
            area_sqm: 12_000,
            area_source: "device_reported",
            inspector: { uuid: "inspector-1", name: "Field Inspector" },
            affected_area_sqm: 3_000,
            affected_area_measurement: "measured",
            affected_percent: 25,
            loss_rate_percent: null,
          }],
        },
      }).data,
    );

    expect(withNewFields.plotAreaHectares).toBe(1.2);
    expect(withNewFields.plotAreaMeasurement).toBe("measured");
    expect(withNewFields.affectedAreaHectares).toBe(0.3);
    expect(withNewFields.affectedAreaMeasurement).toBe("measured");
    expect(withNewFields.affectedPortionPercent).toBe(25);
    expect(withNewFields.affectedPortionMeasurement).toBe("measured");
    expect(withNewFields.affectedFields?.[0]?.affectedAreaMeasurement).toBe("measured");

    const legacyObservations = Object.fromEntries(
      Object.entries(reportDetailDto.observations).filter(
        ([key]) => key !== "affected_area_measurement" && key !== "affected_portion_measurement",
      ),
    );
    const legacyParsed = mapReportDetail(
      reportDetailResponseSchema.parse({
        data: { ...reportDetailDto, observations: legacyObservations },
      }).data,
    );
    expect(legacyParsed.plotAreaHectares).toBeUndefined();
    expect(legacyParsed.plotAreaMeasurement).toBeUndefined();
    expect(legacyParsed.affectedAreaHectares).toBe(12.5);
  });

  it("maps detail requests, including unknown answers and PHP's empty-array answers", () => {
    const person = { uuid: "u1", name: "Ana" };
    const open = {
      uuid: "r2", fields: ["crop_age"], message: "Needed", status: "open", answers: [], ignored_fields: [],
      requested_by: person, answered_by: null, requested_at: "2026-11-28T06:00:00Z", answered_at: null, closed_at: null,
    };
    const answered = {
      ...open, uuid: "r1", fields: ["crop_age", "cane_class"], status: "answered",
      answers: { crop_age: { value: "7 months" }, cane_class: { unknown: true } },
      ignored_fields: ["cane_class"], answered_by: person, answered_at: "2026-11-29T01:00:00Z",
    };
    const report = mapReportDetail(
      reportDetailResponseSchema.parse({ data: { ...reportDetailDto, detail_requests: [open, answered] } }).data,
    );

    expect(report.detailRequests?.[0]).toMatchObject({ uuid: "r2", status: "open", answers: {}, requestedBy: person });
    expect(report.detailRequests?.[1].answers).toEqual({ crop_age: { value: "7 months" }, cane_class: { unknown: true } });
    expect(report.detailRequests?.[1].ignoredFields).toEqual(["cane_class"]);
  });

  it("accepts detail_request history entries", () => {
    const parsed = reportDetailResponseSchema.parse({
      data: {
        ...reportDetailDto,
        case_history: {
          entries: [{
            id: "details-requested-r1", type: "detail_request", type_label: "Details requested",
            timestamp: "2026-11-28T06:00:00Z", actor: "Ana", fields: [{ label: "Details", value: "Crop age" }],
          }],
          available: true,
          sources: { review_events: true, corrections: true, assignments: true, consults: true },
        },
      },
    });
    expect(mapReportDetail(parsed.data).caseHistory?.entries[0].type).toBe("detail_request");
  });

  it("rejects an unknown request status", () => {
    expect(() => reportDetailResponseSchema.parse({
      data: { ...reportDetailDto, detail_requests: [{ uuid: "x", fields: [], message: null, status: "nope", answers: null, ignored_fields: [], requested_by: null, answered_by: null, requested_at: "2026-11-28T06:00:00Z", answered_at: null, closed_at: null }] },
    })).toThrow();
  });
});
