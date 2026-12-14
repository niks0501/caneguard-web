import type { CaneValue } from "./caneValue.types";
import type { InspectorBoundaryAttachment, ReportAffectedField } from "./fieldSurvey.types";
import type { OperationalQueue } from "./operationalQueue";
import type { WorkflowStatus } from "./workflowStatus";

export type DiseaseKey = "healthy" | "mosaic" | "rust" | "smut" | "rssi";
export type AttentionBand = "green" | "amber" | "red";

/** Stable reporter-observation value sent by Mobile for the RSSI quick choice. */
export const REPORTER_OBSERVED_CONCERN_RSSI = "RSSI" as const;

export type ActiveAuthorityClassifiedCondition =
  | "healthy"
  | "smut"
  | "mosaic"
  | "rust"
  | "rssi"
  | "mixed_or_multiple"
  | "unable_to_classify";

export type LegacyAuthorityClassifiedCondition = "downy_mildew";

/**
 * All values readable from the API. Legacy values remain in this type so
 * historical reports can be displayed without being offered for new review.
 */
export type AuthorityClassifiedCondition =
  | ActiveAuthorityClassifiedCondition
  | LegacyAuthorityClassifiedCondition;

export type LocationSource = "gps" | "manual_map" | "unavailable";

export type LocationUnavailableReason =
  | "permission_denied"
  | "services_unavailable"
  | "low_accuracy"
  | "offline_no_map"
  | "other";

/** D-01: whether a reported measurement was actually taken. */
export type MeasurementProvenance = "measured" | "not_measured";

export type ReviewStatus =
  | "submitted_unverified"
  | "for_field_validation"
  | "verified_by_staff"
  | "unable_to_verify"
  | "resolved";

export type CaseState = "open" | "closed";

export type VerificationOutcome =
  | "not_determined"
  | "verified"
  | "unable_to_verify";

export type FieldValidationState =
  | "unassigned"
  | "assigned"
  | "in_progress"
  | "completed";

export type FollowUpOutcome =
  | "improved"
  | "unchanged"
  | "worsened"
  | "unable_to_determine";

export type ReferralState =
  | "not_referred"
  | "referred"
  | "expert_response_received";

export type ConsultStatus =
  | "pending"
  | "in_progress"
  | "completed"
  | "cancelled";

export type FindingSource = "in_system" | "transcribed";
export type ConsultReviewOutcome = "accepted" | "overridden";
export type IdentificationGapState = "identified" | "provisional" | "unidentified";

export interface IdentificationGap {
  state: IdentificationGapState;
  reasons: string[];
}

export type ActionTaken =
  | "advisory_provided"
  | "technical_assistance_provided"
  | "referred_for_expert_validation"
  | "no_further_action_required";

export type AdvisoryStatus = "draft" | "validated" | "retired";
export type AdvisoryDeliveryState =
  | "not_selected"
  | "pending"
  | "delivered"
  | "acknowledged";

/** Topic of a shared office advisory: a disease, a pest, or general field operations. */
export type AdvisoryCategory = "rust" | "smut" | "mosaic" | "rssi" | "general";

export interface Advisory {
  uuid: string;
  code: string;
  title: string;
  content: string;
  status: AdvisoryStatus;
  category?: AdvisoryCategory | null;
  validationProvenance?: string | null;
  validatedAt?: string | null;
}

export interface AdvisoryInput {
  title: string;
  content: string;
  category?: AdvisoryCategory | null;
  /** Blank lets the server generate `ADV-<TOPIC>-NNN`. */
  code?: string;
}

export type AdvisoryUpdateInput = Partial<AdvisoryInput>;

/** `hard`: never used, removed for good. `archived`: used before, hidden but past cases keep their wording. */
export interface AdvisoryDeleteResult {
  uuid: string;
  deleted: "hard" | "archived";
}

export interface ReferralOfficeContext {
  caseState: CaseState;
  verificationOutcome: VerificationOutcome;
  fieldValidationState: FieldValidationState;
  actionTaken?: ActionTaken | null;
  authorityClassifiedCondition?: AuthorityClassifiedCondition | null;
  notes?: string | null;
  reviewer?: { uuid: string; name: string } | null;
  reviewedAt?: string | null;
}

