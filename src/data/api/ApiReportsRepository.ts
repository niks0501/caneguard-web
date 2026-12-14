import axios, { type AxiosInstance } from "axios";
import { z } from "zod";
import { ApiError } from "../../api/ApiError";
import { HarvestConflictError } from "../../api/HarvestConflictError";
import { axiosClient } from "../../api/axiosClient";
import type { ReportsRepository } from "../contracts/ReportsRepository";
import type { HarvestOutcome, HarvestOutcomeInput } from "../../domain/caneValue.types";
import type { MonthlyReportSummary } from "../../domain/dashboard.types";
import type { UpdateAffectedFieldsInput, UpdateAffectedFieldsResult } from "../../domain/fieldSurvey.types";
import type {
  AerialAnalysis,
  Advisory,
  AdvisoryDeleteResult,
  AdvisoryInput,
  AdvisoryUpdateInput,
  DetailRequestInput,
  PriorityInput,
  DiseaseReport,
  FieldValidationAssignment,
  FarmerCandidate,
  FarmerLinkResult,
  FarmerSearchInput,
  PaginatedReports,
  PossibleRecentMatches,
  ReportDetailRequest,
  ReportFilters,
} from "../../domain/report.types";
import type {
  DuplicateLinkInput,
  DuplicateUnlinkInput,
  ReportReviewInput,
  ValidationRoundUpdateInput,
  ValidationRoundWithdrawInput,
} from "../../domain/review.types";
import { env } from "../../config/env";
import { mapPossibleRecentMatches } from "./mappers/duplicate.mapper";
import {
  mapAdvisory,
  mapAerialAnalysis,
  mapFarmerCandidate,
  mapHarvestOutcome,
  mapLinkedFarmer,
  mapPaginationMeta,
  mapReportAffectedField,
  mapDetailRequest,
  mapReportDetail,
  mapValidationRound,
  mapReportListItem,
} from "./mappers/report.mapper";
import { mapMonthlyReportSummary } from "./mappers/reporting.mapper";
import {
  advisoriesResponseSchema,
  advisoryDeleteResponseSchema,
  advisoryResponseSchema,
  aerialAnalysisResponseSchema,
  aerialRemovalResponseSchema,
  detailRequestResponseSchema,
  farmerCandidatesResponseSchema,
  farmerLinkResponseSchema,
  farmerUnlinkResponseSchema,
  harvestConflictSchema,
  harvestOutcomeResponseSchema,
  possibleRecentMatchesResponseSchema,
  reportDetailResponseSchema,
  reportListResponseSchema,
  reviewResponseSchema,
  validationRoundResponseSchema,
  updateAffectedFieldsResponseSchema,
} from "./schemas/report.schema";
import { monthlyReportSummaryResponseSchema } from "./schemas/reporting.schema";

const sortValues = {
  newest: "-submitted_at",
  oldest: "submitted_at",
  due_soonest: "due_soonest",
  priority: "priority",
} as const;

const openCaseResponseSchema = z.object({
  data: z.object({
    uuid: z.string(),
    first_reviewed_at: z.iso.datetime({ offset: true }).nullable(),
  }),
});

function toQueryParams(
  filters: ReportFilters = {},
  includePagination = true,
) {
  return {
    page: includePagination ? filters.page : undefined,
    per_page: includePagination ? filters.perPage : undefined,
    queue: filters.queue,
    search: filters.search?.trim() || undefined,
    workflow_status:
      filters.workflowStatus && filters.workflowStatus !== "all"
        ? filters.workflowStatus
        : undefined,
    reviewer: filters.reviewer?.trim() || undefined,
    status:
      filters.status && filters.status !== "all" ? filters.status : undefined,
    predicted_label:
      filters.disease && filters.disease !== "all"
        ? filters.disease
        : undefined,
    barangay:
      filters.barangay && filters.barangay !== "all"
        ? filters.barangay
        : undefined,
    farmer_link: filters.farmerLink,
    location:
      filters.location && filters.location !== "all"
        ? filters.location
        : undefined,
    case_state:
      filters.caseState && filters.caseState !== "all"
        ? filters.caseState
        : undefined,
    verification_outcome:
      filters.verificationOutcome && filters.verificationOutcome !== "all"
        ? filters.verificationOutcome
        : undefined,
    field_validation_state:
      filters.fieldValidationState && filters.fieldValidationState !== "all"
        ? filters.fieldValidationState
        : undefined,
    authority_classified_condition:
      filters.staffClassifiedCondition &&
      filters.staffClassifiedCondition !== "all"
        ? filters.staffClassifiedCondition
        : undefined,
    concern:
      filters.reportedConcern && filters.reportedConcern !== "all"
        ? filters.reportedConcern
        : undefined,
    follow_up_outcome:
      filters.followUpOutcome && filters.followUpOutcome !== "all"
        ? filters.followUpOutcome
        : undefined,
    date_from: filters.dateFrom,
    date_to: filters.dateTo,
    sort: filters.sort ? sortValues[filters.sort] : undefined,
  };
}

