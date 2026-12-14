import type {
  SubmitterRole,
  AerialAnalysis,
  Advisory,
  DiseaseReport,
  FieldValidationAssignment,
  FarmerCandidate,
  IdentificationGap,
  LinkedFarmer,
  PaginationMeta,
  ReportCaseHistory,
  ReportDetailRequest,
} from "../../../domain/report.types";
import type { InspectorBoundaryAttachment, ReportAffectedField } from "../../../domain/fieldSurvey.types";
import type {
  AdvisoryDto,
  FarmerCandidateDto,
  HarvestOutcomeDto,
  LinkedFarmerDto,
  ReportDetailDto,
  ReportDetailRequestDto,
  ReportListItemDto,
  ReportListResponseDto,
} from "../schemas/report.schema";
import { env } from "../../../config/env";
import { submitterRoleLabels } from "../../../domain/report.metadata";
import type { CaneValue, HarvestOutcome } from "../../../domain/caneValue.types";
import { mapReportLifecycle } from "./lifecycle.mapper";

export function mapHarvestOutcome(dto: HarvestOutcomeDto): HarvestOutcome {
  return {
    id: dto.id,
    fieldSurveyId: dto.field_survey_id,
    lineageRootId: dto.lineage_root_id,
    version: dto.version,
    cropYear: dto.crop_year,
    cropYearLabel: dto.crop_year_label,
    tonnes: dto.tonnes,
    tonnesPerHectare: dto.tonnes_per_hectare,
    enteredUnit: dto.entered_unit,
    enteredAmount: dto.entered_amount,
    truckloadTonnes: dto.truckload_t,
    harvestDate: dto.harvest_date,
    source: dto.source,
    note: dto.note,
    plotHectares: dto.plot_hectares,
    estimatedTonnes: dto.estimated_tonnes,
    shortfallTonnes: dto.shortfall_tonnes,
    recordedByName: dto.recorded_by?.name ?? null,
    recordedAt: dto.recorded_at,
  };
}

function mapCaneValue(dto: NonNullable<ReportDetailDto["cane_value"]>): CaneValue {
  return {
    fieldSurveyIds: dto.field_survey_ids,
    estimatedYield: dto.estimated_yield.status === "estimated"
      ? {
          status: "estimated",
          plotHectares: dto.estimated_yield.plot_hectares,
          tonnes: dto.estimated_yield.tonnes,
          truckloads: dto.estimated_yield.truckloads,
        }
      : { status: "not_estimated", reason: dto.estimated_yield.reason },
    exposure: dto.exposure.status === "estimated"
      ? {
          status: "estimated",
          affectedHectares: dto.exposure.affected_hectares,
          tonnes: dto.exposure.tonnes,
          phpLow: dto.exposure.php_low,
          phpHigh: dto.exposure.php_high,
        }
      : { status: "not_estimated", reason: dto.exposure.reason },
    fields: dto.fields.map((field) => ({
      lineageRootId: field.lineage_root_id,
      fieldSurveyId: field.field_survey_id,
      plotHectares: field.plot_hectares,
      farmerReported: field.farmer_reported,
    })),
    actualLoss: dto.actual_loss.status === "recorded"
      ? { status: "recorded", caption: dto.actual_loss.caption, harvests: dto.actual_loss.harvests.map(mapHarvestOutcome) }
      : { status: "not_recorded" },
    referenceSet: { version: dto.reference_set.version, recordedAt: dto.reference_set.recorded_at },
    missingKeys: dto.missing_keys,
  };
}

