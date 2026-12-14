import { z } from "zod";
import {
  measurementProvenanceSchema,
  paginationLinksSchema,
  paginationMetaSchema,
  userSchema,
} from "./common.schema";
export { measurementProvenanceSchema };
import { fieldSurveyPolygonSchema } from "./fieldSurvey.schema";
import { workflowStatusValues } from "../../../domain/workflowStatus";

export const diseaseKeySchema = z.enum(["healthy", "mosaic", "rust", "smut", "rssi"]);
export const authorityClassifiedConditionSchema = z.enum([
  "healthy",
  "smut",
  "mosaic",
  "rust",
  "rssi",
  "mixed_or_multiple",
  "unable_to_classify",
  "downy_mildew",
]);
export const reviewStatusSchema = z.enum([
  "submitted_unverified",
  "for_field_validation",
  "verified_by_staff",
  "unable_to_verify",
  "resolved",
]);
export const locationUnavailableReasonSchema = z.enum([
  "permission_denied",
  "services_unavailable",
  "low_accuracy",
  "offline_no_map",
  "other",
]);
export const caseStateSchema = z.enum(["open", "closed"]);
export const verificationOutcomeSchema = z.enum([
  "not_determined",
  "verified",
  "unable_to_verify",
]);
export const fieldValidationStateSchema = z.enum([
  "unassigned",
  "assigned",
  "in_progress",
  "completed",
]);
export const referralStateSchema = z.enum([
  "not_referred",
  "referred",
  "expert_response_received",
]);
export const consultStatusSchema = z.enum([
  "pending",
  "in_progress",
  "completed",
  "cancelled",
]);
export const findingSourceSchema = z.enum(["in_system", "transcribed"]);
export const consultReviewOutcomeSchema = z.enum(["accepted", "overridden"]);
export const symptomVerdictsSchema = z.record(
  z.string(),
  z.object({
    verdict: z.enum(["present", "absent", "unsure"]),
    note: z.string().nullable().optional(),
  }),
);
export const canonicalCaseSchema = z.object({
  uuid: z.string(),
  reference_code: z.string(),
  submitted_at: z.iso.datetime({ offset: true }),
});
export const duplicateLinkageSchema = z.object({
  is_duplicate: z.boolean(),
  linked_duplicates: z.array(z.object({
    uuid: z.string(), reference_code: z.string(), submitted_at: z.string().nullable(),
    submitted_by_name: z.string().nullable(), case_state: z.string(), version: z.number(),
    link_blocked_reason: z.enum(["closed", "visit_completed"]).nullable(),
    locked_by_another: z.boolean().optional(),
    linked_by: z.string().nullable(), linked_at: z.string().nullable(), reason: z.string().nullable(),
  })).optional(),
  canonical_case: canonicalCaseSchema.nullable(),
  linked_by: userSchema.pick({ uuid: true, name: true }).nullable(),
  linked_at: z.iso.datetime({ offset: true }).nullable(),
  reason: z.string().nullable(),
  link_blocked_reason: z.enum(["closed", "visit_completed"]).nullable().optional(),
});
const caneReasonSchema = z.enum([
  "field_not_confirmed",
  "no_field_map",
  "plot_not_measured",
  "affected_not_measured",
  "reference_incomplete",
]);
export const harvestOutcomeSchema = z.object({
  id: z.number().int().positive(),
  field_survey_id: z.number().int().positive(),
  lineage_root_id: z.number().int().positive(),
  version: z.number().int().positive(),
  crop_year: z.number().int(),
  crop_year_label: z.string(),
  tonnes: z.number().nonnegative(),
  tonnes_per_hectare: z.number().nonnegative().nullable(),
  entered_unit: z.enum(["tonnes", "truckloads"]),
  entered_amount: z.number().nonnegative(),
  truckload_t: z.number().positive().nullable(),
  harvest_date: z.string(),
  source: z.enum(["weight_ticket", "mill_record", "farmer_reported"]),
  note: z.string().nullable(),
  plot_hectares: z.number().nonnegative().nullable(),
  estimated_tonnes: z.number().nonnegative().nullable(),
  shortfall_tonnes: z.number().nullable(),
  recorded_by: z.object({ name: z.string() }).nullable(),
  recorded_at: z.string(),
});
export type HarvestOutcomeDto = z.infer<typeof harvestOutcomeSchema>;
export const harvestOutcomeResponseSchema = z.object({
  data: z.object({ harvest_outcome: harvestOutcomeSchema, created: z.boolean() }),
});
export const harvestConflictSchema = z.object({
  message: z.string(),
  code: z.enum(["HARVEST_EXISTS", "HARVEST_VERSION_MISMATCH"]),
  data: z.object({ harvest_outcome: harvestOutcomeSchema }),
});
export const caneValueSchema = z.object({
  area_source: z.literal("confirmed_field_maps"),
  field_survey_ids: z.array(z.number().int().positive()),
  estimated_yield: z.discriminatedUnion("status", [
    z.object({
      status: z.literal("estimated"),
      reason: z.null().optional(),
      plot_hectares: z.number().nonnegative(),
      tonnes: z.number().nonnegative(),
      truckloads: z.number().nonnegative(),
    }),
    z.object({ status: z.literal("not_estimated"), reason: caneReasonSchema }),
  ]),
  exposure: z.discriminatedUnion("status", [
    z.object({
      status: z.literal("estimated"),
      reason: z.null().optional(),
      affected_hectares: z.number().nonnegative(),
      tonnes: z.number().nonnegative(),
      php_low: z.number().nonnegative(),
      php_high: z.number().nonnegative(),
    }),
    z.object({ status: z.literal("not_estimated"), reason: caneReasonSchema }),
  ]),
  fields: z.array(z.object({
    lineage_root_id: z.number().int().positive(),
    field_survey_id: z.number().int().positive(),
    plot_hectares: z.number().nonnegative().nullable(),
    farmer_reported: z.object({
      truckloads: z.number().int().nonnegative(),
      tonnes: z.number().nonnegative().nullable(),
      conversion: z.enum(["captured", "approximate", "unavailable"]).optional().default("captured"),
    }).nullable().optional().default(null),
  })).optional().default([]),
  actual_loss: z.discriminatedUnion("status", [
    z.object({ status: z.literal("not_recorded") }),
    z.object({
      status: z.literal("recorded"),
      measure: z.literal("shortfall_against_estimate"),
      caption: z.string(),
      harvests: z.array(harvestOutcomeSchema),
    }),
  ]),
  reference_set: z.object({ version: z.number().int().nonnegative(), recorded_at: z.string().nullable() }),
  missing_keys: z.array(z.string()).optional().default([]),
});
export const reportAffectedFieldSchema = z.object({
  field_survey_id: z.number().int().positive(),
  label: z.string().nullish(),
  outline_from_survey_id: z.number().int().positive().nullish(),
  geometry: fieldSurveyPolygonSchema,
  captured_at: z.iso.datetime({ offset: true }),
  area_sqm: z.number().nonnegative(),
  area_source: z.literal("device_reported"),
  inspector: userSchema.pick({ uuid: true, name: true }),
  affected_area_sqm: z.number().nonnegative().nullable(),
  affected_area_measurement: measurementProvenanceSchema.nullable().optional(),
  affected_percent: z.number().min(0).max(100).nullable(),
  loss_rate_percent: z.number().min(0).max(100).nullable(),
});
export const aerialAnalysisSchema = z.object({
  uuid: z.string().min(1),
  image_url: z.string().min(1),
  mask_url: z.string().min(1),
  image_width: z.number().int().positive(),
  image_height: z.number().int().positive(),
  mask_width: z.number().int().positive(),
  mask_height: z.number().int().positive(),
  enough_canopy: z.boolean(),
  normal_canopy_percent: z.number().min(0).max(100).nullable(),
  abnormal_canopy_percent: z.number().min(0).max(100).nullable(),
  canopy_coverage_percent: z.number().min(0).max(100),
  model_version: z.string().min(1),
  uploaded_by: userSchema.pick({ uuid: true, name: true }),
  created_at: z.iso.datetime({ offset: true }),
});
export const aerialAnalysisResponseSchema = z.object({ data: aerialAnalysisSchema });
export const aerialRemovalResponseSchema = z.object({ data: z.object({ removal_id: z.string().min(1) }) });
export const inspectorAttachmentSchema = z.object({
  client_uuid: z.string().min(1),
  arrived: z.boolean(),
  confirmed: z.boolean(),
  field_survey: reportAffectedFieldSchema.omit({ loss_rate_percent: true }).nullable(),
});
export const possibleMatchBasisSchema = z.enum([
  "same_condition",
  "nearby_location",
  "recent_submission",
]);
export const possibleRecentMatchSchema = z.object({
  case: z.object({
    uuid: z.string(),
    reference_code: z.string(),
    submitted_at: z.iso.datetime({ offset: true }),
    barangay: z.string(),
    farmer_or_farm_owner_name: z.string().nullable(),
    submitted_by_name: z.string().nullable(),
    workflow_status: z.enum(workflowStatusValues),
    version: z.number().int().optional(),
    link_blocked_reason: z.enum(["closed", "visit_completed"]).nullable().optional(),
    locked_by_another: z.boolean().optional(),
    field_notes: z.string().nullable().optional(),
    image_url: z.string().nullable(),
    image_status: z.enum(["available", "missing", "none"]),
  }),
  match: z.object({
    condition: diseaseKeySchema,
    distance_meters: z.number().nonnegative(),
    basis: z.array(possibleMatchBasisSchema),
  }),
  message: z.string(),
});
export const possibleRecentMatchesResponseSchema = z.object({
  data: z.array(possibleRecentMatchSchema),
  dismissed: z.array(z.object({ case: z.object({ uuid: z.string(), reference_code: z.string() }), dismissed_at: z.string(), dismissed_by: z.string().nullable() })).optional(),
  message: z.string(),
  meta: z.object({
    possible_match: z.boolean(),
    can_submit: z.boolean(),
    assessment: z.enum(["condition_and_location", "location_unavailable"]),
    recent_window_hours: z.number().int().positive(),
    location_radius_meters: z.number().positive(),
  }),
});
export const actionTakenSchema = z.enum([
  "advisory_provided",
  "technical_assistance_provided",
  "referred_for_expert_validation",
  "no_further_action_required",
]);
export const reportLifecycleSchema = z.object({
  case_state: caseStateSchema,
  verification_outcome: verificationOutcomeSchema,
  field_validation_state: fieldValidationStateSchema,
  referral_state: referralStateSchema,
});
export const advisoryStatusSchema = z.enum(["draft", "validated", "retired"]);
export const advisoryDeliveryStateSchema = z.enum([
  "not_selected",
  "pending",
  "delivered",
  "acknowledged",
]);
export const advisoryCategorySchema = z.enum(["rust", "smut", "mosaic", "rssi", "general"]);
export const advisorySchema = z.object({
  uuid: z.string(),
  code: z.string(),
  title: z.string(),
  content: z.string(),
  status: advisoryStatusSchema,
  category: advisoryCategorySchema.nullable().optional(),
  validation_provenance: z.string().nullable().optional(),
  validated_at: z.iso.datetime({ offset: true }).nullable().optional(),
  selected_at: z.iso.datetime({ offset: true }).nullable().optional(),
  delivery_state: advisoryDeliveryStateSchema.optional(),
  delivered_at: z.iso.datetime({ offset: true }).nullable().optional(),
  acknowledged_at: z.iso.datetime({ offset: true }).nullable().optional(),
});
export const followUpOutcomeSchema = z.enum([
  "improved",
  "unchanged",
  "worsened",
  "unable_to_determine",
]);

