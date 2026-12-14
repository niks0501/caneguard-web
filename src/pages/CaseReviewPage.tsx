import { use, useEffect, useRef, useState } from "react";
import "../styles/report-evidence-review.css";
import {
  ClipboardList,
  Download,
  Drone,
  ExternalLink,
  History,
  Image as ImageIcon,
  LogOut,
  Map as MapIcon,
  MapPinned,
  PencilLine,
  Printer,
} from "lucide-react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { ZodError } from "zod";
import { routes } from "../app/routes";
import { ApiError } from "../api/ApiError";
import { DetailField, PageContent } from "../components/layout/Page";
import { BeforeAfterPanels } from "../components/reports/BeforeAfterPanels";
import { EvidenceThumbnail } from "../components/reports/EvidenceThumbnail";
import { AerialCheckCard } from "../components/reports/AerialCheckCard";
import { AffectedFieldLinkage } from "../components/reports/AffectedFieldLinkage";
import { CollapsedTool, EvidenceTabs, type EvidenceTab } from "../components/reports/EvidenceTabs";
import { PriorityAction } from "../components/reports/PriorityAction";
import { FollowUpRoundsHistory } from "../components/reports/FollowUpRoundsHistory";
import { ReviewDecisionForm, type ReviewDecisionHandle } from "../components/reports/ReviewDecisionForm";
import { REVIEW_LOCKED_MESSAGE } from "../components/reports/reviewLock";
import { ReviewHandoffPanel } from "../components/reports/ReviewHandoffPanel";
import { BackLink } from "../components/layout/BackLink";
import { CaseAttentionStrip, type CaseAttentionItem } from "../components/reports/CaseAttentionStrip";
import { CaseMoreMenu } from "../components/reports/CaseMoreMenu";
import { CaseReviewTour } from "../components/reports/CaseReviewTour";
import { hasSeenCaseReviewTour, markCaseReviewTourSeen } from "./caseReviewTour";
import { CropFactsGroup, FactGroup, type FactField } from "../components/reports/CaseFactGroups";
import { summarizeCaseFieldMaps } from "../components/boundaries/fieldMapFreshness";
import { createReturnContext, withReturnContext } from "../components/navigation/mapNavigationContext";
import { returnLinkLabel, reviewQueueContext } from "../components/reports/reviewQueueContext";
import { FarmerOnCasePanel } from "../components/reports/FarmerOnCasePanel";
import { HistoricalReferralPanel } from "../components/reports/HistoricalReferralPanel";
import { AskReporterModal, DetailRequestWaiting } from "../components/reports/DetailRequestParts";
import { canAskReporter, detailProvenanceFor, detailRequestFieldLabels, openDetailRequest } from "../domain/detailRequests";
import { DuplicateCompareModal } from "../components/reports/DuplicateCompareModal";
import { DuplicateLinkedBanner } from "../components/reports/DuplicateLinkedBanner";
import { LinkedDuplicatesPanel } from "../components/reports/LinkedDuplicatesPanel";
import { duplicateLinkBlockedMessage } from "../components/reports/duplicateLinkMessages";
import { AiInferenceBadge, DiseaseBadge } from "../components/reports/ReportBadges";
import { QueueStatusCell } from "../components/reports/QueueRowCells";
import { ResolvedCaseSummary } from "../components/reports/ResolvedCaseSummary";
import { SymptomResponseItem } from "../components/reports/SymptomResponseItem";
import { Button } from "../components/ui/Button";
import { BarangayPicker } from "../components/ui/BarangayPicker";
import { TextArea } from "../components/ui/FormControls";
import { ErrorState, ImagePendingState, LoadingState } from "../components/ui/States";
import { NeedsDecisionBanner } from "../components/ui/NeedsDecisionBanner";
import { duplicateLinkBlockedReason } from "../domain/duplicateLink";
import { deriveAwaitingDecision, deriveWorkflowStatus } from "../domain/workflowStatus";
import { ClampedText } from "../components/ui/ClampedText";
import { Modal } from "../components/ui/Modal";
import { Toast } from "../components/ui/Toast";
import { confirmDiscardUnsavedChanges } from "../components/ui/confirmDiscard";
import { useConfirmUnsavedLeave, useUnsavedWorkGuard } from "../components/ui/unsavedWorkContext";
import {
  actionTakenLabels,
  authorityClassifiedConditionLabels,
  caseStateLabels,
  correctionFieldLabel,
  diseaseLabels,
  fieldValidationStateLabels,
  followUpOutcomeLabels,
  locationSourceLabel,
  submitterRoleLabels,
  verificationOutcomeLabels,
} from "../domain/report.metadata";
import {
  REPORTER_OBSERVED_CONCERN_RSSI,
  type CaseHistoryEntryType,
  type DetailRequestField,
  type DiseaseReport,
  type MeasurementProvenance,
} from "../domain/report.types";
import type {
  OperationalMetadataCorrections,
} from "../domain/review.types";
import { legacyLifecycleForReviewStatus } from "../data/api/mappers/lifecycle.mapper";
import {
  useOpenCase,
  usePossibleRecentMatches,
  useReport,
  useUpdateReportReview,
} from "../hooks/useReports";
import {
  formatCalendarDate,
  formatClockTime,
  formatDate,
  formatDateTime,
  formatMeasuredArea,
  formatMeasuredPercent,
} from "../lib/formatters";
import { env } from "../config/env";
import { AuthContext } from "../auth/auth.context";
import { useOnlineStatus } from "../hooks/useOnlineStatus";
import { useReviewClaim } from "../hooks/useReviewClaim";

type MetadataDraft = {
  barangay: string;
  farmerOrFarmOwnerName: string;
  province: string;
  municipality: string;
  plotAreaHectares: string;
  plotAreaMeasurement: MeasurementProvenance;
  affectedAreaHectares: string;
  affectedAreaMeasurement: MeasurementProvenance;
  affectedPortionPercent: string;
  affectedPortionMeasurement: MeasurementProvenance;
};

function formatShortDate(isoString: string): string { return formatDate(isoString); }

export type { CaseHistoryEntryType };

export interface CaseHistoryEntry {
  id: string;
  type: CaseHistoryEntryType;
  typeLabel: string;
  timestamp: string;
  actor: string;
  fields: Array<{ label: string; value: React.ReactNode }>;
  notes?: string | null;
}

const calendarDayPattern = /^\d{4}-\d{2}-\d{2}$/;

function presentCalendarDay(value: string): string {
  return calendarDayPattern.test(value) ? formatCalendarDate(value) : value;
}

function presentCalendarDayRange(value: string): string {
  return value.split(" to ").map(presentCalendarDay).join(" to ");
}

function isVisitDateCorrection(entry: CaseHistoryEntry): boolean {
  const auditedField = entry.fields.find((field) => field.label === "Field");
  return typeof auditedField?.value === "string"
    && auditedField.value.toLowerCase().includes("target date");
}

/**
 * Visit dates are the only case-history values shown as a calendar day. Raw
 * values stay verbatim everywhere else: staff copy tracking codes and free text
 * exactly as recorded, and only the audited "Field" label identifies a
 * visit-date correction (the server sends `field_validation_target_date` as
 * "Field validation target date"). Server values are never rewritten.
 */
function presentHistoryEntry(entry: CaseHistoryEntry): CaseHistoryEntry {
  const visitDateCorrection = isVisitDateCorrection(entry);
  return {
    ...entry,
    fields: entry.fields.map((field) => {
      if (field.label === "Target visit" || field.label === "Visit by") {
        return {
          label: field.label === "Target visit" ? "Visit by" : field.label,
          value: typeof field.value === "string" ? presentCalendarDay(field.value) : field.value,
        };
      }
      if (visitDateCorrection && field.label === "Correction") {
        return {
          ...field,
          value: typeof field.value === "string" ? presentCalendarDayRange(field.value) : field.value,
        };
      }
      return field;
    }),
  };
}

function deriveMergedCaseHistory(report: DiseaseReport): CaseHistoryEntry[] {
  const entries = rawCaseHistory(report);
  if (report.priorityHistory) {
    entries.push(...report.priorityHistory);
    entries.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  }
  return entries.map(presentHistoryEntry);
}