/** Sends only the fields the caller set; a blank code is left for the server to generate. */
function toAdvisoryPayload(input: AdvisoryUpdateInput) {
  const code = input.code?.trim();
  return {
    ...(input.title !== undefined ? { title: input.title.trim() } : {}),
    ...(input.content !== undefined ? { content: input.content.trim() } : {}),
    ...(input.category !== undefined ? { category: input.category } : {}),
    ...(code ? { code } : {}),
  };
}

export class ApiReportsRepository implements ReportsRepository {
  private readonly client: AxiosInstance;

  constructor(client: AxiosInstance = axiosClient) {
    this.client = client;
  }

  async listAdvisories(): Promise<Advisory[]> {
    const response = await this.client.get('/api/v1/advisories');
    return advisoriesResponseSchema.parse(response.data).data.map(mapAdvisory);
  }

  async createAdvisory(input: AdvisoryInput): Promise<Advisory> {
    const response = await this.client.post('/api/v1/advisories', toAdvisoryPayload(input));
    return mapAdvisory(advisoryResponseSchema.parse(response.data).data);
  }

  async updateAdvisory(advisoryUuid: string, input: AdvisoryUpdateInput): Promise<Advisory> {
    const response = await this.client.patch(`/api/v1/advisories/${advisoryUuid}`, toAdvisoryPayload(input));
    return mapAdvisory(advisoryResponseSchema.parse(response.data).data);
  }

  async deleteAdvisory(advisoryUuid: string): Promise<AdvisoryDeleteResult> {
    const response = await this.client.delete(`/api/v1/advisories/${advisoryUuid}`);
    return advisoryDeleteResponseSchema.parse(response.data).data;
  }

  async listReports(filters?: ReportFilters): Promise<PaginatedReports> {
    const response = await this.client.get("/api/v1/reports", {
      params: toQueryParams(filters),
    });
    const dto = reportListResponseSchema.parse(response.data);

    return {
      reports: dto.data.map(mapReportListItem),
      meta: mapPaginationMeta(dto.meta),
    };
  }

  async exportReports(filters?: ReportFilters): Promise<Blob> {
    const response = await this.client.get<ArrayBuffer>("/api/v1/reports/export", {
      params: toQueryParams(filters, false),
      responseType: "arraybuffer",
    });

    const contentType = response.headers["content-type"];
    return new Blob([response.data], {
      type: typeof contentType === "string"
        ? contentType
        : "text/csv;charset=utf-8",
    });
  }

  async getMonthlySummary(month?: string): Promise<MonthlyReportSummary> {
    const response = await this.client.get("/api/v1/reports/summary", {
      params: month ? { month } : undefined,
    });
    return mapMonthlyReportSummary(
      monthlyReportSummaryResponseSchema.parse(response.data),
    );
  }