export const fieldValidationCompletionSchema = z.object({
  uuid: z.string(),
  client_uuid: z.string(),
  assignment_uuid: z.string(),
  field_observation: z.string(),
  field_finding: z.string(),
  action_taken: z.string(),
  follow_up_outcome: followUpOutcomeSchema.nullable().optional(),
  visited_at: z.iso.datetime({ offset: true }),
  gps: z.object({
    outcome: z.enum([
      "resolved",
      "low_accuracy",
      "permission_denied",
      "unavailable",
      "error",
    ]),
    attempted_at: z.iso.datetime({ offset: true }),
    latitude: z.number().min(-90).max(90).nullable(),
    longitude: z.number().min(-180).max(180).nullable(),
    accuracy: z.number().nonnegative().nullable(),
  }),
  fresh_photo: z.object({
    available: z.boolean(),
    url: z.string().nullable().optional(),
    round_url: z.string().nullable().optional(),
    mime_type: z.string().nullable(),
    size_bytes: z.number().int().nonnegative().nullable(),
  }),
  created_at: z.iso.datetime({ offset: true }),
  updated_at: z.iso.datetime({ offset: true }),
});
export const fieldValidationAssignmentSchema = z.object({
  uuid: z.string(),
  assignee: userSchema.pick({ uuid: true, name: true }),
  assigned_by: userSchema.pick({ uuid: true, name: true }),
  target_visit_date: z.string().nullable(),
  activated_at: z.iso.datetime({ offset: true }),
  updated_at: z.iso.datetime({ offset: true }),
  completion: fieldValidationCompletionSchema.optional(),
  round_number: z.number().int().positive().optional(),
  purpose: z.enum(["initial_validation", "advisory_follow_up", "field_check"]).optional(),
  status: z.enum(["active", "completed", "withdrawn", "closed_with_case"]).optional(),
  closed_at: z.iso.datetime({ offset: true }).nullable().optional(),
  closed_reason: z.string().nullable().optional(),
  advisory: z.object({
    action_taken: z.string().nullable(),
    title: z.string().nullable(),
    content: z.string().nullable(),
    reviewer_notes: z.string().nullable(),
    sent_at: z.iso.datetime({ offset: true }).nullable(),
  }).nullable().optional(),
});