export interface ReportReferral {
  id?: number;
  status?: ConsultStatus;
  destination: string;
  reference: string | null;
  trackingCode?: string | null;
  referralDate: string;
  dueDate?: string | null;
  expertName?: string | null;
  expertContact?: string | null;
  shareFullContext?: boolean;
  inviteIssuedAt?: string | null;
  inviteExpiresAt?: string | null;
  inviteRevokedAt?: string | null;
  inviteAccessCount?: number;
  inviteFirstAccessedAt?: string | null;
  inviteLastAccessedAt?: string | null;
  note?: string | null;
  responseDate?: string | null;
  responseNote?: string | null;
  responseFinding?: string | null;
  findingSummary?: string | null;
  conditionOpinion?: AuthorityClassifiedCondition | null;
  symptomVerdicts?: Record<string, { verdict: "present" | "absent" | "unsure"; note?: string | null }> | null;
  findingDetails?: string | null;
  findingConfidence?: "low" | "medium" | "high" | null;
  findingRecommendation?: string | null;
  findingSource?: FindingSource | null;
  findingRecordedBy?: { uuid: string; name: string } | null;
  findingRecordedAt?: string | null;
  referredBy?: { uuid: string; name: string } | null;
  responseRecordedBy?: { uuid: string; name: string } | null;
  responseRecordedAt?: string | null;
  consultReviewOutcome?: ConsultReviewOutcome | null;
  consultReviewNote?: string | null;
  consultReviewedBy?: { uuid: string; name: string } | null;
  consultReviewedAt?: string | null;
  officeContext: ReferralOfficeContext;
}

export interface ReportConsult {
  note?: string | null;
  id: number;
  status?: ConsultStatus;
  destination: string;
  reference: string | null;
  trackingCode?: string | null;
  referralDate: string;
  dueDate?: string | null;
  expertName?: string | null;
  expertContact?: string | null;
  shareFullContext?: boolean;
  inviteIssuedAt?: string | null;
  inviteExpiresAt?: string | null;
  inviteRevokedAt?: string | null;
  inviteAccessCount?: number;
  inviteFirstAccessedAt?: string | null;
  inviteLastAccessedAt?: string | null;
  findingSummary?: string | null;
  conditionOpinion?: AuthorityClassifiedCondition | null;
  symptomVerdicts?: Record<string, { verdict: "present" | "absent" | "unsure"; note?: string | null }> | null;
  findingDetails?: string | null;
  findingConfidence?: "low" | "medium" | "high" | null;
  findingRecommendation?: string | null;
  findingSource?: FindingSource | null;
  responseDate?: string | null;
  consultReviewOutcome?: ConsultReviewOutcome | null;
  consultReviewNote?: string | null;
  consultReviewedBy?: { uuid: string; name: string } | null;
  consultReviewedAt?: string | null;
}

export type PossibleMatchBasis =
  | "same_condition"
  | "nearby_location"
  | "recent_submission";

export type PossibleMatchAssessment =
  | "condition_and_location"
  | "location_unavailable";

/** Whether a candidate's stored photo can be shown; `none` means no photo was submitted. */
export type PossibleMatchImageStatus = "available" | "missing" | "none";

export interface PossibleRecentMatch {
  uuid: string;
  referenceCode: string;
  submittedAt: string;
  condition: DiseaseKey;
  distanceMeters: number;
  basis: PossibleMatchBasis[];
  message: string;
  barangay: string;
  farmerOrFarmOwnerName: string | null;
  submittedByName: string | null;
  workflowStatus: WorkflowStatus;
  imageUrl: string | null;
  imageStatus: PossibleMatchImageStatus;
  version?: number;
  linkBlockedReason?: DuplicateLinkBlockedReason | null;
  lockedByAnother?: boolean;
  fieldNotes?: string | null;
}

export interface PossibleRecentMatches {
  matches: PossibleRecentMatch[];
  dismissed?: Array<{ uuid: string; referenceCode: string }>;
  message: string;
  possibleMatch: boolean;
  canSubmit: boolean;
  assessment: PossibleMatchAssessment;
  recentWindowHours: number;
  locationRadiusMeters: number;
}

/** Why a case's duplicate link cannot change right now (server guard). */
export type DuplicateLinkBlockedReason = "closed" | "visit_completed";

export interface CanonicalCaseLink {
  isDuplicate: boolean;
  linkedDuplicates?: Array<{
    uuid: string; referenceCode: string; submittedAt: string | null; submittedByName: string | null;
    caseState: string; version: number; linkBlockedReason: DuplicateLinkBlockedReason | null;
    lockedByAnother?: boolean;
    linkedBy: string | null; linkedAt: string | null; reason: string | null;
  }>;
  canonicalCase: {
    uuid: string;
    referenceCode: string;
    submittedAt: string;
  } | null;
  linkedBy: { uuid: string; name: string } | null;
  linkedAt?: string;
  reason?: string;
  /** Absent on older payloads and mock data; `null` means linking can change. */
  linkBlockedReason?: DuplicateLinkBlockedReason | null;
}