function rawCaseHistory(report: DiseaseReport): CaseHistoryEntry[] {
  if (report.caseHistory) {
    return report.caseHistory.entries.map((entry) => ({
      id: entry.id,
      type: entry.type,
      typeLabel: entry.typeLabel,
      timestamp: entry.timestamp,
      actor: entry.actor,
      fields: entry.fields,
      notes: entry.notes,
    }));
  }

  const entries: CaseHistoryEntry[] = [];

  if (report.reviewEvents?.length) {
    for (const event of report.reviewEvents) {
      if (event.actionTaken === "farmer_linked" || event.actionTaken === "farmer_unlinked") {
        entries.push({
          id: `farmer-link-${event.id}`,
          type: "farmer_link",
          typeLabel: "Farmer account link",
          timestamp: event.createdAt,
          actor: event.actor?.name ?? "Authorized reviewer",
          fields: [{ label: "Action", value: event.actionTaken === "farmer_linked" ? "Linked" : "Unlinked" }],
          notes: event.notes,
        });
        continue;
      }
      const fields: Array<{ label: string; value: React.ReactNode }> = [];
      if (event.caseState) {
        fields.push({ label: "Case state", value: caseStateLabels[event.caseState] ?? event.caseState });
      }
      if (event.actionTaken) {
        fields.push({ label: "Action taken", value: actionTakenLabels[event.actionTaken] ?? event.actionTaken.replaceAll("_", " ") });
      }
      if (event.authorityClassifiedCondition) {
        fields.push({ label: "Staff classification", value: authorityClassifiedConditionLabels[event.authorityClassifiedCondition] ?? event.authorityClassifiedCondition });
      }
      if (event.verificationOutcome) {
        fields.push({ label: "Verification outcome", value: verificationOutcomeLabels[event.verificationOutcome] ?? event.verificationOutcome.replaceAll("_", " ") });
      }
      entries.push({
        id: `review-${event.id}`,
        type: "review",
        typeLabel: "Review",
        timestamp: event.createdAt,
        actor: event.actor?.name ?? "Authorized reviewer",
        fields,
        notes: event.notes,
      });
    }
  }

  if (report.metadataCorrectionAudits?.length) {
    for (const audit of report.metadataCorrectionAudits) {
      entries.push({
        id: `correction-${audit.id}`,
        type: "correction",
        typeLabel: "Correction",
        timestamp: audit.createdAt,
        actor: audit.actorName,
        fields: [
          { label: "Field", value: correctionFieldLabel(audit.field) },
          { label: "Correction", value: `${String(audit.originalValue ?? "Not provided")} to ${String(audit.correctedValue ?? "Not provided")}` },
          { label: "Reason", value: audit.reason },
        ],
        notes: null,
      });
    }
  }

  if (report.fieldValidationAssignment) {
    const assignment = report.fieldValidationAssignment;
    entries.push({
      id: `field-val-assign-${assignment.uuid}`,
      type: "field_validation",
      typeLabel: "Field validation",
      timestamp: assignment.activatedAt,
      actor: assignment.assignedBy?.name ?? "Office reviewer",
      fields: [
        { label: "Assignment", value: `Assigned to ${assignment.assignee.name}` },
        ...(assignment.targetVisitDate ? [{ label: "Visit by", value: assignment.targetVisitDate }] : []),
      ],
      notes: null,
    });

    if (assignment.completion) {
      entries.push({
        id: `field-val-complete-${assignment.uuid}`,
        type: "field_validation",
        typeLabel: "Field validation",
        timestamp: assignment.completion.visitedAt ?? assignment.updatedAt,
        actor: assignment.assignee.name,
        fields: [
          { label: "Action taken", value: assignment.completion.actionTaken },
          { label: "Observation", value: assignment.completion.fieldObservation },
          { label: "Finding", value: assignment.completion.fieldFinding },
          ...(assignment.completion.followUpOutcome
            ? [{
                label: "Follow-up outcome",
                value: followUpOutcomeLabels[assignment.completion.followUpOutcome],
              }]
            : []),
        ],
        notes: null,
      });
    }
  }

  if (report.consults?.length) {
    for (const consult of report.consults) {
      entries.push({
        id: `consult-${consult.id}`,
        type: "referral",
        typeLabel: "Referral",
        timestamp: consult.referralDate,
        actor: "Authorized reviewer",
        fields: [
          { label: "Destination", value: consult.destination },
          { label: "Reference", value: consult.reference ?? "Not provided yet" },
          ...(consult.trackingCode ? [{ label: "Tracking code", value: consult.trackingCode }] : []),
          ...(consult.dueDate ? [{ label: "Due date", value: consult.dueDate }] : []),
          ...(consult.expertName ? [{ label: "Expert", value: consult.expertName }] : []),
        ],
        notes: consult.findingSummary ?? null,
      });
      if (consult.responseDate) {
        entries.push({
          id: `consult-resp-${consult.id}`,
          type: "referral",
          typeLabel: "Referral",
          timestamp: consult.responseDate,
          actor: consult.expertName ?? "Expert",
          fields: [
            { label: "Response", value: "Expert response received" },
            ...(consult.findingSummary ? [{ label: "Finding", value: consult.findingSummary }] : []),
          ],
          notes: consult.findingDetails ?? null,
        });
      }
    }
  } else if (report.referral) {
    const ref = report.referral;
    entries.push({
      id: `referral-${ref.id ?? ref.trackingCode ?? ref.referralDate}`,
      type: "referral",
      typeLabel: "Referral",
      timestamp: ref.referralDate,
      actor: ref.referredBy?.name ?? "Authorized reviewer",
      fields: [
        { label: "Destination", value: ref.destination },
        { label: "Reference", value: ref.reference ?? "Not provided yet" },
        ...(ref.trackingCode ? [{ label: "Tracking code", value: ref.trackingCode }] : []),
        ...(ref.dueDate ? [{ label: "Due date", value: ref.dueDate }] : []),
        ...(ref.expertName ? [{ label: "Expert", value: ref.expertName }] : []),
      ],
      notes: ref.note,
    });
    if (ref.responseDate) {
      entries.push({
        id: `referral-resp-${ref.id ?? ref.trackingCode ?? ref.referralDate}`,
        type: "referral",
        typeLabel: "Referral",
        timestamp: ref.responseDate,
        actor: ref.expertName ?? "Expert",
        fields: [
          { label: "Response", value: "Expert response received" },
        ],
        notes: null,
      });
    }
  }

  return entries.sort((a, b) => {
    const timeA = new Date(a.timestamp).getTime();
    const timeB = new Date(b.timestamp).getTime();
    if (isNaN(timeA) || isNaN(timeB)) return 0;
    return timeB - timeA;
  });
}

function baselineMeasurement(
  value: number | undefined,
  measurement: MeasurementProvenance | undefined,
): MeasurementProvenance {
  if (measurement) return measurement;
  return value !== undefined ? "measured" : "not_measured";
}

function metadataDraftFor(report: DiseaseReport): MetadataDraft {
  const plotAreaMeasurement = baselineMeasurement(
    report.plotAreaHectares,
    report.plotAreaMeasurement,
  );
  const affectedAreaMeasurement = baselineMeasurement(
    report.affectedAreaHectares,
    report.affectedAreaMeasurement,
  );
  const affectedPortionMeasurement = baselineMeasurement(
    report.affectedPortionPercent,
    report.affectedPortionMeasurement,
  );
  return {
    barangay: report.barangay,
    farmerOrFarmOwnerName: report.farmerOrFarmOwnerName ?? "",
    province: report.province ?? "",
    municipality: report.municipality ?? "",
    plotAreaHectares:
      plotAreaMeasurement === "not_measured"
        ? ""
        : (report.plotAreaHectares?.toString() ?? ""),
    plotAreaMeasurement,
    affectedAreaHectares:
      affectedAreaMeasurement === "not_measured"
        ? ""
        : (report.affectedAreaHectares?.toString() ?? ""),
    affectedAreaMeasurement,
    affectedPortionPercent:
      affectedPortionMeasurement === "not_measured"
        ? ""
        : (report.affectedPortionPercent?.toString() ?? ""),
    affectedPortionMeasurement,
  };
}