export const followUpCycleSchema = z.object({
  current_round: z.number().int().nullable(),
  active_round_uuid: z.string().nullable(),
  can_schedule_follow_up: z.boolean(),
  follow_up_received: z.boolean(),
  follow_up_outcome: followUpOutcomeSchema.nullable(),
  follow_up_received_at: z.iso.datetime({ offset: true }).nullable(),
  reminder_lead_hours: z.number().int().positive(),
});

const referralPersonSchema = userSchema.pick({ uuid: true, name: true });
export const referralOfficeContextSchema = z.object({
  case_state: caseStateSchema,
  verification_outcome: verificationOutcomeSchema,
  field_validation_state: fieldValidationStateSchema,
  action_taken: actionTakenSchema.nullable(),
  authority_classified_condition: authorityClassifiedConditionSchema.nullable(),
  notes: z.string().nullable(),
  reviewer: referralPersonSchema.nullable(),
  reviewed_at: z.iso.datetime({ offset: true }).nullable(),
});
export const reportReferralSchema = z.object({
  id: z.number().int().positive().optional(),
  status: consultStatusSchema.optional(),
  destination: z.string(),
  reference: z.string().nullable(),
  tracking_code: z.string().nullable().optional(),
  referral_date: z.string(),
  due_date: z.string().nullable().optional(),
  expert: referralPersonSchema.nullable().optional(),
  expert_name: z.string().nullable().optional(),
  expert_contact: z.string().nullable().optional(),
  share_full_context: z.boolean().optional(),
  invite_issued_at: z.iso.datetime({ offset: true }).nullable().optional(),
  invite_expires_at: z.iso.datetime({ offset: true }).nullable().optional(),
  invite_revoked_at: z.iso.datetime({ offset: true }).nullable().optional(),
  invite_access_count: z.number().int().nonnegative().optional(),
  invite_first_accessed_at: z.iso.datetime({ offset: true }).nullable().optional(),
  invite_last_accessed_at: z.iso.datetime({ offset: true }).nullable().optional(),
  note: z.string().nullable(),
  response_date: z.string().nullable(),
  response_note: z.string().nullable(),
  response_finding: z.string().nullable(),
  finding_summary: z.string().nullable().optional(),
  condition_opinion: authorityClassifiedConditionSchema.nullable().optional(),
  symptom_verdicts: symptomVerdictsSchema.nullable().optional(),
  finding_details: z.string().nullable().optional(),
  finding_confidence: z.enum(["low", "medium", "high"]).nullable().optional(),
  finding_recommendation: z.string().nullable().optional(),
  finding: z.string().nullable().optional(),
  recommendation: z.string().nullable().optional(),
  finding_source: findingSourceSchema.nullable().optional(),
  source: findingSourceSchema.nullable().optional(),
  finding_recorded_by: referralPersonSchema.nullable().optional(),
  finding_recorded_at: z.iso.datetime({ offset: true }).nullable().optional(),
  referred_by: referralPersonSchema.nullable(),
  response_recorded_by: referralPersonSchema.nullable(),
  response_recorded_at: z.iso.datetime({ offset: true }).nullable(),
  consult_review_outcome: consultReviewOutcomeSchema.nullable().optional(),
  consult_review_note: z.string().nullable().optional(),
  consult_reviewed_by: referralPersonSchema.nullable().optional(),
  consult_reviewed_at: z.iso.datetime({ offset: true }).nullable().optional(),
  office_context: referralOfficeContextSchema,
});
export const reportConsultSchema = z.object({
  note: z.string().nullable().optional(),
  id: z.number().int().positive(),
  status: consultStatusSchema.optional(),
  destination: z.string(),
  reference: z.string().nullable(),
  tracking_code: z.string().nullable().optional(),
  referral_date: z.string(),
  due_date: z.string().nullable().optional(),
  expert: referralPersonSchema.nullable().optional(),
  expert_name: z.string().nullable().optional(),
  expert_contact: z.string().nullable().optional(),
  share_full_context: z.boolean().optional(),
  invite_issued_at: z.iso.datetime({ offset: true }).nullable().optional(),
  invite_expires_at: z.iso.datetime({ offset: true }).nullable().optional(),
  invite_revoked_at: z.iso.datetime({ offset: true }).nullable().optional(),
  invite_access_count: z.number().int().nonnegative().optional(),
  invite_first_accessed_at: z.iso.datetime({ offset: true }).nullable().optional(),
  invite_last_accessed_at: z.iso.datetime({ offset: true }).nullable().optional(),
  finding_summary: z.string().nullable().optional(),
  condition_opinion: authorityClassifiedConditionSchema.nullable().optional(),
  symptom_verdicts: symptomVerdictsSchema.nullable().optional(),
  finding_details: z.string().nullable().optional(),
  finding_confidence: z.enum(["low", "medium", "high"]).nullable().optional(),
  finding_recommendation: z.string().nullable().optional(),
  finding: z.string().nullable().optional(),
  recommendation: z.string().nullable().optional(),
  finding_source: findingSourceSchema.nullable().optional(),
  source: findingSourceSchema.nullable().optional(),
  finding_recorded_at: z.iso.datetime({ offset: true }).nullable().optional(),
  response_date: z.string().nullable(),
  consult_review_outcome: consultReviewOutcomeSchema.nullable().optional(),
  consult_review_note: z.string().nullable().optional(),
  consult_reviewed_by: referralPersonSchema.nullable().optional(),
  consult_reviewed_at: z.iso.datetime({ offset: true }).nullable().optional(),
});

