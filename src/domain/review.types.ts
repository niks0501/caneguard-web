import type {
  ActionTaken,
  AuthorityClassifiedCondition,
  CaseState,
  FieldValidationState,
  ReviewStatus,
  VerificationOutcome,
} from "./report.types";

export interface OperationalMetadataCorrections {
  barangay?: string;
  farmerOrFarmOwnerName?: string | null;
  province?: string | null;
  municipality?: string | null;
  plotAreaHectares?: number | null;
  affectedAreaHectares?: number | null;
  affectedPortionPercent?: number | null;
  finalLatitude?: number | null;
  finalLongitude?: number | null;
  locationSource?: "gps" | "manual_map" | null;
  gpsAccuracy?: number | null;
}

export interface DuplicateLinkInput {
  canonicalReportUuid: string;
  reason?: string;
  expectedVersion: number;
  /** Also close this duplicate case in the same save. Linking alone never closes it. */
  closeDuplicate?: boolean;
}

export interface DuplicateUnlinkInput {
  reopen?: boolean;
  reason?: string;
  expectedVersion: number;
}

export interface ReportReviewInput {
  // Kept for older Web clients while the independent lifecycle contract rolls
  // out. New callers should use the fields below.
  status?: Exclude<ReviewStatus, "submitted_unverified">;
  /** A blank or omitted note never clears the saved one; send `clearNotes` to remove it on purpose. */
  notes?: string | null;
  clearNotes?: boolean;
  authorityClassifiedCondition?: AuthorityClassifiedCondition | null;
  verificationOutcome?: VerificationOutcome;
  actionTaken?: ActionTaken | null;
  advisoryUuid?: string | null;
  fieldValidationState?: FieldValidationState;
  fieldValidationAssigneeUuid?: string | null;
  fieldValidationTargetDate?: string | null;
  caseState?: CaseState;
  /** Schedules the next visit round in the same save as an advisory or assistance. */
  followUp?: { assigneeUuid: string; targetVisitDate?: string | null };
  metadataCorrections?: OperationalMetadataCorrections;
  correctionReason?: string;
  expectedVersion: number;
}

export interface ValidationRoundUpdateInput {
  expectedVersion: number;
  assigneeUuid?: string;
  /** `null` clears the target date. */
  targetVisitDate?: string | null;
}

export interface ValidationRoundWithdrawInput {
  expectedVersion: number;
}
