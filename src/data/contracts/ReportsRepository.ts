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
  FarmerCandidate,
  FarmerLinkResult,
  FarmerSearchInput,
  DiseaseReport,
  FieldValidationAssignment,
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

export interface ReportsRepository {
  listAdvisories(): Promise<Advisory[]>;
  /** Adds to the shared office library; the advisory can be sent at once. */
  createAdvisory(input: AdvisoryInput): Promise<Advisory>;
  /** Edits wording in place; wording already sent to a case stays as it was. */
  updateAdvisory(advisoryUuid: string, input: AdvisoryUpdateInput): Promise<Advisory>;
  /** Removes an unused advisory for good, or archives one that cases have used. */
  deleteAdvisory(advisoryUuid: string): Promise<AdvisoryDeleteResult>;
  listReports(filters?: ReportFilters): Promise<PaginatedReports>;
  exportReports(filters?: ReportFilters): Promise<Blob>;
  getMonthlySummary(month?: string): Promise<MonthlyReportSummary>;
  getReportById(reportId: string): Promise<DiseaseReport | null>;
  /** Idempotent case-open stamp (Q8): first review only, never a form version bump. */
  openCase(reportId: string): Promise<{ firstReviewedAt: string | null }>;
  /**
   * Claim or renew the review lease. Resolves false when another reviewer holds
   * it; the caller re-reads the case to learn who. Admins may pass takeover.
   */
  claimReview(reportId: string, options?: { takeover?: boolean }): Promise<boolean>;
  /**
   * Release the caller's own lease; a no-op for anyone else's. A note is kept
   * for whoever continues the case.
   */
  releaseReview(reportId: string, note?: string): Promise<void>;
  getPossibleRecentMatches(reportId: string): Promise<PossibleRecentMatches>;
  setPossibleMatchDismissed(reportId: string, candidateId: string, dismissed: boolean): Promise<void>;
  updatePriority(reportId: string, input: PriorityInput): Promise<DiseaseReport>;
  updateReview(
    reportId: string,
    input: ReportReviewInput,
  ): Promise<DiseaseReport>;
  /** Reassign or reschedule the active follow-up round; completed rounds never change. */
  updateValidationRound(
    reportId: string,
    roundUuid: string,
    input: ValidationRoundUpdateInput,
  ): Promise<FieldValidationAssignment>;
  /** Cancel an uncompleted round; repeating the call is safe. */
  withdrawValidationRound(
    reportId: string,
    roundUuid: string,
    input: ValidationRoundWithdrawInput,
  ): Promise<FieldValidationAssignment>;
  linkDuplicate(
    reportId: string,
    input: DuplicateLinkInput,
  ): Promise<DiseaseReport>;
  unlinkDuplicate(
    reportId: string,
    input: DuplicateUnlinkInput,
  ): Promise<DiseaseReport>;
  updateAffectedFields(
    reportId: string,
    input: UpdateAffectedFieldsInput,
  ): Promise<UpdateAffectedFieldsResult>;
  /**
   * Records a field's harvest, or corrects it when `correctCropYear` is set. Never reopens or edits the case.
   * Rejects with `HarvestConflictError` (carrying the current record) when it already exists or changed.
   */
  recordHarvestOutcome(reportId: string, input: HarvestOutcomeInput): Promise<{ harvest: HarvestOutcome; created: boolean }>;
  /** Asks the field reporter for missing details; never bumps the review version. */
  createDetailRequest(reportId: string, input: DetailRequestInput): Promise<ReportDetailRequest>;
  /** Withdraws an open request; repeating the call is safe. */
  withdrawDetailRequest(reportId: string, requestUuid: string): Promise<ReportDetailRequest>;
  /** Ranked hints from the typed farmer name; the reviewer still confirms each link. */
  getFarmerSuggestions(reportId: string): Promise<FarmerCandidate[]>;
  /** Search registered farmers: name, barangay and masked email only. */
  searchFarmers(reportId: string, input: FarmerSearchInput): Promise<FarmerCandidate[]>;
  /** Connect one farmer to the case. Repeating the call is safe. */
  linkFarmer(reportId: string, farmerUuid: string): Promise<FarmerLinkResult>;
  /** Disconnect one farmer with a reason. Repeating the call is safe. */
  unlinkFarmer(reportId: string, farmerUuid: string, reason: string): Promise<{ changed: boolean }>;
  /** Experimental aerial canopy check; supporting evidence only. */
  addAerialAnalysis(reportId: string, image: File): Promise<AerialAnalysis>;
  removeAerialAnalysis(reportId: string, analysisUuid: string): Promise<{ removalId: string }>;
  /** Undoes the named removal; the check returns to the case. */
  restoreAerialAnalysis(reportId: string, analysisUuid: string, removalId: string): Promise<AerialAnalysis>;
  getAerialMask(maskUrl: string): Promise<Blob>;
}