export const attentionBandSchema = z.enum(["green", "amber", "red"]);
export const identificationGapSchema = z.object({
  state: z.enum(["identified", "provisional", "unidentified"]),
  reasons: z.array(z.string()),
});
export const reportMachineFactsSchema = z.object({
  confidence: z.number().min(0).max(1).nullable().optional(),
  checklist_consistency: z.string().nullable().optional(),
  quality_warnings: z.array(z.string()),
  gps_accuracy: z.number().nonnegative().nullable().optional(),
  location_source: z.enum(["gps", "manual_map", "unavailable"]).nullable().optional(),
  reporter_concern: z.string().nullable().optional(),
  reporter_mismatch: z.boolean().nullable().optional(),
});

const detailRequestFieldSchema = z.enum(["sugarcane_variety", "crop_age", "cane_class"]);
const detailRequestAnswerSchema = z.union([
  z.object({ value: z.string() }),
  z.object({ unknown: z.literal(true) }),
]);
const detailRequestPersonSchema = z.object({ uuid: z.string(), name: z.string() });

export const reportDetailRequestSchema = z.object({
  uuid: z.string(),
  fields: z.array(detailRequestFieldSchema),
  message: z.string().nullable(),
  status: z.enum(["open", "answered", "withdrawn", "closed_with_case"]),
  // PHP encodes an empty map as [] rather than {}.
  answers: z.union([z.record(z.string(), detailRequestAnswerSchema), z.array(z.never()).length(0)]).nullable(),
  ignored_fields: z.array(detailRequestFieldSchema),
  requested_by: detailRequestPersonSchema.nullable(),
  answered_by: detailRequestPersonSchema.nullable(),
  requested_at: z.iso.datetime({ offset: true }),
  answered_at: z.iso.datetime({ offset: true }).nullable(),
  closed_at: z.iso.datetime({ offset: true }).nullable(),
});

