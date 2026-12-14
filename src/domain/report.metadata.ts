import type {
  ActionTaken,
  AdvisoryCategory,
  ActiveAuthorityClassifiedCondition,
  AuthorityClassifiedCondition,
  CaseState,
  DiseaseKey,
  FieldValidationState,
  FollowUpOutcome,
  ImageStatus,
  LegacyAuthorityClassifiedCondition,
  MeasurementProvenance,
  ReviewStatus,
  SubmitterRole,
  VerificationOutcome,
} from "./report.types";

export const diseaseLabels: Record<DiseaseKey, string> = {
  healthy: "Possible Condition: No supported disease detected",
  mosaic: "Possible Condition: Mosaic",
  rust: "Possible Condition: Rust",
  smut: "Possible Condition: Smut",
  rssi: "Possible Condition: RSSI",
};

/** Shown for an office-born case saved without an AI scan. */
export const noAiScanLabel = "No AI scan";

export function predictedDiseaseLabel(disease: DiseaseKey | null): string {
  return disease ? diseaseLabels[disease] : noAiScanLabel;
}

/** Values offered when recording a new staff classification. */
export const activeAuthorityClassifiedConditions = [
  "healthy",
  "smut",
  "mosaic",
  "rust",
  "rssi",
  "mixed_or_multiple",
  "unable_to_classify",
] as const satisfies readonly ActiveAuthorityClassifiedCondition[];

/** Historical values that remain readable but are not new-review options. */
export const legacyAuthorityClassifiedConditions = [
  "downy_mildew",
] as const satisfies readonly LegacyAuthorityClassifiedCondition[];

export const activeAuthorityClassifiedConditionLabels: Record<
  ActiveAuthorityClassifiedCondition,
  string
> = {
  healthy: "Healthy / No Selected Concern",
  smut: "Sugarcane Smut",
  mosaic: "Sugarcane Mosaic Disease",
  rust: "Sugarcane Rust",
  rssi: "RSSI",
  mixed_or_multiple: "Mixed or Multiple Visible Concerns",
  unable_to_classify: "Unable to Classify",
};

export const legacyAuthorityClassifiedConditionLabels: Record<
  LegacyAuthorityClassifiedCondition,
  string
> = {
  downy_mildew: "Outside current scope",
};

export const authorityClassifiedConditionLabels: Record<
  AuthorityClassifiedCondition,
  string
> = {
  ...activeAuthorityClassifiedConditionLabels,
  ...legacyAuthorityClassifiedConditionLabels,
};

export function isLegacyAuthorityClassifiedCondition(
  value: AuthorityClassifiedCondition | null | undefined,
): value is LegacyAuthorityClassifiedCondition {
  return value !== null
    && value !== undefined
    && legacyAuthorityClassifiedConditions.includes(
      value as LegacyAuthorityClassifiedCondition,
    );
}

export const reviewStatusLabels: Record<ReviewStatus, string> = {
  submitted_unverified: "Needs review",
  for_field_validation: "Needs field validation",
  verified_by_staff: "Verified by staff",
  unable_to_verify: "Unable to verify",
  resolved: "Resolved",
};

export const caseStateLabels: Record<CaseState, string> = {
  open: "Open",
  closed: "Closed",
};

export const verificationOutcomeLabels: Record<VerificationOutcome, string> = {
  not_determined: "Not determined",
  verified: "Verified",
  unable_to_verify: "Unable to verify",
};

export const fieldValidationStateLabels: Record<FieldValidationState, string> = {
  unassigned: "Unassigned",
  assigned: "Assigned",
  in_progress: "Assigned",
  completed: "Completed",
};

/** Filter choices: `in_progress` is phone-local and never set on the web, so it is not offered. */
export const fieldValidationFilterOptions = (
  Object.keys(fieldValidationStateLabels) as FieldValidationState[]
).filter((state) => state !== "in_progress");

export const followUpOutcomeLabels: Record<FollowUpOutcome, string> = {
  improved: "Improved",
  unchanged: "Unchanged",
  worsened: "Worsened",
  unable_to_determine: "Unable to determine",
};

export const measurementProvenanceLabels: Record<
  MeasurementProvenance,
  string
> = {
  measured: "Measured",
  not_measured: "Not measured",
};

export const actionTakenLabels: Record<ActionTaken, string> = {
  advisory_provided: "Advisory provided",
  technical_assistance_provided: "Technical assistance provided",
  referred_for_expert_validation: "Expert referral (historical)",
  no_further_action_required: "No further action required",
};

/** Library order: diseases, then the pest, then general field operations. */
export const advisoryCategories: AdvisoryCategory[] = ["rust", "smut", "mosaic", "rssi", "general"];

export const advisoryCategoryLabels: Record<AdvisoryCategory, string> = {
  rust: "Rust",
  smut: "Smut",
  mosaic: "Mosaic",
  rssi: "RSSI (pest)",
  general: "General field ops",
};

/** One-word topic names for tight rows; the full labels stay on the chips and the topic field. */
export const advisoryCategoryShortLabels: Record<AdvisoryCategory, string> = {
  rust: "Rust",
  smut: "Smut",
  mosaic: "Mosaic",
  rssi: "RSSI",
  general: "General",
};

export const submitterRoleLabels: Record<SubmitterRole, string> = {
  farmer: "Farmer",
  field_reporter: "Field Inspector",
  reviewer: "Reviewer",
  admin: "Administrator",
  unknown: "Unknown",
};

export const imageStatusLabels: Record<ImageStatus, string> = {
  available: "Image available",
  pending_sync: "Image pending sync",
  unavailable: "Image unavailable",
};

/** How a case's map position was set, in office wording; never the stored value. */
export const locationSourceLabels: Record<string, string> = {
  gps: "Phone GPS",
  manual_map: "Pinned on the map by hand",
  unavailable: "Not available",
};

/** The case details an office correction can change, as the office names them. */
export const correctionFieldLabels: Record<string, string> = {
  barangay: "Barangay",
  farmer_or_farm_owner_name: "Planter or farm reference",
  province: "Province",
  municipality: "Municipality",
  plot_area_hectares: "Plot area (ha)",
  affected_area_hectares: "Affected area (ha)",
  affected_portion_percent: "Affected portion (%)",
  final_latitude: "Latitude",
  final_longitude: "Longitude",
  location_source: "How the location was set",
  gps_accuracy: "GPS accuracy",
};

/** A stored column name as plain words: a known label, else the words with the underscores removed and a capital. */
export function correctionFieldLabel(field: string): string {
  const known = correctionFieldLabels[field];
  if (known) return known;
  const words = field.replaceAll("_", " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Case detail";
}

/** A stored location source as plain words; unknown values are shown without underscores. */
export function locationSourceLabel(source: string | null | undefined): string | null {
  if (!source) return null;
  return locationSourceLabels[source] ?? source.replaceAll("_", " ");
}