export interface FieldValidationCompletion {
  fieldObservation: string;
  fieldFinding: string;
  actionTaken: string;
  followUpOutcome?: FollowUpOutcome | null;
  visitedAt?: string;
  freshPhoto?: {
    available: boolean;
    url?: string | null;
    /** This round's own photo; `url` always serves the latest completed visit. */
    roundUrl?: string | null;
  };
}

export interface LatestValidationSummary {
  visitedAt: string;
  fieldObservation: string;
  finding: string;
  actionTaken: string;
  followUpOutcome?: FollowUpOutcome | null;
  assignee?: { uuid: string; name: string } | null;
  freshPhoto?: {
    available: boolean;
    url?: string | null;
  };
}

export type ValidationRoundPurpose = "initial_validation" | "advisory_follow_up" | "field_check";
export type ValidationRoundStatus = "active" | "completed" | "withdrawn" | "closed_with_case";

/** The advisory or assistance a round was sent to check, frozen when it was sent. */
export interface ValidationRoundAdvisory {
  actionTaken: string | null;
  title: string | null;
  content: string | null;
  reviewerNotes: string | null;
  sentAt: string | null;
}

export interface FieldValidationAssignment {
  uuid: string;
  assignee: { uuid: string; name: string };
  assignedBy: { uuid: string; name: string };
  targetVisitDate?: string;
  activatedAt: string;
  updatedAt: string;
  completion?: FieldValidationCompletion;
  roundNumber?: number;
  purpose?: ValidationRoundPurpose;
  status?: ValidationRoundStatus;
  closedAt?: string | null;
  closedReason?: string | null;
  advisory?: ValidationRoundAdvisory | null;
}

/** Where the case stands in the advisory and follow-up loop. */
export interface FollowUpCycle {
  currentRound: number | null;
  activeRoundUuid: string | null;
  canScheduleFollowUp: boolean;
  followUpReceived: boolean;
  followUpOutcome: FollowUpOutcome | null;
  followUpReceivedAt: string | null;
  reminderLeadHours: number;
}

/** Queue-row view of the round a case is on. */
export interface FollowUpRowSummary {
  roundNumber: number | null;
  purpose: ValidationRoundPurpose | null;
  received: boolean;
  outcome: FollowUpOutcome | null;
  receivedAt: string | null;
}

export interface ReportLifecycle {
  caseState: CaseState;
  verificationOutcome: VerificationOutcome;
  fieldValidationState: FieldValidationState;
  referralState: ReferralState;
}

/** `unknown` is any role string this client does not recognise; it can never be asked for details. */
export type SubmitterRole = "farmer" | "field_reporter" | "reviewer" | "admin" | "unknown";

export type DetailRequestFlag = "requested" | "received";

export type ImageStatus = "available" | "pending_sync" | "unavailable";

export interface SymptomResponse {
  id: string;
  label: string;
  answer: "yes" | "no" | "not_sure";
}

export interface ReportMachineFacts {
  confidence?: number | null;
  checklistConsistency?: string | null;
  qualityWarnings: string[];
  gpsAccuracy?: number | null;
  locationSource?: LocationSource | null;
  reporterConcern?: string | null;
  reporterMismatch?: boolean | null;
}

export type CaseHistoryEntryType =
  | "review"
  | "field_validation"
  | "referral"
  | "correction"
  | "aerial"
  | "detail_request"
  | "farmer_link"
  | "duplicate_link"
  | "priority";

export const DETAIL_REQUEST_FIELDS = ["sugarcane_variety", "crop_age", "cane_class"] as const;
export type DetailRequestField = (typeof DETAIL_REQUEST_FIELDS)[number];
export type DetailRequestStatus = "open" | "answered" | "withdrawn" | "closed_with_case";
export type DetailRequestAnswer = { value: string } | { unknown: true };

export interface ReportDetailRequest {
  uuid: string;
  fields: DetailRequestField[];
  message: string | null;
  status: DetailRequestStatus;
  answers: Partial<Record<DetailRequestField, DetailRequestAnswer>>;
  ignoredFields: DetailRequestField[];
  requestedBy: { uuid: string; name: string } | null;
  answeredBy: { uuid: string; name: string } | null;
  requestedAt: string;
  answeredAt: string | null;
  closedAt: string | null;
}

export interface DetailRequestInput {
  fields: DetailRequestField[];
  message?: string;
  expectedVersion: number;
}

export interface ReportCaseHistoryEntry {
  id: string;
  type: CaseHistoryEntryType;
  typeLabel: string;
  timestamp: string;
  actor: string;
  fields: Array<{ label: string; value: string | null }>;
  notes?: string | null;
}