export const detailRequestResponseSchema = z.object({
  data: reportDetailRequestSchema,
  meta: z.object({
    report_version: z.number().int().nonnegative(),
    report_updated_at: z.iso.datetime({ offset: true }),
  }).optional(),
});

export const linkedFarmerSchema = z.object({
  uuid: z.string(),
  name: z.string(),
  barangay: z.string().nullable(),
  masked_email: z.string().nullable().optional(),
  method: z.string(),
  linked_at: z.iso.datetime({ offset: true }),
});

export const farmerCandidateSchema = z.object({
  uuid: z.string(),
  name: z.string(),
  barangay: z.string().nullable(),
  masked_email: z.string().nullable().optional(),
  barangay_match: z.boolean(),
  linked: z.boolean().optional(),
});

export type LinkedFarmerDto = z.infer<typeof linkedFarmerSchema>;
export type FarmerCandidateDto = z.infer<typeof farmerCandidateSchema>;

export const farmerCandidatesResponseSchema = z.object({ data: z.array(farmerCandidateSchema) });

export const farmerLinkResponseSchema = z.object({
  data: linkedFarmerSchema,
  warnings: z.array(z.object({ code: z.string(), message: z.string() })).default([]),
});

export const farmerUnlinkResponseSchema = z.object({
  meta: z.object({ changed: z.boolean() }),
});