const humanize = (value: string) =>
  value
    .split(/[_-]/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

/** Observation labels for the mobile checklist `symptom_keys` (checklistConsistency.ts). */
const SYMPTOM_KEY_LABELS: Record<string, string> = {
  mosaic:
    "Contrasting islands or streaks of normal green among paler green or yellowish leaf areas",
  rust: "Raised rust-colored or orange-brown spots or pustules, mainly on the leaf underside",
  "yellow-midrib":
    "Bright yellow midrib on lower or older leaves, or yellowing spreading outward from the midrib",
  smut: "Dark, whip-like growth emerging from the central shoot or stalk",
  rssi: "Small red-striped scale insects clustered on the underside of lower leaves",
  none: "None of the pictured signs are visible",
  "something-else": "Something else",
  "unable-to-tell": "Unable to tell",
};

export const symptomKeyLabel = (key: string) =>
  Object.hasOwn(SYMPTOM_KEY_LABELS, key) ? SYMPTOM_KEY_LABELS[key] : humanize(key);

/** Resolve app-relative API links and rebase legacy host-local URLs onto the API host. */
export function resolveApiUrl(
  apiUrl: string | null | undefined,
  apiBaseUrl: string,
): string | undefined {
  if (!apiUrl) return undefined;

  try {
    const url = new URL(apiUrl, apiBaseUrl);
    if (["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname)) {
      const apiOrigin = new URL(apiBaseUrl);
      url.protocol = apiOrigin.protocol;
      url.hostname = apiOrigin.hostname;
      url.port = apiOrigin.port;
    }
    return url.href;
  } catch {
    return apiUrl;
  }
}

export function resolveReportImageUrl(
  imageUrl: string | null | undefined,
  apiBaseUrl: string,
): string | undefined {
  return resolveApiUrl(imageUrl, apiBaseUrl);
}

export function mapDetailRequest(dto: ReportDetailRequestDto): ReportDetailRequest {
  const answers: ReportDetailRequest["answers"] = {};
  if (dto.answers && !Array.isArray(dto.answers)) {
    for (const field of dto.fields) {
      const answer = dto.answers[field];
      if (answer) answers[field] = answer;
    }
  }

  return {
    uuid: dto.uuid,
    fields: dto.fields,
    message: dto.message,
    status: dto.status,
    answers,
    ignoredFields: dto.ignored_fields,
    requestedBy: dto.requested_by,
    answeredBy: dto.answered_by,
    requestedAt: dto.requested_at,
    answeredAt: dto.answered_at,
    closedAt: dto.closed_at,
  };
}

export function mapLinkedFarmer(dto: LinkedFarmerDto): LinkedFarmer {
  return {
    uuid: dto.uuid,
    name: dto.name,
    barangay: dto.barangay,
    maskedEmail: dto.masked_email ?? null,
    method: dto.method,
    linkedAt: dto.linked_at,
  };
}

export function mapFarmerCandidate(dto: FarmerCandidateDto): FarmerCandidate {
  return {
    uuid: dto.uuid,
    name: dto.name,
    barangay: dto.barangay,
    maskedEmail: dto.masked_email ?? null,
    barangayMatch: dto.barangay_match,
    ...(dto.linked === undefined ? {} : { linked: dto.linked }),
  };
}

type ValidationRoundDto = NonNullable<ReportDetailDto["field_validation_assignment"]>;

export function mapValidationRound(dto: ValidationRoundDto, apiBaseUrl: string): FieldValidationAssignment {
  const completion = dto.completion;
  return {
    uuid: dto.uuid,
    assignee: dto.assignee,
    assignedBy: dto.assigned_by,
    targetVisitDate: dto.target_visit_date ?? undefined,
    activatedAt: dto.activated_at,
    updatedAt: dto.updated_at,
    roundNumber: dto.round_number,
    purpose: dto.purpose,
    status: dto.status,
    closedAt: dto.closed_at,
    closedReason: dto.closed_reason,
    advisory: dto.advisory
      ? {
          actionTaken: dto.advisory.action_taken,
          title: dto.advisory.title,
          content: dto.advisory.content,
          reviewerNotes: dto.advisory.reviewer_notes,
          sentAt: dto.advisory.sent_at,
        }
      : dto.advisory,
    completion: completion
      ? {
          fieldObservation: completion.field_observation,
          fieldFinding: completion.field_finding,
          actionTaken: completion.action_taken,
          followUpOutcome: completion.follow_up_outcome,
          visitedAt: completion.visited_at,
          freshPhoto: {
            available: completion.fresh_photo.available,
            url: resolveApiUrl(completion.fresh_photo.url, apiBaseUrl) ?? completion.fresh_photo.url,
            roundUrl: resolveApiUrl(completion.fresh_photo.round_url, apiBaseUrl) ?? completion.fresh_photo.round_url,
          },
        }
      : undefined,
  };
}

function mapCaseHistory(dto: ReportDetailDto["case_history"]): ReportCaseHistory | undefined {
  if (!dto) return undefined;

  return {
    entries: dto.entries.map((entry) => ({
      id: entry.id,
      type: entry.type,
      typeLabel: entry.type_label,
      timestamp: entry.timestamp,
      actor: entry.actor,
      fields: entry.fields,
      notes: entry.notes ?? null,
    })),
    available: dto.available,
    sources: {
      reviewEvents: dto.sources.review_events,
      corrections: dto.sources.corrections,
      assignments: dto.sources.assignments,
      consults: dto.sources.consults,
    },
  };
}

function mapIdentificationGap(dto: {
  state: "identified" | "provisional" | "unidentified";
  reasons: string[];
} | undefined): IdentificationGap {
  return dto ?? { state: "identified", reasons: [] };
}

function mapMachineFacts(dto: {
  confidence?: number | null;
  checklist_consistency?: string | null;
  quality_warnings: string[];
  gps_accuracy?: number | null;
  location_source?: "gps" | "manual_map" | "unavailable" | null;
  reporter_concern?: string | null;
  reporter_mismatch?: boolean | null;
} | undefined) {
  if (!dto) return undefined;

  return {
    confidence: dto.confidence ?? null,
    checklistConsistency: dto.checklist_consistency ?? null,
    qualityWarnings: dto.quality_warnings,
    gpsAccuracy: dto.gps_accuracy ?? null,
    locationSource: dto.location_source ?? null,
    reporterConcern: dto.reporter_concern ?? null,
    reporterMismatch: dto.reporter_mismatch ?? null,
  };
}

/** A missing role keeps today's behaviour (field reporter); a role this client does not know is `unknown`. */
export function mapSubmitterRole(role: string | undefined): SubmitterRole {
  if (role === undefined) return "field_reporter";
  return Object.hasOwn(submitterRoleLabels, role) && role !== "unknown" ? (role as SubmitterRole) : "unknown";
}

export function mapReportListItem(dto: ReportListItemDto): DiseaseReport {
  return {
    uuid: dto.uuid,
    referenceCode: dto.reference_code,
    barangay: dto.barangay,
    farmerOrFarmOwnerName: dto.farmer_or_farm_owner_name ?? undefined,
    farmReference: dto.farm_reference ?? undefined,
    province: dto.province ?? undefined,
    municipality: dto.municipality ?? undefined,
    observedAt: dto.observed_at ?? undefined,
    submittedByName: dto.reporter.name,
    submitterUuid: dto.reporter.uuid,
    submitterRole: mapSubmitterRole(dto.reporter.role),
    detailRequestFlag: dto.detail_request?.flag,
    capturedAt: dto.captured_at,
    submittedAt: dto.submitted_at,
    firstReviewedAt: dto.first_reviewed_at ?? undefined,
    scheduledRevisit: dto.scheduled_revisit ?? false,
    predictedDisease: dto.predicted_label,
    mismatchReported: dto.mismatch_reported,
    imageUrl: resolveReportImageUrl(dto.image_url, env.apiBaseUrl),
    imageStatus: dto.image_url ? "available" : "unavailable",
    symptoms: [],
    reviewStatus: dto.review_status,
    lifecycle: mapReportLifecycle(dto.lifecycle, dto.review_status),
    fieldValidationCompleted: Boolean(dto.latest_validation),
    authorityClassifiedCondition: dto.authority_classified_condition ?? null,
    reporterSuspectedCondition: dto.reporter_suspected_condition ?? null,
    reporterObservationText: dto.reporter_observation_text ?? null,
    actionTaken: dto.action_taken ?? null,
    machineFacts: mapMachineFacts(dto.machine_facts),
    attentionBand: dto.attention_band ?? null,
    attentionBandReasons: dto.attention_band_reasons ?? [],
    identificationGap: mapIdentificationGap(dto.identification_gap),
    reviewVersion: dto.version ?? 0,
    priority: dto.priority,
    priorityReason: dto.priority_reason ?? undefined,
    fieldValidationAssignment: dto.field_validation?.assignee && dto.field_validation.assignment_uuid
      ? {
          uuid: dto.field_validation.assignment_uuid,
          assignee: dto.field_validation.assignee,
          assignedBy: dto.field_validation.assigned_by ?? dto.field_validation.assignee,
          targetVisitDate: dto.field_validation.target_visit_date ?? undefined,
          activatedAt: dto.field_validation.activated_at ?? dto.submitted_at,
          updatedAt: dto.field_validation.updated_at ?? dto.submitted_at,
        }
      : null,
    latestValidation: dto.latest_validation
      ? {
          visitedAt: dto.latest_validation.visited_at,
          fieldObservation: dto.latest_validation.field_observation,
          finding: dto.latest_validation.finding,
          actionTaken: dto.latest_validation.action_taken,
          followUpOutcome: dto.latest_validation.follow_up_outcome,
          assignee: dto.latest_validation.assignee,
          freshPhoto: {
            ...dto.latest_validation.fresh_photo,
            url:
              resolveApiUrl(dto.latest_validation.fresh_photo.url, env.apiBaseUrl) ??
              dto.latest_validation.fresh_photo.url,
          },
        }
      : null,
    locationUnavailable: dto.location_unavailable ?? false,
    locationUnavailableReason: dto.location_unavailable_reason ?? null,
    plotAreaHectares: dto.plot_area_hectares ?? undefined,
    plotAreaMeasurement: dto.plot_area_measurement ?? undefined,
    affectedAreaHectares: dto.affected_area_hectares ?? undefined,
    affectedAreaMeasurement: dto.affected_area_measurement ?? undefined,
    affectedPortionMeasurement: dto.affected_portion_measurement ?? undefined,
    followUp: dto.follow_up
      ? {
          dueOn: dto.follow_up.due_on,
          overdue: dto.follow_up.overdue,
          roundNumber: dto.follow_up.round_number ?? null,
          purpose: dto.follow_up.purpose ?? null,
          received: dto.follow_up.received ?? false,
          outcome: dto.follow_up.outcome ?? null,
          receivedAt: dto.follow_up.received_at ?? null,
        }
      : undefined,
  };
}

export function mapAdvisory(dto: AdvisoryDto): Advisory {
  return {
    uuid: dto.uuid,
    code: dto.code,
    title: dto.title,
    content: dto.content,
    status: dto.status,
    category: dto.category,
    validationProvenance: dto.validation_provenance,
    validatedAt: dto.validated_at,
  };
}

export function mapReportAffectedField(
  dto: NonNullable<ReportDetailDto["affected_fields"]>[number],
): ReportAffectedField {
  return {
    fieldSurveyId: dto.field_survey_id,
    label: dto.label ?? null,
    outlineFromSurveyId: dto.outline_from_survey_id ?? null,
    geometry: dto.geometry,
    capturedAt: dto.captured_at,
    areaSqm: dto.area_sqm,
    areaSource: dto.area_source,
    inspector: dto.inspector,
    affectedAreaSqm: dto.affected_area_sqm,
    ...(dto.affected_area_measurement !== undefined
      ? { affectedAreaMeasurement: dto.affected_area_measurement }
      : {}),
    affectedPercent: dto.affected_percent,
    lossRatePercent: dto.loss_rate_percent,
  };
}

export function mapAerialAnalysis(
  dto: NonNullable<ReportDetailDto["aerial_analyses"]>[number],
): AerialAnalysis {
  return {
    uuid: dto.uuid,
    imageUrl: resolveApiUrl(dto.image_url, env.apiBaseUrl) ?? dto.image_url,
    maskUrl: resolveApiUrl(dto.mask_url, env.apiBaseUrl) ?? dto.mask_url,
    imageWidth: dto.image_width,
    imageHeight: dto.image_height,
    enoughCanopy: dto.enough_canopy,
    normalCanopyPercent: dto.normal_canopy_percent,
    abnormalCanopyPercent: dto.abnormal_canopy_percent,
    canopyCoveragePercent: dto.canopy_coverage_percent,
    modelVersion: dto.model_version,
    uploadedBy: dto.uploaded_by,
    createdAt: dto.created_at,
  };
}

function mapInspectorAttachment(
  dto: NonNullable<ReportDetailDto["inspector_attachment"]>,
): InspectorBoundaryAttachment {
  return {
    clientUuid: dto.client_uuid,
    arrived: dto.arrived,
    confirmed: dto.confirmed,
    boundary: dto.field_survey
      ? {
          fieldSurveyId: dto.field_survey.field_survey_id,
          label: dto.field_survey.label ?? null,
          outlineFromSurveyId: dto.field_survey.outline_from_survey_id ?? null,
          geometry: dto.field_survey.geometry,
          capturedAt: dto.field_survey.captured_at,
          areaSqm: dto.field_survey.area_sqm,
          areaSource: dto.field_survey.area_source,
          inspector: dto.field_survey.inspector,
          affectedAreaSqm: dto.field_survey.affected_area_sqm,
          ...(dto.field_survey.affected_area_measurement !== undefined
            ? { affectedAreaMeasurement: dto.field_survey.affected_area_measurement }
            : {}),
          affectedPercent: dto.field_survey.affected_percent,
        }
      : null,
  };
}

export function mapReportDetail(
  dto: ReportDetailDto,
  apiBaseUrl = env.apiBaseUrl,
): DiseaseReport {
  return {
    uuid: dto.identity.uuid,
    referenceCode: dto.identity.reference_code,
    barangay: dto.barangay,
    farmerOrFarmOwnerName: dto.observations.farmer_or_farm_owner_name ?? undefined,
    province: dto.observations.province ?? undefined,
    municipality: dto.observations.municipality ?? undefined,
    submittedByName: dto.reporter.name,
    submitterUuid: dto.reporter.uuid,
    submitterRole: mapSubmitterRole(dto.reporter.role),
    capturedAt: dto.timestamps.captured_at,
    observedAt: dto.timestamps.observed_at ?? undefined,
    submittedAt: dto.timestamps.submitted_at,
    firstReviewedAt: dto.first_reviewed_at ?? undefined,
    scheduledRevisit: dto.scheduled_revisit ?? false,
    finalLatitude: dto.observations.final_latitude ?? undefined,
    finalLongitude: dto.observations.final_longitude ?? undefined,
    locationSource: dto.observations.location_source ?? undefined,
    locationUnavailable: dto.observations.location_source === "unavailable",
    locationUnavailableReason: dto.observations.location_unavailable_reason ?? null,
    gpsAccuracy: dto.observations.gps_accuracy ?? undefined,
    scanRecordClientUuid: dto.identity.scan_record_client_uuid ?? undefined,
    predictedDisease: dto.model.predicted_label,
    confidence: dto.model.confidence,
    imageUrl: resolveReportImageUrl(dto.image.url, apiBaseUrl),
    imageStatus: dto.image.url ? "available" : "unavailable",
    imageMimeType: dto.image.mime_type,
    imageSizeBytes: dto.image.size_bytes,
    imageSourceType: dto.image.source_type,
    sourceWidth: dto.image.source_width ?? undefined,
    sourceHeight: dto.image.source_height ?? undefined,
    symptoms: dto.observations.symptom_keys.map((key) => ({
      id: key,
      label: symptomKeyLabel(key),
      answer: "yes",
    })),
    classScores: dto.model.class_scores,
    modelVersion: dto.model.model_version,
    modelVersionRecognised: dto.model.model_version_recognised,
    processingTimingsMs: dto.model.timings_ms,
    checklistConsistency: dto.observations.checklist_consistency,
    reportedSeverity: dto.observations.reported_severity ?? undefined,
    qualityWarnings: dto.observations.quality_warnings,
    sugarcaneVariety: dto.observations.sugarcane_variety ?? undefined,
    cropAge: dto.observations.crop_age ?? undefined,
    caneClass: dto.observations.cane_class ?? undefined,
    plotAreaHectares: dto.observations.plot_area_hectares ?? undefined,
    plotAreaMeasurement: dto.observations.plot_area_measurement ?? undefined,
    affectedAreaHectares: dto.observations.affected_area_hectares ?? undefined,
    affectedAreaMeasurement: dto.observations.affected_area_measurement ?? undefined,
    affectedPortionPercent: dto.observations.affected_portion_percent ?? undefined,
    affectedPortionMeasurement: dto.observations.affected_portion_measurement ?? undefined,
    fieldNotes: dto.observations.field_notes ?? undefined,
    mismatchReported: dto.reporter_observation.mismatch_reported,
    reporterSuspectedCondition:
      dto.reporter_observation.reporter_suspected_condition,
    reporterObservationText: dto.reporter_observation.reporter_observation_text,
    authorityClassifiedCondition: dto.review.authority_classified_condition,
    machineFacts: mapMachineFacts(dto.machine_facts),
    caseHistory: mapCaseHistory(dto.case_history),
    detailRequests: dto.detail_requests?.map(mapDetailRequest),
    farmers: dto.farmers?.map(mapLinkedFarmer),
    attentionBand: dto.attention_band ?? null,
    attentionBandReasons: dto.attention_band_reasons ?? [],
    identificationGap: mapIdentificationGap(dto.identification_gap),
    actionTaken: dto.review.action_taken ?? undefined,
    advisory: dto.advisory
      ? {
          ...mapAdvisory(dto.advisory),
          selectedAt: dto.advisory.selected_at,
          deliveryState: dto.advisory.delivery_state,
          deliveredAt: dto.advisory.delivered_at,
          acknowledgedAt: dto.advisory.acknowledged_at,
        }
      : dto.advisory,
    fieldValidationAssignment: dto.field_validation_assignment
      ? mapValidationRound(dto.field_validation_assignment, apiBaseUrl)
      : dto.field_validation_assignment,
    fieldValidationRounds: dto.field_validation_rounds?.map((round) => mapValidationRound(round, apiBaseUrl)),
    followUpCycle: dto.follow_up_cycle
      ? {
          currentRound: dto.follow_up_cycle.current_round,
          activeRoundUuid: dto.follow_up_cycle.active_round_uuid,
          canScheduleFollowUp: dto.follow_up_cycle.can_schedule_follow_up,
          followUpReceived: dto.follow_up_cycle.follow_up_received,
          followUpOutcome: dto.follow_up_cycle.follow_up_outcome,
          followUpReceivedAt: dto.follow_up_cycle.follow_up_received_at,
          reminderLeadHours: dto.follow_up_cycle.reminder_lead_hours,
        }
      : undefined,
    referral: dto.referral
      ? {
          id: dto.referral.id,
          status: dto.referral.status,
          destination: dto.referral.destination,
          reference: dto.referral.reference,
          trackingCode: dto.referral.tracking_code ?? null,
          referralDate: dto.referral.referral_date,
          dueDate: dto.referral.due_date,
          expertName: dto.referral.expert_name,
          expertContact: dto.referral.expert_contact,
          shareFullContext: dto.referral.share_full_context ?? false,
          inviteIssuedAt: dto.referral.invite_issued_at ?? null,
          inviteExpiresAt: dto.referral.invite_expires_at ?? null,
          inviteRevokedAt: dto.referral.invite_revoked_at ?? null,
          inviteAccessCount: dto.referral.invite_access_count ?? 0,
          inviteFirstAccessedAt: dto.referral.invite_first_accessed_at ?? null,
          inviteLastAccessedAt: dto.referral.invite_last_accessed_at ?? null,
          note: dto.referral.note,
          responseDate: dto.referral.response_date,
          responseNote: dto.referral.response_note,
          responseFinding: dto.referral.response_finding,
          findingSummary: dto.referral.finding_summary ?? dto.referral.response_note,
          conditionOpinion: dto.referral.condition_opinion ?? null,
          symptomVerdicts: dto.referral.symptom_verdicts ?? null,
          findingDetails: dto.referral.finding_details ?? dto.referral.finding ?? dto.referral.response_finding,
          findingConfidence: dto.referral.finding_confidence ?? null,
          findingRecommendation: dto.referral.finding_recommendation ?? dto.referral.recommendation,
          findingSource: dto.referral.finding_source ?? dto.referral.source,
          findingRecordedBy: dto.referral.finding_recorded_by,
          findingRecordedAt: dto.referral.finding_recorded_at,
          referredBy: dto.referral.referred_by,
          responseRecordedBy: dto.referral.response_recorded_by,
          responseRecordedAt: dto.referral.response_recorded_at,
          consultReviewOutcome: dto.referral.consult_review_outcome ?? null,
          consultReviewNote: dto.referral.consult_review_note ?? null,
          consultReviewedBy: dto.referral.consult_reviewed_by ?? null,
          consultReviewedAt: dto.referral.consult_reviewed_at ?? null,
          officeContext: {
            caseState: dto.referral.office_context.case_state,
            verificationOutcome: dto.referral.office_context.verification_outcome,
            fieldValidationState: dto.referral.office_context.field_validation_state,
            actionTaken: dto.referral.office_context.action_taken,
            authorityClassifiedCondition:
              dto.referral.office_context.authority_classified_condition,
            notes: dto.referral.office_context.notes,
            reviewer: dto.referral.office_context.reviewer,
            reviewedAt: dto.referral.office_context.reviewed_at,
          },
        }
      : dto.referral,
    consults: dto.consults?.map((consult) => ({
      id: consult.id,
      status: consult.status,
      destination: consult.destination,
      reference: consult.reference,
      trackingCode: consult.tracking_code ?? null,
      referralDate: consult.referral_date,
      note: consult.note,
      dueDate: consult.due_date,
      expertName: consult.expert_name,
      expertContact: consult.expert_contact,
      shareFullContext: consult.share_full_context ?? false,
      inviteIssuedAt: consult.invite_issued_at ?? null,
      inviteExpiresAt: consult.invite_expires_at ?? null,
      inviteRevokedAt: consult.invite_revoked_at ?? null,
      inviteAccessCount: consult.invite_access_count ?? 0,
      inviteFirstAccessedAt: consult.invite_first_accessed_at ?? null,
      inviteLastAccessedAt: consult.invite_last_accessed_at ?? null,
      findingSummary: consult.finding_summary,
      conditionOpinion: consult.condition_opinion ?? null,
      symptomVerdicts: consult.symptom_verdicts ?? null,
      findingDetails: consult.finding_details ?? consult.finding,
      findingConfidence: consult.finding_confidence ?? null,
      findingRecommendation: consult.finding_recommendation ?? consult.recommendation,
      findingSource: consult.finding_source ?? consult.source,
      responseDate: consult.response_date,
      consultReviewOutcome: consult.consult_review_outcome ?? null,
      consultReviewNote: consult.consult_review_note ?? null,
      consultReviewedBy: consult.consult_reviewed_by ?? null,
      consultReviewedAt: consult.consult_reviewed_at ?? null,
    })),
    metadataCorrectionAudits: dto.audit?.metadata_corrections.map((audit) => ({
      id: audit.id,
      field: audit.field,
      originalValue: audit.original_value,
      correctedValue: audit.corrected_value,
      actorName: audit.actor.name,
      createdAt: audit.created_at,
      reason: audit.reason,
    })),
    affectedFields: dto.affected_fields?.map(mapReportAffectedField) ?? [],
    caneValue: dto.cane_value ? mapCaneValue(dto.cane_value) : undefined,
    aerialAnalyses: dto.aerial_analyses?.map(mapAerialAnalysis),
    inspectorAttachment: dto.inspector_attachment ? mapInspectorAttachment(dto.inspector_attachment) : null,
    canonicalLinkage: dto.duplicate_linkage
      ? {
          isDuplicate: dto.duplicate_linkage.is_duplicate,
          linkedDuplicates: dto.duplicate_linkage.linked_duplicates?.map((item) => ({
            uuid: item.uuid, referenceCode: item.reference_code, submittedAt: item.submitted_at,
            submittedByName: item.submitted_by_name, caseState: item.case_state, version: item.version,
            linkBlockedReason: item.link_blocked_reason, lockedByAnother: item.locked_by_another,
            linkedBy: item.linked_by, linkedAt: item.linked_at, reason: item.reason,
          })),
          canonicalCase: dto.duplicate_linkage.canonical_case
            ? {
                uuid: dto.duplicate_linkage.canonical_case.uuid,
                referenceCode: dto.duplicate_linkage.canonical_case.reference_code,
                submittedAt: dto.duplicate_linkage.canonical_case.submitted_at,
              }
            : null,
          linkedBy: dto.duplicate_linkage.linked_by,
          linkedAt: dto.duplicate_linkage.linked_at ?? undefined,
          reason: dto.duplicate_linkage.reason ?? undefined,
          linkBlockedReason: dto.duplicate_linkage.link_blocked_reason,
        }
      : undefined,
    reviewStatus: dto.review.status,
    lifecycle: mapReportLifecycle(dto.lifecycle, dto.review.status),
    fieldValidationCompleted: Boolean(dto.field_validation_assignment?.completion),
    reviewNotes: dto.review.notes ?? undefined,
    reviewedBy: dto.review.reviewer?.name,
    reviewedAt: dto.review.reviewed_at ?? undefined,
    reviewEvents: dto.review_events?.map((event) => ({
      id: event.id,
      actor: event.actor ? { uuid: event.actor.uuid, name: event.actor.name } : null,
      actionTaken: event.action_taken ?? null,
      authorityClassifiedCondition: event.authority_classified_condition ?? null,
      verificationOutcome: event.verification_outcome ?? null,
      notes: event.notes ?? null,
      caseState: event.case_state ?? null,
      createdAt: event.created_at,
    })),
    reviewVersion: dto.version,
    priority: Boolean(dto.priority),
    priorityMark: dto.priority ? {
      actor: dto.priority.actor, markedAt: dto.priority.marked_at, reason: dto.priority.reason,
    } : undefined,
    reviewClaim: dto.review_claim
      ? {
          claimedBy: dto.review_claim.claimed_by,
          claimedAt: dto.review_claim.claimed_at,
          expiresAt: dto.review_claim.expires_at,
          heldByMe: dto.review_claim.held_by_me,
        }
      : null,
    reviewHandoff: dto.review_handoff ?? null,
    updatedAt: dto.updated_at,
  };
}

export function mapPaginationMeta(
  dto: ReportListResponseDto["meta"],
): PaginationMeta {
  return {
    currentPage: dto.current_page,
    from: dto.from,
    lastPage: dto.last_page,
    perPage: dto.per_page,
    to: dto.to,
    total: dto.total,
  };
}