export interface ReportCaseHistory {
  entries: ReportCaseHistoryEntry[];
  available: boolean;
  sources: {
    reviewEvents: boolean;
    corrections: boolean;
    assignments: boolean;
    consults: boolean;
  };
}

export interface DiseaseReport {
  uuid: string;
  referenceCode: string;
  barangay: string;
  farmerOrFarmOwnerName?: string;
  province?: string;
  municipality?: string;
  farmReference?: string;
  submittedByName: string;
  submitterUuid?: string;
  submitterRole: SubmitterRole;
  /** Queue chip: a detail request is waiting on the reporter, or its answer has not been reviewed yet. */
  detailRequestFlag?: DetailRequestFlag;
  capturedAt: string;
  observedAt?: string;
  submittedAt: string;
  firstReviewedAt?: string;
  priority?: boolean;
  priorityHistory?: ReportCaseHistoryEntry[];
  priorityReason?: PriorityReason;
  priorityMark?: { actor: string; markedAt: string; reason: string };
  /** Ratified explicit scheduled-revisit flag driving the Follow-Up state. */
  scheduledRevisit?: boolean;
  finalLatitude?: number;
  finalLongitude?: number;
  locationSource?: LocationSource;
  gpsAccuracy?: number;
  scanRecordClientUuid?: string;
  /** Null on an office-born case saved without an AI scan. */
  predictedDisease: DiseaseKey | null;
  /** Present in Case Review detail; intentionally absent from queue/list DTOs. */
  confidence?: number | null;
  imageUrl?: string;
  imageStatus: ImageStatus;
  imageMimeType?: string | null;
  imageSizeBytes?: number | null;
  imageSourceType?: string | null;
  sourceWidth?: number;
  sourceHeight?: number;
  symptoms: SymptomResponse[];
  fieldNotes?: string;
  classScores?: Array<{ label: string; score: number }>;
  modelVersion?: string | null;
  modelVersionRecognised?: boolean | null;
  processingTimingsMs?: {
    preprocess: number | null;
    inference: number | null;
    total: number | null;
  };
  checklistConsistency?: string | null;
  reportedSeverity?: string;
  qualityWarnings?: string[];
  sugarcaneVariety?: string;
  cropAge?: string;
  caneClass?: string;
  plotAreaHectares?: number;
  plotAreaMeasurement?: MeasurementProvenance;
  affectedAreaHectares?: number;
  affectedAreaMeasurement?: MeasurementProvenance;
  affectedPortionPercent?: number;
  affectedPortionMeasurement?: MeasurementProvenance;
  locationUnavailable?: boolean;
  locationUnavailableReason?: string | null;
  followUp?: { dueOn: string | null; overdue: boolean } & Partial<FollowUpRowSummary>;
  reviewStatus: ReviewStatus;
  mismatchReported?: boolean | null;
  reporterSuspectedCondition?: string | null;
  reporterObservationText?: string | null;
  authorityClassifiedCondition?: AuthorityClassifiedCondition | null;
  actionTaken?: ActionTaken | null;
  fieldValidationAssignment?: FieldValidationAssignment | null;
  /** Every visit round, oldest first. */
  fieldValidationRounds?: FieldValidationAssignment[];
  followUpCycle?: FollowUpCycle;
  latestValidation?: LatestValidationSummary | null;
  fieldValidationCompleted?: boolean;
  referral?: ReportReferral | null;
  consults?: ReportConsult[];
  lifecycle?: ReportLifecycle;
  reviewNotes?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewVersion?: number;
  /** Active review lease; absent or null when nobody is reviewing the case. */
  reviewClaim?: ReviewClaim | null;
  /** Note left by a reviewer who stepped away, until the next review is saved. */
  reviewHandoff?: ReviewHandoff | null;
  updatedAt?: string;
  metadataCorrectionAudits?: ReportAudit[];
  canonicalLinkage?: CanonicalCaseLink;
  affectedFields?: ReportAffectedField[];
  /** Office-only estimate of cane on the confirmed field; absent for non-office roles. */
  caneValue?: CaneValue;
  /** Experimental aerial checks. `undefined` means the server feature is off. */
  aerialAnalyses?: AerialAnalysis[];
  inspectorAttachment?: InspectorBoundaryAttachment | null;
  advisory?: (Advisory & {
    selectedAt?: string | null;
    deliveryState?: AdvisoryDeliveryState;
    deliveredAt?: string | null;
    acknowledgedAt?: string | null;
  }) | null;
  reviewEvents?: ReportReviewEvent[];
  machineFacts?: ReportMachineFacts;
  attentionBand?: AttentionBand | null;
  attentionBandReasons?: string[];
  caseHistory?: ReportCaseHistory;
  /** Latest first. Absent on mock and older payloads. */
  detailRequests?: ReportDetailRequest[];
  identificationGap?: IdentificationGap;
  /** Registered farmer accounts an office reviewer connected to this case. Absent on older payloads. */
  farmers?: LinkedFarmer[];
}