  async getReportById(reportId: string): Promise<DiseaseReport | null> {
    try {
      const response = await this.client.get(
        `/api/v1/reports/${encodeURIComponent(reportId)}`,
      );
      return mapReportDetail(reportDetailResponseSchema.parse(response.data).data);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  }

  async openCase(reportId: string): Promise<{ firstReviewedAt: string | null }> {
    const response = await this.client.post(
      `/api/v1/reports/${encodeURIComponent(reportId)}/open`,
    );
    const parsed = openCaseResponseSchema.parse(response.data);

    return { firstReviewedAt: parsed.data.first_reviewed_at };
  }

  async claimReview(reportId: string, options: { takeover?: boolean } = {}): Promise<boolean> {
    try {
      await this.client.post(
        `/api/v1/reports/${encodeURIComponent(reportId)}/review-claim`,
        options.takeover ? { takeover: true } : {},
      );
      return true;
    } catch (error) {
      // 423 Locked: another reviewer holds the case right now.
      if (error instanceof ApiError && error.status === 423) return false;
      throw error;
    }
  }

  async releaseReview(reportId: string, note?: string): Promise<void> {
    await this.client.delete(
      `/api/v1/reports/${encodeURIComponent(reportId)}/review-claim`,
      note?.trim() ? { data: { note: note.trim() } } : undefined,
    );
  }

  async getPossibleRecentMatches(
    reportId: string,
  ): Promise<PossibleRecentMatches> {
    const response = await this.client.get(
      `/api/v1/reports/${encodeURIComponent(reportId)}/possible-matches`,
    );
    return mapPossibleRecentMatches(
      possibleRecentMatchesResponseSchema.parse(response.data),
    );
  }

  async setPossibleMatchDismissed(reportId: string, candidateId: string, dismissed: boolean): Promise<void> {
    const url = `/api/v1/reports/${encodeURIComponent(reportId)}/possible-matches/${encodeURIComponent(candidateId)}/dismiss`;
    if (dismissed) await this.client.post(url);
    else await this.client.delete(url);
  }

  async updatePriority(reportId: string, input: PriorityInput): Promise<DiseaseReport> {
    const response = await this.client.patch(
      `/api/v1/reports/${encodeURIComponent(reportId)}/priority`,
      { priority: input.priority, reason: input.reason, expected_version: input.expectedVersion },
    );
    return mapReportDetail(reportDetailResponseSchema.parse(response.data).data);
  }

  async updateReview(
    reportId: string,
    input: ReportReviewInput,
  ): Promise<DiseaseReport> {
    const payload: Record<string, unknown> = {
      expected_version: input.expectedVersion,
    };

    if (input.status !== undefined) payload.status = input.status;
    // Blank notes are omitted so a saved note is never erased by accident.
    const notes = input.notes?.trim();
    if (notes) payload.notes = notes;
    if (input.clearNotes) payload.clear_review_notes = true;
    if (input.authorityClassifiedCondition !== undefined) {
      payload.authority_classified_condition = input.authorityClassifiedCondition;
    }
    if (input.verificationOutcome !== undefined) {
      payload.verification_outcome = input.verificationOutcome;
    }
    if (input.actionTaken !== undefined) {
      payload.action_taken = input.actionTaken;
    }
    if (input.advisoryUuid !== undefined) {
      payload.advisory_uuid = input.advisoryUuid;
    }
    if (input.fieldValidationState !== undefined) {
      payload.field_validation_state = input.fieldValidationState;
    }
    if (input.fieldValidationAssigneeUuid !== undefined) {
      payload.field_validation_assignee_uuid = input.fieldValidationAssigneeUuid;
    }
    if (input.fieldValidationTargetDate !== undefined) {
      payload.field_validation_target_date = input.fieldValidationTargetDate;
    }
    if (input.caseState !== undefined) payload.case_state = input.caseState;
    if (input.followUp !== undefined) {
      payload.follow_up = {
        assignee_uuid: input.followUp.assigneeUuid,
        ...(input.followUp.targetVisitDate ? { target_visit_date: input.followUp.targetVisitDate } : {}),
      };
    }
    if (input.metadataCorrections !== undefined) {
      payload.metadata_corrections = {
        barangay: input.metadataCorrections.barangay,
        farmer_or_farm_owner_name:
          input.metadataCorrections.farmerOrFarmOwnerName,
        province: input.metadataCorrections.province,
        municipality: input.metadataCorrections.municipality,
        plot_area_hectares: input.metadataCorrections.plotAreaHectares,
        affected_area_hectares:
          input.metadataCorrections.affectedAreaHectares,
        affected_portion_percent:
          input.metadataCorrections.affectedPortionPercent,
        final_latitude: input.metadataCorrections.finalLatitude,
        final_longitude: input.metadataCorrections.finalLongitude,
        location_source: input.metadataCorrections.locationSource,
        gps_accuracy: input.metadataCorrections.gpsAccuracy,
      };
    }
    if (input.correctionReason !== undefined) {
      payload.correction_reason = input.correctionReason.trim() || null;
    }

    const response = await this.client.patch(
      `/api/v1/reports/${encodeURIComponent(reportId)}/review`,
      payload,
    );

    return mapReportDetail(reviewResponseSchema.parse(response.data).data);
  }

  async updateValidationRound(
    reportId: string,
    roundUuid: string,
    input: ValidationRoundUpdateInput,
  ): Promise<FieldValidationAssignment> {
    const response = await this.client.patch(
      `/api/v1/reports/${encodeURIComponent(reportId)}/validation-rounds/${encodeURIComponent(roundUuid)}`,
      {
        expected_version: input.expectedVersion,
        ...(input.assigneeUuid !== undefined ? { assignee_uuid: input.assigneeUuid } : {}),
        ...(input.targetVisitDate !== undefined ? { target_visit_date: input.targetVisitDate } : {}),
      },
    );

    return mapValidationRound(validationRoundResponseSchema.parse(response.data).data, env.apiBaseUrl);
  }

  async withdrawValidationRound(
    reportId: string,
    roundUuid: string,
    input: ValidationRoundWithdrawInput,
  ): Promise<FieldValidationAssignment> {
    const response = await this.client.post(
      `/api/v1/reports/${encodeURIComponent(reportId)}/validation-rounds/${encodeURIComponent(roundUuid)}/withdraw`,
      { expected_version: input.expectedVersion },
    );

    return mapValidationRound(validationRoundResponseSchema.parse(response.data).data, env.apiBaseUrl);
  }

  async linkDuplicate(
    reportId: string,
    input: DuplicateLinkInput,
  ): Promise<DiseaseReport> {
    const response = await this.client.post(
      `/api/v1/reports/${encodeURIComponent(reportId)}/duplicate-link`,
      {
        canonical_report_uuid: input.canonicalReportUuid,
        reason: input.reason?.trim() || undefined,
        expected_version: input.expectedVersion,
        // Omitted unless set: linking stays non-destructive by default.
        close_duplicate: input.closeDuplicate ? true : undefined,
      },
    );

    return mapReportDetail(reviewResponseSchema.parse(response.data).data);
  }

  async updateAffectedFields(
    reportId: string,
    input: UpdateAffectedFieldsInput,
  ): Promise<UpdateAffectedFieldsResult> {
    const response = await this.client.put(
      `/api/v1/reports/${encodeURIComponent(reportId)}/affected-fields`,
      {
        expected_version: input.expectedVersion,
        affected_fields: input.affectedFields.map((field) => ({
          field_survey_id: field.fieldSurveyId,
        })),
      },
    );
    const data = updateAffectedFieldsResponseSchema.parse(response.data).data;

    return {
      affectedFields: data.affected_fields.map(mapReportAffectedField),
      version: data.version,
      updatedAt: data.updated_at,
    };
  }

  async createDetailRequest(reportId: string, input: DetailRequestInput): Promise<ReportDetailRequest> {
    const response = await this.client.post(
      `/api/v1/reports/${encodeURIComponent(reportId)}/detail-requests`,
      {
        fields: input.fields,
        message: input.message?.trim() || undefined,
        expected_version: input.expectedVersion,
      },
    );

    return mapDetailRequest(detailRequestResponseSchema.parse(response.data).data);
  }

  async withdrawDetailRequest(reportId: string, requestUuid: string): Promise<ReportDetailRequest> {
    const response = await this.client.post(
      `/api/v1/reports/${encodeURIComponent(reportId)}/detail-requests/${encodeURIComponent(requestUuid)}/withdraw`,
    );

    return mapDetailRequest(detailRequestResponseSchema.parse(response.data).data);
  }

  async getFarmerSuggestions(reportId: string): Promise<FarmerCandidate[]> {
    const response = await this.client.get(
      `/api/v1/reports/${encodeURIComponent(reportId)}/farmer-suggestions`,
    );

    return farmerCandidatesResponseSchema.parse(response.data).data.map(mapFarmerCandidate);
  }

  async searchFarmers(reportId: string, input: FarmerSearchInput): Promise<FarmerCandidate[]> {
    const response = await this.client.get(
      `/api/v1/reports/${encodeURIComponent(reportId)}/farmer-search`,
      {
        params: {
          q: input.query?.trim() || undefined,
          barangay: input.barangay && input.barangay !== "all" ? input.barangay : undefined,
        },
      },
    );

    return farmerCandidatesResponseSchema.parse(response.data).data.map(mapFarmerCandidate);
  }

  async linkFarmer(reportId: string, farmerUuid: string): Promise<FarmerLinkResult> {
    const response = await this.client.post(
      `/api/v1/reports/${encodeURIComponent(reportId)}/farmers`,
      { farmer_uuid: farmerUuid },
    );
    const body = farmerLinkResponseSchema.parse(response.data);

    return {
      farmer: mapLinkedFarmer(body.data),
      warnings: body.warnings,
      changed: response.status === 201,
    };
  }

  async unlinkFarmer(reportId: string, farmerUuid: string, reason: string): Promise<{ changed: boolean }> {
    const response = await this.client.delete(
      `/api/v1/reports/${encodeURIComponent(reportId)}/farmers/${encodeURIComponent(farmerUuid)}`,
      { data: { reason: reason.trim() } },
    );

    return { changed: farmerUnlinkResponseSchema.parse(response.data).meta.changed };
  }

  async recordHarvestOutcome(reportId: string, input: HarvestOutcomeInput): Promise<{ harvest: HarvestOutcome; created: boolean }> {
    const url = `/api/v1/reports/${encodeURIComponent(reportId)}/harvest-outcome`;
    const body = {
      ...(input.fieldSurveyId === undefined ? {} : { field_survey_id: input.fieldSurveyId }),
      unit: input.unit,
      amount: input.amount,
      harvest_date: input.harvestDate,
      source: input.source,
      note: input.note ?? null,
    };
    try {
      const response = input.correctCropYear === undefined
        ? await this.client.post(url, { ...body, ...(input.requestId === undefined ? {} : { request_id: input.requestId }) })
        : await this.client.put(url, {
          ...body,
          crop_year: input.correctCropYear,
          ...(input.expectedVersion === undefined ? {} : { expected_version: input.expectedVersion }),
        });
      const data = harvestOutcomeResponseSchema.parse(response.data).data;

      return { harvest: mapHarvestOutcome(data.harvest_outcome), created: data.created };
    } catch (error) {
      // The client interceptor wraps the axios error; the 409 body carries the current record.
      const raw = error instanceof ApiError ? error.cause : error;
      const conflict = axios.isAxiosError(raw) && raw.response?.status === 409
        ? harvestConflictSchema.safeParse(raw.response.data)
        : null;
      if (conflict?.success) {
        throw new HarvestConflictError(
          conflict.data.message,
          conflict.data.code === "HARVEST_EXISTS" ? "exists" : "stale",
          mapHarvestOutcome(conflict.data.data.harvest_outcome),
          error,
        );
      }
      throw error;
    }
  }

  async addAerialAnalysis(reportId: string, image: File): Promise<AerialAnalysis> {
    const body = new FormData();
    body.append("image", image);
    const response = await this.client.post(
      `/api/v1/reports/${encodeURIComponent(reportId)}/aerial-analyses`,
      body,
      // The server runs the model before it answers.
      { timeout: 90_000 },
    );

    return mapAerialAnalysis(aerialAnalysisResponseSchema.parse(response.data).data);
  }

  async removeAerialAnalysis(reportId: string, analysisUuid: string): Promise<{ removalId: string }> {
    const response = await this.client.delete(
      `/api/v1/reports/${encodeURIComponent(reportId)}/aerial-analyses/${encodeURIComponent(analysisUuid)}`,
    );

    return { removalId: aerialRemovalResponseSchema.parse(response.data).data.removal_id };
  }

  async restoreAerialAnalysis(
    reportId: string,
    analysisUuid: string,
    removalId: string,
  ): Promise<AerialAnalysis> {
    const response = await this.client.post(
      `/api/v1/reports/${encodeURIComponent(reportId)}/aerial-analyses/${encodeURIComponent(analysisUuid)}/restore`,
      { removal_id: removalId },
    );

    return mapAerialAnalysis(aerialAnalysisResponseSchema.parse(response.data).data);
  }

  async getAerialMask(maskUrl: string): Promise<Blob> {
    const response = await this.client.get<Blob>(maskUrl, { responseType: "blob" });

    return response.data;
  }

  async unlinkDuplicate(
    reportId: string,
    input: DuplicateUnlinkInput,
  ): Promise<DiseaseReport> {
    const response = await this.client.delete(
      `/api/v1/reports/${encodeURIComponent(reportId)}/duplicate-link`,
      {
        data: {
          reason: input.reason?.trim() || undefined,
          expected_version: input.expectedVersion,
          reopen: input.reopen,
        },
      },
    );

    return mapReportDetail(reviewResponseSchema.parse(response.data).data);
  }
}