export const reportCaseHistoryEntrySchema = z.object({
  id: z.string(),
  type: z.enum(["review", "field_validation", "referral", "correction", "aerial", "detail_request", "farmer_link", "duplicate_link", "priority"]),
  type_label: z.string(),
  timestamp: z.iso.datetime({ offset: true }),
  actor: z.string(),
  fields: z.array(z.object({
    label: z.string(),
    value: z.string().nullable(),
  })),
  notes: z.string().nullable().optional(),
});

export const reportCaseHistorySchema = z.object({
  entries: z.array(reportCaseHistoryEntrySchema),
  available: z.boolean(),
  sources: z.object({
    review_events: z.boolean(),
    corrections: z.boolean(),
    assignments: z.boolean(),
    consults: z.boolean(),
  }),
});

export const reportReviewEventSchema = z.object({
  id: z.number().int().positive(),
  actor: userSchema.pick({ uuid: true, name: true }).nullable().optional(),
  action_taken: z.enum([...actionTakenSchema.options, "farmer_linked", "farmer_unlinked"]).nullish(),
  authority_classified_condition: authorityClassifiedConditionSchema.nullable().optional(),
  verification_outcome: verificationOutcomeSchema.nullable().optional(),
  notes: z.string().nullable().optional(),
  case_state: caseStateSchema.nullable().optional(),
  created_at: z.iso.datetime({ offset: true }),
});

/** `role` is optional so a web build ahead of the API still validates; any string is accepted and mapped safely. */
const reporterSchema = userSchema.extend({ role: z.string().optional() });

const listDetailRequestSchema = z.object({
  flag: z.enum(["requested", "received"]),
  fields: z.array(z.string()),
  requested_at: z.iso.datetime({ offset: true }),
  answered_at: z.iso.datetime({ offset: true }).nullable(),
});

export const priorityReasonSchema = z.enum(["overdue", "today", "submitted", "returned", "upcoming", "undated"]);

export const reportListItemSchema = z.object({
  priority: z.boolean().optional(),
  priority_reason: priorityReasonSchema.nullish(),
  uuid: z.string(),
  reference_code: z.string(),
  reporter: reporterSchema.pick({ uuid: true, name: true, role: true }),
  detail_request: listDetailRequestSchema.nullable().optional(),
  barangay: z.string(),
  province: z.string().nullable().optional(),
  municipality: z.string().nullable().optional(),
  observed_at: z.iso.datetime({ offset: true }).nullable().optional(),
  captured_at: z.iso.datetime({ offset: true }),
  submitted_at: z.iso.datetime({ offset: true }),
  first_reviewed_at: z.iso.datetime({ offset: true }).nullable().optional(),
  predicted_label: diseaseKeySchema.nullable(),
  review_status: reviewStatusSchema,
  lifecycle: reportLifecycleSchema.optional(),
  authority_classified_condition: authorityClassifiedConditionSchema.nullable().optional(),
  reporter_suspected_condition: z.string().nullable().optional(),
  reporter_observation_text: z.string().nullable().optional(),
  action_taken: actionTakenSchema.nullable().optional(),
  farmer_or_farm_owner_name: z.string().nullable().optional(),
  farm_reference: z.string().nullable().optional(),
  field_validation: z.object({
    state: fieldValidationStateSchema,
    assignment_uuid: z.string().nullable().optional(),
    target_visit_date: z.string().nullable(),
    assignee: userSchema.pick({ uuid: true, name: true }).nullable(),
    assigned_by: userSchema.pick({ uuid: true, name: true }).nullable().optional(),
    activated_at: z.iso.datetime({ offset: true }).nullable().optional(),
    updated_at: z.iso.datetime({ offset: true }).nullable().optional(),
  }).optional(),
  latest_validation: z.object({
    visited_at: z.iso.datetime({ offset: true }),
    field_observation: z.string(),
    finding: z.string(),
    action_taken: z.string(),
    follow_up_outcome: followUpOutcomeSchema.nullable().optional(),
    assignee: userSchema.pick({ uuid: true, name: true }).nullable(),
    fresh_photo: z.object({
      available: z.boolean(),
      url: z.string().nullable().optional(),
    }),
  }).nullable().optional(),
  location_unavailable: z.boolean().optional(),
  location_unavailable_reason: locationUnavailableReasonSchema.nullable().optional(),
  plot_area_hectares: z.number().nonnegative().nullable().optional(),
  plot_area_measurement: measurementProvenanceSchema.nullable().optional(),
  affected_area_hectares: z.number().nonnegative().nullable().optional(),
  affected_area_measurement: measurementProvenanceSchema.nullable().optional(),
  affected_portion_measurement: measurementProvenanceSchema.nullable().optional(),
  follow_up: z.object({
    due_on: z.string().nullable(),
    overdue: z.boolean(),
    round_number: z.number().int().nullable().optional(),
    purpose: z.enum(["initial_validation", "advisory_follow_up", "field_check"]).nullable().optional(),
    received: z.boolean().optional(),
    outcome: followUpOutcomeSchema.nullable().optional(),
    received_at: z.iso.datetime({ offset: true }).nullable().optional(),
  }).optional(),
  mismatch_reported: z.boolean().nullable(),
  scheduled_revisit: z.boolean().optional(),
  machine_facts: reportMachineFactsSchema.optional(),
  attention_band: attentionBandSchema.nullable().optional(),
  attention_band_reasons: z.array(z.string()).optional(),
  identification_gap: identificationGapSchema.optional(),
  version: z.number().int().nonnegative().optional(),
  image_url: z.string().nullable(),
});