/** A farmer connected to a case. Only name, barangay and a masked email are ever shown. */
export interface LinkedFarmer {
  uuid: string;
  name: string;
  barangay: string | null;
  maskedEmail: string | null;
  method: string;
  linkedAt: string;
}

/** A farmer the office may connect to a case. */
export interface FarmerCandidate {
  uuid: string;
  name: string;
  barangay: string | null;
  maskedEmail: string | null;
  /** The farmer's home barangay equals the case barangay. */
  barangayMatch: boolean;
  /** Search results only: already connected to this case. */
  linked?: boolean;
}

export interface FarmerLinkWarning {
  code: string;
  message: string;
}

export interface FarmerLinkResult {
  farmer: LinkedFarmer;
  warnings: FarmerLinkWarning[];
  /** False when the farmer was already connected. */
  changed: boolean;
}

export interface FarmerSearchInput {
  query?: string;
  barangay?: string;
}

export interface ReportReviewEvent {
  id: number;
  actor?: { uuid: string; name: string } | null;
  actionTaken?: ActionTaken | "farmer_linked" | "farmer_unlinked" | null;
  authorityClassifiedCondition?: AuthorityClassifiedCondition | null;
  verificationOutcome?: VerificationOutcome | null;
  notes?: string | null;
  caseState?: CaseState | null;
  createdAt: string;
}

export interface ReportAudit {
  id: number;
  field: string;
  originalValue: unknown;
  correctedValue: unknown;
  actorName: string;
  createdAt: string;
  reason: string;
}

export type ReportSort = "newest" | "oldest" | "due_soonest" | "priority";
export type PriorityReason = "overdue" | "today" | "submitted" | "returned" | "upcoming" | "undated";
export interface PriorityInput {
  priority: boolean;
  reason: string;
  expectedVersion: number;
}

export interface ReportFilters {
  queue?: OperationalQueue;
  search?: string;
  /** The one reviewer-facing workflow filter (six workflow states). */
  workflowStatus?: WorkflowStatus | "all";
  /** Field-validation assignee uuid (A3). */
  reviewer?: string;
  /** Derived compatibility projection; the actual lifecycle axes sit below. */
  status?: ReviewStatus | "all";
  caseState?: CaseState | "all";
  verificationOutcome?: VerificationOutcome | "all";
  fieldValidationState?: FieldValidationState | "all";
  staffClassifiedCondition?: AuthorityClassifiedCondition | "all";
  reportedConcern?: "rssi" | "all";
  followUpOutcome?: FollowUpOutcome | "all";
  disease?: DiseaseKey | "all";
  /** Map handoff: matching reports split by usable coordinate availability. */
  location?: "located" | "unlocated" | "all";
  barangay?: string | "all";
  /** Backfill queue: cases that name a farmer but have no linked farmer account. */
  farmerLink?: "none";
  dateFrom?: string;
  dateTo?: string;
  sort?: ReportSort;
  page?: number;
  perPage?: number;
}

export interface PaginationMeta {
  currentPage: number;
  from: number | null;
  lastPage: number;
  perPage: number;
  to: number | null;
  total: number;
}

export interface PaginatedReports {
  reports: DiseaseReport[];
  meta: PaginationMeta;
}

/**
 * Supporting aerial evidence. Shares are percent of visible canopy in the photo,
 * never ground area, and are never combined with GPS or polygon measurements.
 */
export interface AerialAnalysis {
  uuid: string;
  imageUrl: string;
  maskUrl: string;
  imageWidth: number;
  imageHeight: number;
  /** False when too little canopy is visible; the shares are then null. */
  enoughCanopy: boolean;
  normalCanopyPercent: number | null;
  abnormalCanopyPercent: number | null;
  canopyCoveragePercent: number;
  modelVersion: string;
  uploadedBy: { uuid: string; name: string };
  createdAt: string;
}

/** A short review lease that tells other reviewers who is working on a case. */
export interface ReviewClaim {
  claimedBy: { uuid: string; name: string } | null;
  claimedAt: string | null;
  expiresAt: string;
  heldByMe: boolean;
}

export interface ReviewHandoff {
  note: string | null;
  by: { uuid: string; name: string } | null;
  at: string;
}