function numberOrNull(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function metadataCorrectionsFor(
  report: DiseaseReport,
  draft: MetadataDraft,
): OperationalMetadataCorrections | undefined {
  const corrections: OperationalMetadataCorrections = {};

  if (draft.barangay !== report.barangay) corrections.barangay = draft.barangay;
  if (draft.farmerOrFarmOwnerName !== (report.farmerOrFarmOwnerName ?? "")) {
    corrections.farmerOrFarmOwnerName = draft.farmerOrFarmOwnerName || null;
  }
  if (draft.province !== (report.province ?? "")) {
    corrections.province = draft.province || null;
  }
  if (draft.municipality !== (report.municipality ?? "")) {
    corrections.municipality = draft.municipality || null;
  }
  const nextPlotArea =
    draft.plotAreaMeasurement === "not_measured"
      ? null
      : numberOrNull(draft.plotAreaHectares);
  const basePlotMeasurement = baselineMeasurement(
    report.plotAreaHectares,
    report.plotAreaMeasurement,
  );
  if (
    nextPlotArea !== (report.plotAreaHectares ?? null) ||
    draft.plotAreaMeasurement !== basePlotMeasurement
  ) {
    corrections.plotAreaHectares = nextPlotArea;
  }

  const nextAffectedArea =
    draft.affectedAreaMeasurement === "not_measured"
      ? null
      : numberOrNull(draft.affectedAreaHectares);
  const baseAffectedAreaMeasurement = baselineMeasurement(
    report.affectedAreaHectares,
    report.affectedAreaMeasurement,
  );
  if (
    nextAffectedArea !== (report.affectedAreaHectares ?? null) ||
    draft.affectedAreaMeasurement !== baseAffectedAreaMeasurement
  ) {
    corrections.affectedAreaHectares = nextAffectedArea;
  }

  const nextAffectedPortion =
    draft.affectedPortionMeasurement === "not_measured"
      ? null
      : numberOrNull(draft.affectedPortionPercent);
  const baseAffectedPortionMeasurement = baselineMeasurement(
    report.affectedPortionPercent,
    report.affectedPortionMeasurement,
  );
  if (
    nextAffectedPortion !== (report.affectedPortionPercent ?? null) ||
    draft.affectedPortionMeasurement !== baseAffectedPortionMeasurement
  ) {
    corrections.affectedPortionPercent = nextAffectedPortion;
  }

  return Object.keys(corrections).length ? corrections : undefined;
}

function metadataMeasurementValidationError(draft: MetadataDraft): string | null {
  if (draft.plotAreaMeasurement === "measured") {
    const plot = numberOrNull(draft.plotAreaHectares);
    if (plot === null || plot <= 0) {
      return "Enter a total plot area greater than 0 ha, or mark it Not measured.";
    }
  }
  if (draft.affectedAreaMeasurement === "measured") {
    const area = numberOrNull(draft.affectedAreaHectares);
    if (area === null || area < 0) {
      return "Enter an affected ground area (0 or more ha), or mark it Not measured.";
    }
  }
  if (draft.affectedPortionMeasurement === "measured") {
    const portion = numberOrNull(draft.affectedPortionPercent);
    if (portion === null || portion < 0 || portion > 100) {
      return "Enter an affected portion between 0% and 100%, or mark it Not measured.";
    }
  }
  return null;
}

function metadataValuesMatch(
  field: keyof MetadataDraft,
  left: string,
  right: string,
): boolean {
  if (
    field === "plotAreaHectares" ||
    field === "affectedAreaHectares" ||
    field === "affectedPortionPercent"
  ) {
    return numberOrNull(left) === numberOrNull(right);
  }
  return left === right;
}

function metadataEditsAgainst(
  report: DiseaseReport,
  edits: Partial<MetadataDraft>,
): Partial<MetadataDraft> {
  const baseline = metadataDraftFor(report);
  const kept: Partial<MetadataDraft> = { ...edits };
  for (const field of Object.keys(kept) as Array<keyof MetadataDraft>) {
    const value = kept[field];
    if (value === undefined || metadataValuesMatch(field, value, baseline[field])) {
      delete kept[field];
    }
  }
  return kept;
}

function humanLocationFor(report: DiseaseReport): string {
  const parts = [
    report.barangay ? `Brgy. ${report.barangay}` : null,
    report.municipality ?? null,
    report.province ?? null,
  ].filter((part): part is string => Boolean(part));
  return parts.length ? parts.join(", ") : "Location not available";
}

function hasUsableCoordinates(report: DiseaseReport): boolean {
  return report.finalLatitude !== undefined && report.finalLongitude !== undefined;
}

function mapUrlFor(report: DiseaseReport): string | null {
  if (!hasUsableCoordinates(report)) return null;
  return `https://www.google.com/maps?q=${report.finalLatitude},${report.finalLongitude}`;
}

function locationNeedsConfirmationFor(report: DiseaseReport): boolean {
  return report.locationSource === "unavailable" || !hasUsableCoordinates(report);
}

function photoDifficultFor(report: DiseaseReport): boolean {
  return (report.qualityWarnings?.length ?? 0) > 0;
}

function observationsMismatchFor(report: DiseaseReport): boolean {
  return report.mismatchReported === true || report.checklistConsistency === "inconsistent";
}

function locationUnavailableReasonFor(report: DiseaseReport): string | null {
  if (report.locationSource !== "unavailable") return null;
  return report.locationUnavailableReason
    ? report.locationUnavailableReason.replaceAll("_", " ")
    : null;
}

function isRssiReporterConcern(report: DiseaseReport): boolean {
  return report.reporterSuspectedCondition?.trim().toUpperCase() === REPORTER_OBSERVED_CONCERN_RSSI;
}

export function CaseReviewPage() {
  const { reportId } = useParams();
  // Moving to the next case must not carry image failures or administrative drafts.
  return <CaseReviewContent key={reportId} />;
}

function CaseReviewContent() {
  const { reportId = "" } = useParams();
  const location = useLocation();
  const queueContext = reviewQueueContext(location.state);
  // Sparse: only the fields this reviewer edited, so a newer value saved by
  // someone else is never sent back as if it were this reviewer's correction.
  const [boundaryOpen, setBoundaryOpen] = useState(false);
  const [metadataEdits, setMetadataEdits] = useState<Partial<MetadataDraft>>({});
  // Review version the correction pop-up was opened against.
  const [metadataBaseVersion, setMetadataBaseVersion] = useState<number | undefined>();
  const [correctionReason, setCorrectionReason] = useState("");
  const [duplicateModalOpen, setDuplicateModalOpen] = useState(false);
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [metadataCorrectionModalOpen, setMetadataCorrectionModalOpen] = useState(false);
  const [correctionSubmitted, setCorrectionSubmitted] = useState(false);
  const [imageLoadFailed, setImageLoadFailed] = useState(false);
  const [imageRetry, setImageRetry] = useState(0);
  const [historyFilter, setHistoryFilter] = useState<"all" | CaseHistoryEntryType>("all");
  const [historyPageState, setHistoryPageState] = useState({ filter: "all" as "all" | CaseHistoryEntryType, page: 0 });
  const [historyEntry, setHistoryEntry] = useState<CaseHistoryEntry | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [askReporterOpen, setAskReporterOpen] = useState(false);
  const decisionRef = useRef<ReviewDecisionHandle>(null);
  const online = useOnlineStatus();
  const [reopening, setReopening] = useState(false);
  const [reopenError, setReopenError] = useState<string | null>(null);
  const [photoOpen, setPhotoOpen] = useState(false);
  const viewer = use(AuthContext)?.user;
  const [tourOpen, setTourOpen] = useState(() => viewer ? !hasSeenCaseReviewTour(viewer.uuid) : false);
  const reportQuery = useReport(reportId);
  const possibleMatchesQuery = usePossibleRecentMatches(reportId);
  const reviewMutation = useUpdateReportReview(reportId);
  const openCaseMutation = useOpenCase(reportId);
  const { mutate: openCase } = openCaseMutation;
  const openedCaseIds = useRef<Set<string>>(new Set());
  const report = reportQuery.data;
  const isAdmin = viewer?.role === "admin";
  const confirmLeave = useConfirmUnsavedLeave();
  const reviewClaim = useReviewClaim(report?.uuid, report !== undefined && report !== null);
  const claimHolder = report?.reviewClaim && !report.reviewClaim.heldByMe ? report.reviewClaim : null;
  const reviewLocked = reviewClaim.refused;
  const navigate = useNavigate();
  const possibleMatches = possibleMatchesQuery.data?.matches ?? [];
  const duplicateLinked = report?.canonicalLinkage?.isDuplicate === true;
  const duplicateBlockedMessage = report
    ? duplicateLinkBlockedMessage(duplicateLinkBlockedReason(report), reviewLocked)
    : null;
  const lifecycle = report ? report.lifecycle ?? legacyLifecycleForReviewStatus(report.reviewStatus) : undefined;
  const workflowStatus = report ? deriveWorkflowStatus(report) : undefined;
  const awaitingDecision = report ? deriveAwaitingDecision(report) : false;
  const mergedHistory = report ? deriveMergedCaseHistory(report) : [];
  const caseHistoryAvailable = report?.caseHistory?.available ?? true;
  const visibleHistoryEntries = caseHistoryAvailable ? mergedHistory : [];
  const visibleHistory = historyFilter === "all"
    ? visibleHistoryEntries
    : visibleHistoryEntries.filter((entry) => entry.type === historyFilter);

  const historyPageCount = Math.max(1, Math.ceil(visibleHistory.length / 4));
  const historyPage = historyPageState.filter === historyFilter ? Math.min(historyPageState.page, historyPageCount - 1) : 0;

  const historyCounts = {
    all: visibleHistoryEntries.length,
    review: visibleHistoryEntries.filter((e) => e.type === "review").length,
    field_validation: visibleHistoryEntries.filter((e) => e.type === "field_validation").length,
    referral: visibleHistoryEntries.filter((e) => e.type === "referral").length,
    correction: visibleHistoryEntries.filter((e) => e.type === "correction").length,
    aerial: visibleHistoryEntries.filter((e) => e.type === "aerial").length,
    detail_request: visibleHistoryEntries.filter((e) => e.type === "detail_request").length,
    priority: visibleHistoryEntries.filter((e) => e.type === "priority").length,
    farmer_link: visibleHistoryEntries.filter((e) => e.type === "farmer_link").length,
  };

  const mapUrl = report ? mapUrlFor(report) : null;

  // Opening the case moves Needs Review to Under Review. The stamp is
  // idempotent and must run once per case per page load, never on a refetch.
  useEffect(() => {
    if (!report || report.firstReviewedAt) return;
    if (openedCaseIds.current.has(report.uuid)) return;
    openedCaseIds.current.add(report.uuid);
    openCase();
  }, [report, openCase]);

  const latestHistoryDate = visibleHistoryEntries[0]?.timestamp;
  const cautions = [
    report && locationNeedsConfirmationFor(report)
      ? { label: "Location unconfirmed", guidance: "Confirm the location with the field contact before relying on it." }
      : null,
    report && photoDifficultFor(report)
      ? { label: "Photo hard to review", guidance: "Weigh the written observations more heavily." }
      : null,
    report && observationsMismatchFor(report)
      ? { label: "Observations differ from result", guidance: "Compare the photo and field observations carefully before deciding." }
      : null,
  ].filter((caution): caution is { label: string; guidance: string } => caution !== null);
  const cautionLabels = cautions.map(({ label }) => label);
  const cautionSummary = `${cautionLabels.length === 1 ? "Caution" : "Cautions"}: ${cautionLabels.join(" · ")}`;
  const caseHistorySummary = !caseHistoryAvailable
    ? "History unavailable for this older record"
    : mergedHistory.length === 0
      ? "No prior entries"
      : `${mergedHistory.length} ${mergedHistory.length === 1 ? "entry" : "entries"}${latestHistoryDate ? ` · last ${formatShortDate(latestHistoryDate)}` : ""}`;
  const aerialCount = report?.aerialAnalyses?.length ?? 0;
  const boundaryCount = report?.affectedFields?.length ?? 0;
  const hasBoundaryEvidence = boundaryCount > 0 || report?.inspectorAttachment != null;
  // Once the boundary tool has content it stays open, so removing its last item keeps its form in place.
  if (hasBoundaryEvidence && !boundaryOpen) setBoundaryOpen(true);
  const metadataDraft = report
    ? { ...metadataDraftFor(report), ...metadataEdits }
    : undefined;
  const metadataStale =
    metadataCorrectionModalOpen &&
    report?.reviewVersion !== undefined &&
    metadataBaseVersion !== undefined &&
    report.reviewVersion !== metadataBaseVersion;
  const metadataCorrections =
    report && metadataDraft
      ? metadataCorrectionsFor(report, metadataDraft)
      : undefined;
  const metadataMeasurementError = metadataDraft
    ? metadataMeasurementValidationError(metadataDraft)
    : null;
  const correctionError =
    metadataMeasurementError ??
    (metadataCorrections && !correctionReason.trim()
      ? "Add a reason for the case information correction."
      : null);
  const metadataCorrectionDirty = Boolean(
    Object.keys(metadataEdits).length > 0 ||
    metadataCorrections !== undefined ||
    correctionReason.trim(),
  );
  useUnsavedWorkGuard(metadataCorrectionModalOpen && metadataCorrectionDirty);
  // A correction draft belongs to the pop-up session that pinned its version.
  // Closing, discarding, or saving ends that session, so an abandoned edit can
  // never resurface against a newer report version.
  const clearMetadataCorrection = () => {
    setMetadataEdits({});
    setCorrectionReason("");
    setCorrectionSubmitted(false);
    setMetadataBaseVersion(undefined);
    reviewMutation.reset();
  };
  const closeMetadataCorrectionModal = () => {
    if (!confirmDiscardUnsavedChanges(metadataCorrectionDirty)) return;
    setMetadataCorrectionModalOpen(false);
    clearMetadataCorrection();
  };

  const updateMetadataDraft = (field: keyof MetadataDraft, value: string) => {
    if (!report) return;
    const nextPatch: Partial<MetadataDraft> = { ...metadataEdits, [field]: value };
    if (field === "plotAreaHectares") {
      nextPatch.plotAreaMeasurement = value.trim() === "" ? "not_measured" : "measured";
    } else if (field === "affectedAreaHectares") {
      nextPatch.affectedAreaMeasurement = value.trim() === "" ? "not_measured" : "measured";
    } else if (field === "affectedPortionPercent") {
      nextPatch.affectedPortionMeasurement = value.trim() === "" ? "not_measured" : "measured";
    } else if (field === "plotAreaMeasurement" && value === "not_measured") {
      nextPatch.plotAreaHectares = "";
    } else if (field === "affectedAreaMeasurement" && value === "not_measured") {
      nextPatch.affectedAreaHectares = "";
    } else if (field === "affectedPortionMeasurement" && value === "not_measured") {
      nextPatch.affectedPortionPercent = "";
    }
    setMetadataEdits(metadataEditsAgainst(report, nextPatch));
    setCorrectionSubmitted(false);
    reviewMutation.reset();
  };
  const mutationError =
    reviewMutation.error instanceof ApiError ? reviewMutation.error : null;
  const serverNoteError = mutationError?.errors?.notes?.[0];
  const conflict = mutationError?.status === 409;
  const mutationRateLimited = mutationError?.status === 429;
  const mutationForbidden = mutationError?.status === 403;
  const mutationLocked = mutationError?.status === 423;
  const mutationValidation = mutationError?.status === 422;
  const malformedMutationResponse = reviewMutation.error instanceof ZodError;
  const detailStatus =
    reportQuery.error instanceof ApiError ? reportQuery.error.status : undefined;
  const suppressCachedDetail = detailStatus === 403 || detailStatus === 404;
  const detailErrorMessage =
    detailStatus === 403
      ? "Your account does not have access to this report."
      : detailStatus === 404
        ? "This report does not exist in the current submitted report queue."
        : detailStatus === 429
        ? "This report is receiving too many requests. Wait a moment, then try again."
        : reportQuery.error instanceof ZodError
          ? "CaneGuard returned report data in an unexpected format. Try again after the service is corrected."
          : "The report could not be loaded.";
  const detailRefreshMessage =
    detailStatus === 429
      ? "The report refresh was rate limited. Wait a moment before trying again; the previously loaded report remains visible."
      : reportQuery.error instanceof ZodError
        ? "The latest report response had an unexpected format. The previously loaded report remains visible."
        : "The latest report refresh failed. The previously loaded report remains visible.";

  const openMetadataCorrectionModal = () => {
    setMetadataBaseVersion(report?.reviewVersion);
    setMetadataCorrectionModalOpen(true);
  };

  const adoptLatestMetadata = () => {
    if (!report) return;
    setMetadataEdits(metadataEditsAgainst(report, metadataEdits));
    setMetadataBaseVersion(report.reviewVersion);
  };

  const saveMetadataCorrection = async () => {
    if (metadataStale) return;
    setCorrectionSubmitted(true);
    if (metadataMeasurementError) return;
    if (!metadataCorrections) {
      setMetadataCorrectionModalOpen(false);
      clearMetadataCorrection();
      return;
    }
    if (!correctionReason.trim()) return;
    if (metadataBaseVersion === undefined) return;
    if (!report) return;

    try {
      await reviewMutation.mutateAsync({
        metadataCorrections,
        correctionReason,
        expectedVersion: metadataBaseVersion,
      });
      setMetadataCorrectionModalOpen(false);
      clearMetadataCorrection();
      setSaveNotice(`${report.referenceCode} - Case information corrected.`);
      await reportQuery.refetch();
    } catch {
      return;
    }
  };

  if (reportQuery.isPending) return <PageContent><LoadingState message="Loading report..." /></PageContent>;
  if (reportQuery.isSuccess && !report) return <PageContent><ErrorState kind="not-found" message="This report does not exist in the current submitted report queue." /></PageContent>;
  if ((reportQuery.isError && (!report || suppressCachedDetail)) || !report) return <PageContent><ErrorState message={detailErrorMessage} onRetry={suppressCachedDetail ? undefined : () => reportQuery.refetch()} /></PageContent>;

  const caseFieldMaps = summarizeCaseFieldMaps(report);
  const caseSummaryUrl = `${env.apiBaseUrl.replace(/\/$/, "")}/api/v1/reports/${encodeURIComponent(report.uuid)}/referral/summary`;
  const caseReturnState = withReturnContext(createReturnContext(routes.reportDetail(report.uuid), `Case ${report.referenceCode}`));
  const fieldMapLinkLabel = caseFieldMaps.plots.length > 1
    ? `View Field Map (${caseFieldMaps.plots.length} plots)`
    : caseFieldMaps.waitingCount > 0 && caseFieldMaps.confirmedCount === 0
      ? "View Field Map (waiting confirmation)"
      : "View Field Map";
  const plotAreaField: FactField[] =
    report.plotAreaMeasurement !== undefined || report.plotAreaHectares !== undefined
      ? [{
          label: "Total plot area",
          short: "plot area",
          value:
            report.plotAreaMeasurement === "not_measured"
              ? "Not measured"
              : formatMeasuredArea(report.plotAreaHectares, report.plotAreaMeasurement),
        }]
      : [];
  const damageFields: FactField[] = [
    ...plotAreaField,
    {
      label: "Affected ground area",
      short: "affected area",
      value:
        report.affectedAreaMeasurement === "not_measured"
          ? "Not measured"
          : report.affectedAreaHectares !== undefined
            ? formatMeasuredArea(report.affectedAreaHectares, report.affectedAreaMeasurement)
            : null,
    },
    {
      label: "Affected portion",
      short: "affected portion",
      value:
        report.affectedPortionMeasurement === "not_measured"
          ? "Not measured"
          : report.affectedPortionPercent !== undefined
            ? formatMeasuredPercent(report.affectedPortionPercent, report.affectedPortionMeasurement, {
                positiveArea: (report.affectedAreaHectares ?? 0) > 0,
              })
            : null,
    },
  ];
  const cropField = (field: DetailRequestField, short: string, current: string | undefined): FactField => {
    const provenance = detailProvenanceFor(report, field);
    const label = detailRequestFieldLabels[field];
    if (provenance?.kind === "unknown" && !current) {
      return { label, short, value: <span>Planter doesn't know · {formatDateTime(provenance.at)}</span> };
    }
    if (!current) return { label, short, value: null };
    const note = provenance?.kind === "added" ? `Added by reporter · ${formatDateTime(provenance.at)}`
      : provenance?.kind === "kept_office" ? "Kept office correction"
      : null;
    return {
      label,
      short,
      value: note ? <span>{current}<small className="fact-group__source">{note}</small></span> : current,
    };
  };
  const cropFields: FactField[] = [
    cropField("sugarcane_variety", "variety", report.sugarcaneVariety),
    cropField("crop_age", "crop age", report.cropAge),
    cropField("cane_class", "cane class", report.caneClass),
  ];
  const waitingRequest = openDetailRequest(report);
  const askAllowed = canAskReporter(report, reviewLocked);
  const farmFields: FactField[] = [
    { label: "Farm reference", short: "farm reference", value: report.farmReference ?? null },
  ];
  const placeFields: FactField[] = [
    {
      label: "Location",
      short: "location",
      value: (
        <span>
          {humanLocationFor(report)}
          {!hasUsableCoordinates(report) ? ` · Location not available${locationUnavailableReasonFor(report) ? ` — ${locationUnavailableReasonFor(report)}` : ""}` : null}
        </span>
      ),
    },
    { label: "Location source", short: "location source", value: locationSourceLabel(report.locationSource) },
  ];
  const queueLeft = queueContext ? queueContext.remainingIds.filter((id) => id !== report.uuid && !queueContext.reviewedIds.includes(id)) : [];
  const nextCaseId = queueLeft[0];

  // Every review-mutation failure is reported once, inside the pop-up that owns
  // the save, instead of on the page and in the pop-up at the same time.
  const renderReviewMutationErrors = () => (
    <>
      {serverNoteError ? <p className="form-error" role="alert">{serverNoteError}</p> : null}
      {conflict ? (
        <div className="review-conflict" role="alert">
          <p>This report changed after you opened it. Refresh before saving again.</p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              reviewMutation.reset();
              reportQuery.refetch();
            }}
          >
            Refresh report
          </Button>
        </div>
      ) : null}
      {mutationRateLimited ? (
        <p className="form-error" role="alert">
          Too many review attempts were received. Wait a moment before trying again.
        </p>
      ) : null}
      {mutationForbidden ? (
        <p className="form-error" role="alert">
          Your account no longer has permission to review this report.
        </p>
      ) : null}
      {mutationLocked ? (
        <p className="form-error" role="alert">
          {REVIEW_LOCKED_MESSAGE}
        </p>
      ) : null}
      {mutationValidation && !serverNoteError ? (
        <p className="form-error" role="alert">
          The server rejected this review. Check the selected action and notes before trying again.
        </p>
      ) : null}
      {malformedMutationResponse ? (
        <p className="form-error" role="alert">
          The server returned an unexpected response. Refresh the report before trying again.
        </p>
      ) : null}
      {reviewMutation.isError &&
      !conflict &&
      !serverNoteError &&
      !mutationRateLimited &&
      !mutationForbidden &&
      !mutationLocked &&
      !mutationValidation &&
      !malformedMutationResponse ? (
        <p className="form-error" role="alert">
          The review service is unavailable. No review change was confirmed.
        </p>
      ) : null}
    </>
  );

  const photoPanel = (
        <section className="review-card review-evidence" aria-labelledby="evidence-summary-heading">
          <h2 id="evidence-summary-heading">Evidence Summary</h2>
          <div className="review-evidence__grid">
        <section className="review-evidence__photo" aria-labelledby="submitted-photo-heading">
          <div className="section-heading">
            <div>
              <h2 id="submitted-photo-heading">Submitted photo</h2>
            </div>
          </div>
                <div className="evidence-stage">
                  {report.imageStatus === "available" ? (
                    <EvidenceThumbnail key={imageRetry} status="available" src={report.imageUrl} onLoadError={() => setImageLoadFailed(true)} label={`Submitted sugarcane photo for ${report.referenceCode}`} />
                  ) : (
                    <ImagePendingState status={report.imageStatus} />
                  )}
                </div>
                {report.imageStatus === "available" && report.imageUrl && !imageLoadFailed ? <Button type="button" variant="secondary" onClick={() => setPhotoOpen(true)}>Expand photo</Button> : null}
                {imageLoadFailed ? (
                  <div className="image-load-error" role="alert">
                    <span>Image could not be loaded.</span>
                    <Button type="button" variant="secondary" onClick={() => { setImageLoadFailed(false); setImageRetry((current) => current + 1); }}>Retry image</Button>
                  </div>
                ) : null}
                <p className="evidence-meta">
                  <span>Captured {formatDateTime(report.capturedAt)}</span>
                  <span>Submitted {formatDateTime(report.submittedAt)}</span>
                </p>

        </section>


            <div className="review-evidence__observations">
              <section aria-labelledby="possible-condition-heading">
                <div className="ai-inference-heading"><h3 id="possible-condition-heading">Possible Condition</h3>{report.predictedDisease ? <AiInferenceBadge /> : null}</div>
                <DiseaseBadge disease={report.predictedDisease} includePossibleConditionPrefix={false} />
                {report.predictedDisease ? (
                  <p>From on-device AI model. Decision support, not a diagnosis.</p>
                ) : null}
              </section>
              <section aria-labelledby="reporter-observation-heading">
                <h3 id="reporter-observation-heading">What the reporter saw</h3>
                {report.predictedDisease ? (
                  report.mismatchReported === true ? <p className="observation-mismatch" role="status">The reporter said the AI result does not match what they observed.</p>
                    : report.mismatchReported === false ? <p>The reporter said the AI result matches what they observed.</p>
                    : <p>AI result agreement was not collected for this report.</p>
                ) : null}
                {isRssiReporterConcern(report) ? <p role="status"><strong>RSSI reported as a field concern</strong> — reporter-observed evidence only; the AI result does not cover RSSI.</p> : null}
                <dl className="detail-list">
                  <DetailField label="Observed or suspected concern">{report.reporterSuspectedCondition?.trim() || "None reported"}</DetailField>
                  <DetailField label="Observation text"><ClampedText text={report.reporterObservationText ?? "Not provided"} /></DetailField>
                </dl>
              </section>
              <section aria-labelledby="symptoms-heading">
                <h3 id="symptoms-heading">Observed symptoms</h3>
                <ul className="symptom-list">{report.symptoms.map((response) => <SymptomResponseItem response={response} key={response.id} />)}</ul>
              </section>
            </div>
          </div>
          <div className="case-quick-facts" aria-label="Case facts">
            <div><span>Place</span><strong>{humanLocationFor(report)}</strong><Link to={routes.fieldMapForCase(report.uuid, caseFieldMaps.primaryBoundaryId)} state={caseReturnState}>Map</Link></div>
            <div><span>Planter</span><strong>{report.farmerOrFarmOwnerName || "Not provided"}</strong></div>
            <div><span>Crop</span><strong>{report.sugarcaneVariety || "Not provided"}</strong></div>
            <div><span>Damage</span><strong>{damageFields.find((field) => field.short === "affected portion")?.value ?? "Not provided"}</strong></div>
          </div>
        </section>
  );
  const detailsPanel = (
    <section className="review-card review-evidence" aria-label="Details and planter">
          <LinkedDuplicatesPanel items={report.canonicalLinkage?.linkedDuplicates ?? []} onRemoved={() => void reportQuery.refetch()} />
          <div className="review-evidence__facts">
            <FactGroup title="Place" fields={placeFields}>
              <div className="case-location">
                {caseFieldMaps.pendingSync && caseFieldMaps.plots.length === 0 ? <span className="case-location__sync" role="status">Field map syncing from phone</span> : null}
                <span className="case-location__links">
                  <Link className="link-chip" to={routes.fieldMapForCase(report.uuid, caseFieldMaps.primaryBoundaryId)} state={caseReturnState}><MapIcon aria-hidden="true" />{fieldMapLinkLabel}</Link>
                  {hasUsableCoordinates(report) ? <Link className="link-chip" to={routes.monitoringMapForReport(report.uuid)} state={caseReturnState}><MapPinned aria-hidden="true" />View on Monitoring Map</Link> : null}
                  {mapUrl ? <a className="link-chip" href={mapUrl} target="_blank" rel="noreferrer"><ExternalLink aria-hidden="true" />Open in Google Maps</a> : null}
                </span>
              </div>
            </FactGroup>
            <FactGroup title="Farm" fields={farmFields} />
            <CropFactsGroup
              fields={cropFields}
              action={askAllowed ? <Button type="button" variant="secondary" onClick={() => setAskReporterOpen(true)}>Ask reporter</Button> : undefined}
            >
              {waitingRequest ? (
                <DetailRequestWaiting
                  reportId={report.uuid}
                  request={waitingRequest}
                  canWithdraw={!reviewLocked}
                  onRefresh={() => void reportQuery.refetch()}
                />
              ) : null}
            </CropFactsGroup>
            <FactGroup title="Damage" fields={damageFields} />
          </div>
          {report.fieldNotes ? (
            <section className="review-evidence__notes" aria-labelledby="field-notes-heading">
              <h3 id="field-notes-heading">Field notes</h3>
              <ClampedText text={report.fieldNotes} />
            </section>
          ) : null}
          <details className="review-full-details">
            <summary>Record details</summary>
            <section aria-labelledby="field-report-heading">
              <h3 id="field-report-heading">Field report</h3>
              <dl className="detail-list">
                <DetailField label="Reported severity">{report.reportedSeverity ?? "Not provided"}</DetailField>
                <DetailField label="AI confidence">{typeof report.confidence === "number" ? `${Math.round(report.confidence * 100)}%` : "Not provided"}</DetailField>
                <DetailField label="AI model version">{report.modelVersion ?? "Not provided"}</DetailField>
                <DetailField label="Submitter role">{submitterRoleLabels[report.submitterRole]}</DetailField>
              </dl>
              {report.modelVersionRecognised === false || report.classScores?.some(({ label }) => !Object.hasOwn(diseaseLabels, label)) ? <div role="status">
                {report.modelVersionRecognised === false ? <p>AI model version not recognised — evidence shown as submitted: {report.modelVersion}</p> : null}
                <h4>AI class scores</h4><dl>{report.classScores?.map(({ label, score }) => <div key={label}><dt>{Object.hasOwn(diseaseLabels, label) ? diseaseLabels[label as keyof typeof diseaseLabels] : `${label} (unrecognised class)`}</dt><dd>{Math.round(score * 100)}%</dd></div>)}</dl>
              </div> : null}
            </section>
            <section aria-labelledby="case-information-heading">
              <h3 id="case-information-heading">Case information</h3>
              <dl className="detail-list">
                <DetailField label="Observed at">{report.observedAt ? formatDateTime(report.observedAt) : "Not provided"}</DetailField>
                <DetailField label="Submitted at">{formatDateTime(report.submittedAt)}</DetailField>
                <DetailField label="First reviewed">{report.firstReviewedAt ? formatDateTime(report.firstReviewedAt) : "Not reviewed"}</DetailField>
                <DetailField label="Last reviewed by">{report.reviewedBy ?? "Not reviewed"}</DetailField>
                <DetailField label="Reviewed at">{report.reviewedAt ? formatDateTime(report.reviewedAt) : "Not reviewed"}</DetailField>
                {report.advisory?.deliveryState === "delivered" || report.advisory?.deliveryState === "acknowledged" ? (
                  <DetailField label="Advice seen">{report.advisory.acknowledgedAt ? formatDateTime(report.advisory.acknowledgedAt) : "Not seen yet"}</DetailField>
                ) : null}
                <DetailField label="Field validation">{fieldValidationStateLabels[lifecycle?.fieldValidationState ?? "unassigned"]}</DetailField>
                <DetailField label="Verification">{verificationOutcomeLabels[lifecycle?.verificationOutcome ?? "not_determined"]}</DetailField>
                <DetailField label="Current review note"><ClampedText text={report.reviewNotes ?? "Not provided"} /></DetailField>
              </dl>
            </section>
          </details>
          <FarmerOnCasePanel key={`farmers-${report.uuid}`} report={report} locked={reviewLocked} />
          <HistoricalReferralPanel report={report} />
        </section>
  );
  const boundaryPanel = boundaryOpen || hasBoundaryEvidence ? (
    <AffectedFieldLinkage
      key={report.uuid}
      report={report}
      locked={reviewLocked}
      onRefresh={() => reportQuery.refetch()}
    />
  ) : (
    <CollapsedTool summary="No field map yet" action="Link one" onOpen={() => setBoundaryOpen(true)} />
  );
  const historyPanel = (
                <section className="review-card case-timeline" aria-labelledby="timeline-heading">
                  <div className="section-heading">
                    <div>
                      <h2 id="timeline-heading">Case history</h2>
                      <p className="disclosure-metric">{caseHistorySummary}</p>
                    </div>
                  </div>

                  <div className="history-filter-row" role="group" aria-label="Filter case history">
                    <button
                      type="button"
                      className={`filter-chip ${historyFilter === "all" ? "is-active" : ""}`}
                      aria-pressed={historyFilter === "all"}
                      onClick={() => setHistoryFilter("all")}
                    >
                      All ({historyCounts.all})
                    </button>
                    <button
                      type="button"
                      className={`filter-chip ${historyFilter === "review" ? "is-active" : ""}`}
                      aria-pressed={historyFilter === "review"}
                      onClick={() => setHistoryFilter("review")}
                    >
                      Review ({historyCounts.review})
                    </button>
                    <button
                      type="button"
                      className={`filter-chip ${historyFilter === "field_validation" ? "is-active" : ""}`}
                      aria-pressed={historyFilter === "field_validation"}
                      onClick={() => setHistoryFilter("field_validation")}
                    >
                      Field validation ({historyCounts.field_validation})
                    </button>
                    <button
                      type="button"
                      className={`filter-chip ${historyFilter === "referral" ? "is-active" : ""}`}
                      aria-pressed={historyFilter === "referral"}
                      onClick={() => setHistoryFilter("referral")}
                    >
                      Referral ({historyCounts.referral})
                    </button>
                    <button
                      type="button"
                      className={`filter-chip ${historyFilter === "correction" ? "is-active" : ""}`}
                      aria-pressed={historyFilter === "correction"}
                      onClick={() => setHistoryFilter("correction")}
                    >
                      Correction ({historyCounts.correction})
                    </button>
                    {historyCounts.priority > 0 ? (
                      <button type="button" className={`filter-chip ${historyFilter === "priority" ? "is-active" : ""}`}
                        aria-pressed={historyFilter === "priority"} onClick={() => setHistoryFilter("priority")}>
                        Priority ({historyCounts.priority})
                      </button>
                    ) : null}
                    {historyCounts.detail_request > 0 ? (
                      <button
                        type="button"
                        className={`filter-chip ${historyFilter === "detail_request" ? "is-active" : ""}`}
                        aria-pressed={historyFilter === "detail_request"}
                        onClick={() => setHistoryFilter("detail_request")}
                      >
                        Details ({historyCounts.detail_request})
                      </button>
                    ) : null}
                    {historyCounts.farmer_link > 0 ? (
                      <button
                        type="button"
                        className={`filter-chip ${historyFilter === "farmer_link" ? "is-active" : ""}`}
                        aria-pressed={historyFilter === "farmer_link"}
                        onClick={() => setHistoryFilter("farmer_link")}
                      >
                        Farmer account link ({historyCounts.farmer_link})
                      </button>
                    ) : null}
                    {report.aerialAnalyses !== undefined || historyCounts.aerial > 0 ? (
                      <button
                        type="button"
                        className={`filter-chip ${historyFilter === "aerial" ? "is-active" : ""}`}
                        aria-pressed={historyFilter === "aerial"}
                        onClick={() => setHistoryFilter("aerial")}
                      >
                        Aerial ({historyCounts.aerial})
                      </button>
                    ) : null}
                  </div>

                  {!caseHistoryAvailable ? (
                    <p className="timeline-empty">
                      Case history is not available for this older record.
                    </p>
                  ) : visibleHistory.length > 0 ? (
                    <ol className="timeline-list">
                      {visibleHistory.slice(historyPage * 4, historyPage * 4 + 4).map((entry) => (
                        <li key={entry.id} className={`timeline-item timeline-item--${entry.type}`}>
                          <div className="timeline-item__header">
                            <span className="timeline-item__badge">{entry.typeLabel}</span>
                            <span className="timeline-item__actor">{entry.actor}</span>
                            <time className="timeline-item__time" dateTime={entry.timestamp}>
                              {formatDateTime(entry.timestamp)}
                            </time>
                          </div>
                          <Button type="button" variant="quiet" aria-label={`View ${entry.typeLabel} details from ${entry.actor} on ${formatDateTime(entry.timestamp)}`} onClick={() => setHistoryEntry(entry)}>View details</Button>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="timeline-empty">
                      {historyFilter === "all"
                        ? "No prior review events recorded."
                        : `No prior ${historyFilter.replaceAll("_", " ")} events recorded.`}
                    </p>
                  )}
                  {historyPageCount > 1 ? <nav aria-label="Case history pages" className="history-pager">
                    <Button type="button" variant="secondary" disabled={historyPage === 0} onClick={() => setHistoryPageState({ filter: historyFilter, page: historyPage - 1 })}>Previous</Button>
                    <span>Page {historyPage + 1} of {historyPageCount}</span>
                    <Button type="button" variant="secondary" disabled={historyPage === historyPageCount - 1} onClick={() => setHistoryPageState({ filter: historyFilter, page: historyPage + 1 })}>Next</Button>
                  </nav> : null}
                </section>
  );
  const visitsPanel = (<>
                {report.fieldValidationAssignment?.completion && !report.fieldValidationRounds?.length ? (
                  <section
                    className="review-card field-validation-evidence-card"
                    aria-labelledby="field-validation-evidence-heading"
                  >
                    <div className="section-heading">
                      <div>
                        <span className="summary-tag">Field validation</span>
                        <h2 id="field-validation-evidence-heading">Completed field validation</h2>
                      </div>
                      <ClipboardList aria-hidden="true" />
                    </div>
                    <p className="authority-classification-help">
                      This submitted field evidence is read-only here and does not verify or close the case.
                    </p>
                    <div className="field-validation-action-evidence" aria-label="Action Taken evidence">
                      <p className="field-validation-action-evidence__title">Action Taken evidence</p>
                      <DetailField label="Action taken">
                        {report.fieldValidationAssignment.completion.actionTaken}
                      </DetailField>
                    </div>
                    <BeforeAfterPanels report={report} completion={report.fieldValidationAssignment.completion} />
                  </section>
                ) : null}

        <FollowUpRoundsHistory report={report} locked={reviewLocked} />

  </>);
  const evidenceTabs: EvidenceTab[] = [
    { id: "photo", label: "Evidence", icon: <ImageIcon aria-hidden="true" />, count: report.imageStatus === "available" ? 1 : 0, panel: photoPanel },
    { id: "details", label: "Details & Planter", icon: <ClipboardList aria-hidden="true" />, count: 0, panel: detailsPanel },
    ...((report.fieldValidationRounds?.length || report.fieldValidationAssignment?.completion) ? [{ id: "visits", label: "Visits", icon: <ClipboardList aria-hidden="true" />, count: report.fieldValidationRounds?.length ?? 1, panel: visitsPanel }] : []),
    ...(report.aerialAnalyses !== undefined
      ? [{
          id: "aerial",
          label: "Aerial",
          icon: <Drone aria-hidden="true" />,
          count: aerialCount,
          panel: <AerialCheckCard key={report.uuid} report={report} locked={reviewLocked} />,
        }]
      : []),
    { id: "boundary", label: "Field map", icon: <MapIcon aria-hidden="true" />, count: boundaryCount, panel: boundaryPanel },
    { id: "history", label: "History", icon: <History aria-hidden="true" />, count: visibleHistoryEntries.length, panel: historyPanel },
  ];

  const attentionItems: CaseAttentionItem[] = [];
  if (reviewLocked) {
    attentionItems.push({
      id: "lock",
      chip: "Read-only",
      content: (
        <div className="detail-refresh-warning" role="status" data-testid="review-claim-banner">
          <span>
            {claimHolder?.claimedBy
              ? `Being reviewed by ${claimHolder.claimedBy.name}${claimHolder.claimedAt ? ` since ${formatClockTime(claimHolder.claimedAt)}` : ""}. This case is read-only until they finish.`
              : "Another reviewer is reviewing this case. It is read-only until they finish."}
          </span>
          {isAdmin ? (
            <Button type="button" variant="secondary" onClick={() => void reviewClaim.takeOver()}>
              Take over
            </Button>
          ) : null}
        </div>
      ),
    });
  }
  if (reportQuery.isRefetchError) {
    attentionItems.push({
      id: "refresh-error",
      chip: "Refresh failed",
      content: (
        <div className="detail-refresh-warning" role="alert">
          <span>{detailRefreshMessage}</span>
          <Button type="button" variant="secondary" onClick={() => reportQuery.refetch()}>
            Retry report refresh
          </Button>
        </div>
      ),
    });
  }
  if (openCaseMutation.isError) {
    attentionItems.push({
      id: "open-error",
      chip: "Status not recorded",
      content: (
        <div className="detail-refresh-warning" role="alert">
          <span>
            This case is open, but its first-review status was not recorded. Evidence stays readable.
          </span>
          <Button
            type="button"
            variant="secondary"
            disabled={openCaseMutation.isPending}
            onClick={() => {
              // The stamp is idempotent server-side; retrying never duplicates it.
              openCaseMutation.reset();
              openCase();
            }}
          >
            Retry status update
          </Button>
        </div>
      ),
    });
  }
  if (report.priorityMark) {
    const { actor, markedAt, reason } = report.priorityMark;
    attentionItems.push({
      id: "priority",
      chip: "Priority",
      summary: reason,
      content: <div><strong>{actor} · {formatDateTime(markedAt)}</strong><p>{reason}</p></div>,
    });
  }
  if (!reviewLocked && report.reviewHandoff) {
    attentionItems.push({
      id: "handoff",
      chip: "Handoff note",
      summary: `${report.reviewHandoff.by?.name ?? "A reviewer"} stepped away at ${formatClockTime(report.reviewHandoff.at)}.`,
      content: (
        <div className="detail-refresh-warning" role="status" data-testid="review-handoff-banner">
          <span>
            {`${report.reviewHandoff.by?.name ?? "A reviewer"} stepped away at ${formatClockTime(report.reviewHandoff.at)}${report.reviewHandoff.note ? `: ${report.reviewHandoff.note}` : "."}`}
          </span>
        </div>
      ),
    });
  }
  if (duplicateLinked && report.canonicalLinkage) {
    attentionItems.push({
      id: "duplicate",
      chip: "Marked duplicate",
      inline: true,
      content: (
        <DuplicateLinkedBanner
          reportId={report.uuid}
          reviewVersion={report.reviewVersion}
          linkage={report.canonicalLinkage}
          blockedMessage={report.canonicalLinkage.linkBlockedReason === "closed" && !reviewLocked ? null : duplicateBlockedMessage}
          onRemoved={() => setSaveNotice(`${report.referenceCode} - Duplicate link removed. The submitted record remains preserved.`)}
        />
      ),
    });
  } else if (possibleMatches.length > 0) {
    attentionItems.push({
      id: "duplicate",
      chip: `${possibleMatches.length} possible ${possibleMatches.length === 1 ? "duplicate" : "duplicates"}`,
      onClick: () => setDuplicateModalOpen(true),
      content: null,
    });
  }
  if (report.canonicalLinkage?.linkedDuplicates?.length) {
    attentionItems.push({
      id: "linked-duplicates",
      chip: `${report.canonicalLinkage.linkedDuplicates.length} linked ${report.canonicalLinkage.linkedDuplicates.length === 1 ? "duplicate" : "duplicates"}`,
      content: <LinkedDuplicatesPanel items={report.canonicalLinkage.linkedDuplicates} onRemoved={() => void reportQuery.refetch()} />,
    });
  }
  if (cautions.length > 0) {
    attentionItems.push({
      id: "cautions",
      chip: `${cautions.length} ${cautions.length === 1 ? "caution" : "cautions"}`,
      summary: cautionSummary,
      content: (
        <div className="review-status-chips">
          <p className="review-caution-line" title={cautionSummary} role="status">
            {cautionSummary}
          </p>
          <details className="review-caution-guidance">
            <summary>Review guidance</summary>
            <ul>
              {cautions.map(({ label, guidance }) => (
                <li key={label}>{guidance}</li>
              ))}
            </ul>
          </details>
        </div>
      ),
    });
  }

  return (
    <PageContent className="case-review-workspace">
      <header className="case-bar">
        <div className="case-bar__row">
          <BackLink
            className="back-link case-bar__back"
            preferred={queueContext ? { to: queueContext.returnTo, label: returnLinkLabel(queueContext.returnTo).replace(/^Back to /, "") } : null}
            fallback={{ to: routes.reports, label: "Cases" }}
          />
          <h1>{report.referenceCode}</h1>
          <div className="case-bar__status">
            <QueueStatusCell row={report} showIcon />
          </div>
          <div className="case-bar__actions">
            {queueContext && nextCaseId ? (
              <Link className="case-bar__next" to={routes.reportDetail(nextCaseId)} state={{ reviewQueue: {
                returnTo: queueContext.returnTo, filters: queueContext.filters, remainingIds: queueLeft.slice(1),
                reviewedIds: queueContext.reviewedIds,
                ...(Number.isSafeInteger(queueContext.loadedPosition) && queueContext.loadedPosition! > 0
                  ? { loadedPosition: queueContext.loadedPosition! + queueContext.remainingIds.indexOf(nextCaseId) + 1 } : {}),
                ...(queueContext.snapshotOnly ? { snapshotOnly: true } : {}),
                ...(queueContext.snapshotTruncated ? { snapshotTruncated: true } : {}),
              } }}>Next case <span aria-hidden="true">→</span></Link>
            ) : null}
            {awaitingDecision ? <span className="case-bar__jump"><NeedsDecisionBanner targetId="review-decision" compact /></span> : null}
            {workflowStatus !== "resolved" ? <Button type="button" variant="secondary" onClick={() => setTourOpen(true)}>? Guide</Button> : null}
            <PriorityAction report={report} locked={reviewLocked || Boolean(claimHolder)} refresh={() => reportQuery.refetch()}
              onSaved={(from, to) => decisionRef.current?.prioritySaved(from, to)} />
            <CaseMoreMenu
              items={[
                ...(workflowStatus !== "resolved" ? [{ key: "guide", label: "Quick tour", onSelect: () => setTourOpen(true) }] : []),
                ...(!reviewLocked
                  ? [{ key: "handoff", label: "Withdraw", onSelect: () => setHandoffOpen(true), icon: <LogOut aria-hidden="true" /> }]
                  : []),
                { key: "print", label: "Print case summary", href: caseSummaryUrl, external: true, icon: <Printer aria-hidden="true" /> },
                { key: "download", label: "Download case summary", href: `${caseSummaryUrl}?download=1`, icon: <Download aria-hidden="true" /> },
                ...(!reviewLocked
                  ? [{ key: "correct", label: "Correct case information", onSelect: openMetadataCorrectionModal, icon: <PencilLine aria-hidden="true" /> }]
                  : []),
              ]}
            />
          </div>
        </div>
        <p className="case-bar__meta">
          <span>{humanLocationFor(report)}</span>
          <span>Reported by {report.submittedByName}</span>
          {report.observedAt ? <span>Seen {formatDateTime(report.observedAt)}</span> : null}
          {queueContext ? (
            <span>
              {Number.isSafeInteger(queueContext.loadedPosition) && queueContext.loadedPosition! > 0
                ? `Case ${queueContext.loadedPosition} in this list · ` : null}
              {queueLeft.length > 0 ? `${queueLeft.length} more after this one` : "Last one in this list"}
            </span>
          ) : null}
        </p>
        {!reviewLocked ? (
          <ReviewHandoffPanel
            open={handoffOpen}
            onClose={() => setHandoffOpen(false)}
            onRelease={async (note) => {
              // Ask about unsaved work first: releasing is not undone by "Stay".
              if (!(await confirmLeave())) return;
              await reviewClaim.release(note);
              navigate(queueContext?.returnTo ?? routes.reports);
            }}
          />
        ) : null}
      </header>
      <CaseAttentionStrip items={attentionItems} />
      {workflowStatus === "resolved" ? (
        <ResolvedCaseSummary
          report={report}
          reopenDisabled={!online || reviewLocked || reopening}
          reopenError={reopenError}
          onReopen={async () => {
            setReopening(true);
            setReopenError(null);
            const outcome = await decisionRef.current?.reopen();
            setReopening(false);
            if (outcome?.saved) setSaveNotice(`${report.referenceCode} - ${outcome.message}`);
            else if (outcome) setReopenError(outcome.message);
          }}
        />
      ) : null}

      {/* 4. Reading order: photo, Possible Condition, field report, office decision, history */}
      <div className="review-single-column">
        <EvidenceTabs key={`evidence-${report.uuid}`} label="Case evidence" tabs={evidenceTabs} initialTab={report.followUpCycle?.followUpReceived || (!report.fieldValidationRounds?.length && report.fieldValidationAssignment?.completion) ? "visits" : undefined} />


        <ReviewDecisionForm
          ref={decisionRef}
          key={report.uuid}
          report={report}
          locked={reviewLocked}
          onRefresh={() => reportQuery.refetch()}
          onMarkDuplicate={duplicateLinked ? undefined : () => setDuplicateModalOpen(true)}
          duplicateMatchCount={possibleMatches.length}
          duplicateBlockedMessage={duplicateBlockedMessage}
        />

      </div>

      <Modal title="History details" open={historyEntry !== null} onClose={() => setHistoryEntry(null)}>
        {historyEntry ? <dl className="timeline-item__details">
          {historyEntry.fields.map((field) => <DetailField label={field.label} key={field.label}>{field.value}</DetailField>)}
          {historyEntry.notes ? <DetailField label="Notes"><ClampedText text={historyEntry.notes} /></DetailField> : null}
        </dl> : null}
      </Modal>
      <Modal title="Submitted photo" open={photoOpen} onClose={() => setPhotoOpen(false)}>
        {report.imageUrl ? <img className="case-photo-lightbox" src={report.imageUrl} alt={`Submitted sugarcane photo for ${report.referenceCode}`} /> : null}
      </Modal>
      {tourOpen && viewer && workflowStatus !== "resolved" && !reportQuery.isError && !reportQuery.isRefetchError && !reviewMutation.isError && !openCaseMutation.isError && !duplicateModalOpen && !handoffOpen && !metadataCorrectionModalOpen && !askReporterOpen && !photoOpen && !historyEntry ? (
        <CaseReviewTour onClose={() => { markCaseReviewTourSeen(viewer.uuid); setTourOpen(false); }} />
      ) : null}
      {askReporterOpen ? (
        <AskReporterModal
          report={report}
          open
          onClose={() => setAskReporterOpen(false)}
          onRefresh={() => void reportQuery.refetch()}
          onSent={() => {
            setAskReporterOpen(false);
            setSaveNotice(`${report.referenceCode} - Details requested from ${report.submittedByName}.`);
          }}
        />
      ) : null}

      <DuplicateCompareModal
        open={duplicateModalOpen}
        onClose={() => setDuplicateModalOpen(false)}
        report={report}
        matches={possibleMatches}
        dismissedMatches={possibleMatchesQuery.data?.dismissed ?? []}
        matchesPending={possibleMatchesQuery.isPending}
        matchesError={possibleMatchesQuery.isError}
        initialMatchUuid={possibleMatches[0]?.uuid ?? null}
        blockedMessage={duplicateBlockedMessage}
        onRefresh={() => { void reportQuery.refetch(); void possibleMatchesQuery.refetch(); }}
        onLinked={({ referenceCode, closed, duplicateReference }) => {
          setDuplicateModalOpen(false);
          void reportQuery.refetch();
          setSaveNotice(
            `${duplicateReference} - Marked as a duplicate${referenceCode ? ` of ${referenceCode}` : ""}${closed ? " and closed" : ""}. The submitted record remains preserved.`,
          );
        }}
      />

      {/* Modal 5: Metadata Correction (F6) */}
      <Modal
        id="metadata-correction-modal"
        title="Correct case information"
        description="Corrections preserve the submitted value, corrected value, actor, timestamp, and reason. Submitted AI and observation evidence cannot be edited here."
        open={metadataCorrectionModalOpen}
        onClose={closeMetadataCorrectionModal}
        disabled={reviewMutation.isPending}
        isDirty={metadataCorrectionDirty}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={reviewMutation.isPending}
              onClick={closeMetadataCorrectionModal}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={reviewMutation.isPending || metadataStale}
              onClick={saveMetadataCorrection}
            >
              {reviewMutation.isPending ? "Saving correction..." : "Save correction"}
            </Button>
          </>
        }
      >
        <div className="metadata-correction">
          {metadataStale ? (
            <div className="review-conflict" role="alert" data-state="stale">
              <p>This report changed after you opened this pop-up. Fields you did not edit now show the latest values.</p>
              <Button
                type="button"
                variant="secondary"
                onClick={adoptLatestMetadata}
              >
                Review latest values
              </Button>
            </div>
          ) : null}
          <p className="authority-classification-help">
            Corrections preserve the submitted value, corrected value, actor, timestamp, and reason. Submitted AI and observation evidence cannot be edited here.
          </p>
          <div className="metadata-correction-grid">
            <BarangayPicker
              value={metadataDraft?.barangay ?? ""}
              allLabel="Choose a barangay"
              onChange={(barangay) => updateMetadataDraft("barangay", barangay)}
            />
            <label className="select-filter" htmlFor="correction-farmer">
              <span>Planter or farm reference</span>
              <input
                id="correction-farmer"
                value={metadataDraft?.farmerOrFarmOwnerName ?? ""}
                onChange={(event) => updateMetadataDraft("farmerOrFarmOwnerName", event.target.value)}
              />
            </label>
            <label className="select-filter" htmlFor="correction-province">
              <span>Province</span>
              <input
                id="correction-province"
                value={metadataDraft?.province ?? ""}
                onChange={(event) => updateMetadataDraft("province", event.target.value)}
              />
            </label>
            <label className="select-filter" htmlFor="correction-municipality">
              <span>Municipality</span>
              <input
                id="correction-municipality"
                value={metadataDraft?.municipality ?? ""}
                onChange={(event) => updateMetadataDraft("municipality", event.target.value)}
              />
            </label>
            <label className="select-filter" htmlFor="correction-plot-area-status">
              <span>Total plot area status</span>
              <select
                id="correction-plot-area-status"
                value={metadataDraft?.plotAreaMeasurement ?? "not_measured"}
                onChange={(event) => updateMetadataDraft("plotAreaMeasurement", event.target.value)}
              >
                <option value="measured">Measured</option>
                <option value="not_measured">Not measured</option>
              </select>
            </label>
            <label className="select-filter" htmlFor="correction-plot-area">
              <span>Total plot area (ha)</span>
              <input
                id="correction-plot-area"
                type="number"
                min="0.0001"
                step="0.0001"
                placeholder="Not measured"
                value={metadataDraft?.plotAreaHectares ?? ""}
                onChange={(event) => updateMetadataDraft("plotAreaHectares", event.target.value)}
              />
            </label>
            <label className="select-filter" htmlFor="correction-area-status">
              <span>Affected ground area status</span>
              <select
                id="correction-area-status"
                value={metadataDraft?.affectedAreaMeasurement ?? "not_measured"}
                onChange={(event) => updateMetadataDraft("affectedAreaMeasurement", event.target.value)}
              >
                <option value="measured">Measured</option>
                <option value="not_measured">Not measured</option>
              </select>
            </label>
            <label className="select-filter" htmlFor="correction-area">
              <span>Affected ground area (ha)</span>
              <input
                id="correction-area"
                type="number"
                min="0"
                step="0.0001"
                placeholder="Not measured (0 = none found)"
                value={metadataDraft?.affectedAreaHectares ?? ""}
                onChange={(event) => updateMetadataDraft("affectedAreaHectares", event.target.value)}
              />
            </label>
            <label className="select-filter" htmlFor="correction-portion-status">
              <span>Affected portion status</span>
              <select
                id="correction-portion-status"
                value={metadataDraft?.affectedPortionMeasurement ?? "not_measured"}
                onChange={(event) => updateMetadataDraft("affectedPortionMeasurement", event.target.value)}
              >
                <option value="measured">Measured</option>
                <option value="not_measured">Not measured</option>
              </select>
            </label>
            <label className="select-filter" htmlFor="correction-portion">
              <span>Affected portion (%)</span>
              <input
                id="correction-portion"
                type="number"
                min="0"
                max="100"
                step="0.01"
                placeholder="Not measured (0 = none found)"
                value={metadataDraft?.affectedPortionPercent ?? ""}
                onChange={(event) => updateMetadataDraft("affectedPortionPercent", event.target.value)}
              />
            </label>
          </div>
          {correctionSubmitted && correctionError ? (
            <p id="correction-reason-error" className="form-error" role="alert">
              {correctionError}
            </p>
          ) : null}
          <TextArea
            id="correction-reason"
            label="Correction reason"
            hint="Required when an operational value changes."
            rows={3}
            maxLength={1000}
            value={correctionReason}
            aria-describedby={
              correctionSubmitted && correctionError
                ? "correction-reason-error"
                : undefined
            }
            onChange={(event) => {
              setCorrectionReason(event.target.value);
              setCorrectionSubmitted(false);
              reviewMutation.reset();
            }}
            placeholder="Explain the source of the correction..."
          />
          {report.metadataCorrectionAudits?.length ? (
            <div className="metadata-audit-history">
              <strong>Correction history</strong>
              <ol>
                {report.metadataCorrectionAudits.map((audit) => (
                  <li key={audit.id}>
                    <span>
                      {correctionFieldLabel(audit.field)}: {String(audit.originalValue ?? "Not provided")} to {String(audit.correctedValue ?? "Not provided")}
                    </span>
                    <small>
                      {audit.actorName} on {formatDateTime(audit.createdAt)} - {audit.reason}
                    </small>
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            <p className="authority-classification-help">No case information corrections recorded.</p>
          )}
          {renderReviewMutationErrors()}
        </div>
      </Modal>
      {saveNotice ? (
        <Toast message={saveNotice} onDismiss={() => setSaveNotice(null)} />
      ) : null}
    </PageContent>
  );
}