export const reportListResponseSchema = z.object({
  data: z.array(reportListItemSchema),
  links: paginationLinksSchema,
  meta: paginationMetaSchema,
});

export const reportDetailSchema = z.object({
  priority: z.object({ actor: z.string(), marked_at: z.string(), reason: z.string() }).nullish(),
  identity: z.object({
    uuid: z.string(),
    reference_code: z.string(),
    client_uuid: z.string(),
    scan_record_client_uuid: z.string().nullable().optional(),
  }),
  reporter: reporterSchema,
  barangay: z.string(),
  timestamps: z.object({
    captured_at: z.iso.datetime({ offset: true }),
    observed_at: z.iso.datetime({ offset: true }).nullable().optional(),
    submitted_at: z.iso.datetime({ offset: true }),
  }),
  image: z.object({
    url: z.string().nullable(),
    mime_type: z.string().nullable(),
    size_bytes: z.number().int().nonnegative().nullable(),
    source_type: z.string().nullable(),
    source_width: z.number().int().positive().nullable(),
    source_height: z.number().int().positive().nullable(),
  }),
  model: z.object({
    predicted_label: diseaseKeySchema.nullable(),
    confidence: z.number().min(0).max(1).nullable(),
    class_scores: z.array(
      z.object({
        label: z.string().min(1).max(32),
        score: z.number().min(0).max(1),
      }),
    ),
    model_version: z.string().nullable(),
    model_version_recognised: z.boolean().nullable().optional(),
    timings_ms: z.object({
      preprocess: z.number().nonnegative().nullable(),
      inference: z.number().nonnegative().nullable(),
      total: z.number().nonnegative().nullable(),
    }),
  }),
  observations: z.object({
    symptom_keys: z.array(z.string()),
    checklist_consistency: z.string().nullable(),
    reported_severity: z.string().nullable(),
    quality_warnings: z.array(z.string()),
    sugarcane_variety: z.string().nullable(),
    crop_age: z.string().nullable(),
    cane_class: z.string().nullable(),
    plot_area_hectares: z.number().nonnegative().nullable().optional(),
    plot_area_measurement: measurementProvenanceSchema.nullable().optional(),
    affected_area_hectares: z.number().nonnegative().nullable(),
    affected_area_measurement: measurementProvenanceSchema.nullable().optional(),
    affected_portion_percent: z.number().min(0).max(100).nullable(),
    affected_portion_measurement: measurementProvenanceSchema.nullable().optional(),
    field_notes: z.string().nullable(),
    farmer_or_farm_owner_name: z.string().nullable().optional(),
    province: z.string().nullable().optional(),
    municipality: z.string().nullable().optional(),
    final_latitude: z.number().min(-90).max(90).nullable().optional(),
    final_longitude: z.number().min(-180).max(180).nullable().optional(),
    location_source: z.enum(["gps", "manual_map", "unavailable"]).nullable().optional(),
    location_unavailable_reason: locationUnavailableReasonSchema.nullable().optional(),
    gps_accuracy: z.number().nonnegative().nullable().optional(),
  }),
  reporter_observation: z.object({
    mismatch_reported: z.boolean().nullable(),
    reporter_suspected_condition: z.string().max(120).nullable(),
    reporter_observation_text: z.string().max(1000).nullable(),
  }),
  review: z.object({
    status: reviewStatusSchema,
    notes: z.string().nullable(),
    authority_classified_condition: authorityClassifiedConditionSchema.nullable(),
    action_taken: actionTakenSchema.nullable().optional(),
    reviewer: userSchema.pick({ uuid: true, name: true }).nullable().optional(),
    reviewed_at: z.iso.datetime({ offset: true }).nullable(),
  }),
  duplicate_linkage: duplicateLinkageSchema.optional(),
  affected_fields: z.array(reportAffectedFieldSchema).optional(),
  cane_value: caneValueSchema.optional(),
  aerial_analyses: z.array(aerialAnalysisSchema).optional(),
  inspector_attachment: inspectorAttachmentSchema.nullable(),
  audit: z.object({
    metadata_corrections: z.array(
      z.object({
        id: z.number().int().positive(),
        field: z.string(),
        original_value: z.unknown().nullable(),
        corrected_value: z.unknown().nullable(),
        actor: userSchema.pick({ uuid: true, name: true }),
        created_at: z.iso.datetime({ offset: true }),
        reason: z.string(),
      }),
    ),
    duplicate_linkages: z.array(
      z.object({
        id: z.number().int().positive(),
        canonical_case_uuid: z.string(),
        actor: userSchema.pick({ uuid: true, name: true }),
        created_at: z.iso.datetime({ offset: true }),
        reason: z.string(),
      }),
    ).optional(),
  }).optional(),
  lifecycle: reportLifecycleSchema.optional(),
  machine_facts: reportMachineFactsSchema.optional(),
  first_reviewed_at: z.iso.datetime({ offset: true }).nullable().optional(),
  scheduled_revisit: z.boolean().optional(),
  case_history: reportCaseHistorySchema.optional(),
  detail_requests: z.array(reportDetailRequestSchema).optional(),
  attention_band: attentionBandSchema.nullable().optional(),
  attention_band_reasons: z.array(z.string()).optional(),
  identification_gap: identificationGapSchema.optional(),
  advisory: advisorySchema.nullable().optional(),
  field_validation_assignment: fieldValidationAssignmentSchema.nullable().optional(),
  field_validation_rounds: z.array(fieldValidationAssignmentSchema).optional(),
  follow_up_cycle: followUpCycleSchema.optional(),
  referral: reportReferralSchema.nullable().optional(),
  consults: z.array(reportConsultSchema).optional(),
  review_events: z.array(reportReviewEventSchema).optional(),
  farmers: z.array(linkedFarmerSchema).optional(),
  version: z.number().int().nonnegative(),
  review_claim: z.object({
    claimed_by: z.object({ uuid: z.string(), name: z.string() }).nullable(),
    claimed_at: z.iso.datetime({ offset: true }).nullable(),
    expires_at: z.iso.datetime({ offset: true }),
    held_by_me: z.boolean(),
  }).nullable().optional(),
  review_handoff: z.object({
    note: z.string().nullable(),
    by: z.object({ uuid: z.string(), name: z.string() }).nullable(),
    at: z.iso.datetime({ offset: true }),
  }).nullable().optional(),
  updated_at: z.iso.datetime({ offset: true }),
});

export const advisoriesResponseSchema = z.object({
  data: z.array(advisorySchema),
});
export const advisoryResponseSchema = z.object({
  data: advisorySchema,
});
export const advisoryDeleteResponseSchema = z.object({
  data: z.object({
    uuid: z.string(),
    deleted: z.enum(["hard", "archived"]),
  }),
});

export const reportDetailResponseSchema = z.object({
  data: reportDetailSchema,
});

export const reviewResponseSchema = reportDetailResponseSchema;
export const updateAffectedFieldsResponseSchema = z.object({
  data: z.object({
    affected_fields: z.array(reportAffectedFieldSchema),
    version: z.number().int().nonnegative(),
    updated_at: z.iso.datetime({ offset: true }),
  }),
});

export type AdvisoryDto = z.infer<typeof advisorySchema>;
export type ReportLifecycleDto = z.infer<typeof reportLifecycleSchema>;
export type ReportListItemDto = z.infer<typeof reportListItemSchema>;
export type ReportListResponseDto = z.infer<typeof reportListResponseSchema>;
export type ReportDetailRequestDto = z.infer<typeof reportDetailRequestSchema>;
export type ReportDetailDto = z.infer<typeof reportDetailSchema>;
export type PossibleRecentMatchDto = z.infer<typeof possibleRecentMatchSchema>;
export type PossibleRecentMatchesResponseDto = z.infer<
  typeof possibleRecentMatchesResponseSchema
>;

/** Success body of the round sub-resource writes. */
export const validationRoundResponseSchema = z.object({
  data: fieldValidationAssignmentSchema,
  meta: z.object({
    report_version: z.number().int().nonnegative(),
    report_updated_at: z.iso.datetime({ offset: true }),
  }),
});
