import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { CircleCheckBig, GitBranch, HandHelping, MapPinned, type LucideIcon } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router";
import { ZodError } from "zod";
import { ApiError } from "../../api/ApiError";
import { routes } from "../../app/routes";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { SelectFilter, TextArea } from "../ui/FormControls";
import { useUnsavedWorkGuard } from "../ui/unsavedWorkContext";
import { openDetailRequest } from "../../domain/detailRequests";
import { describeLeadHours as describeLead, followUpDateError, followUpDatePresets, manilaDatePlusDays } from "../../domain/followUp";
import { manilaDateAt } from "../../domain/reportingTime";
import { formatCalendarDate } from "../../lib/formatters";
import { activeAuthorityClassifiedConditions, authorityClassifiedConditionLabels, caseStateLabels, isLegacyAuthorityClassifiedCondition, predictedDiseaseLabel, verificationOutcomeLabels } from "../../domain/report.metadata";
import type { AuthorityClassifiedCondition, DiseaseReport, VerificationOutcome } from "../../domain/report.types";
import type { ReportReviewInput } from "../../domain/review.types";
import { legacyLifecycleForReviewStatus } from "../../data/api/mappers/lifecycle.mapper";
import { useFieldReporters } from "../../hooks/useFieldReporters";
import { useAdvisories, useUpdateReportReview } from "../../hooks/useReports";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";
import { reportsRepository } from "../../services/reports.service";
import { AdvisoryPicker } from "./AdvisoryPicker";
import { ReviewConflictPanel } from "./ReviewConflictPanel";
import {
  allConflictChoices,
  FOLLOW_UP_DRAFT,
  conflictFields,
  draftReviewSnapshot,
  parseActionToken,
  savedReviewSnapshot,
  type ConflictChoices,
  type ConflictSnapshot,
} from "./reviewConflict";
import { returnLinkLabel, reviewQueueContext } from "./reviewQueueContext";

type NextAction = "field" | "support" | "close";

/** What a reopen asked for from outside the form came to; null while another save is still running. */
export type ReopenOutcome = { saved: boolean; message: string } | null;
export type ReviewDecisionHandle = {
  reopen: () => Promise<ReopenOutcome>;
  prioritySaved: (from: number, to: number) => void;
};

const reopenFailed = "The case could not be reopened. Nothing was saved.";
const reopenStale = "This case changed since you opened it. Nothing was saved. Reload the page, then reopen it.";

/** A finished round's date is history, not a default for the next one. */
const nextRoundDate = (source: DiseaseReport, date: string) => (source.lifecycle?.fieldValidationState === "completed" ? "" : date);
/** The answers a form starts from, compared to tell whether clearing the action leaves any unsaved work. */
const startingAnswers = (...answers: [classification: string, verification: string, support: string, advisoryUuid: string, inspectorUuid: string, targetDate: string]) => JSON.stringify(answers);
type DecisionStep = "action" | "details" | "review";
const decisionSteps: { value: DecisionStep; label: string }[] = [
  { value: "action", label: "Choose" },
  { value: "details", label: "Details" },
  { value: "review", label: "Confirm" },
];

function DecisionStepper({ step }: { step: DecisionStep }) {
  const current = decisionSteps.findIndex((item) => item.value === step);
  return <ol className="review-stepper" aria-label="Decision steps">
    {decisionSteps.map((item, index) => <li key={item.value} aria-current={index === current ? "step" : undefined}
      className={`review-stepper__step${index < current ? " is-done" : ""}${index === current ? " is-current" : ""}`}>
      <span className="review-stepper__num" aria-hidden="true">{index + 1}</span>{item.label}
      <span className="sr-only">{index < current ? " done" : index === current ? " current" : ""}</span>
    </li>)}
  </ol>;
}

const actions: { value: NextAction; label: string; consequence: string; icon: LucideIcon }[] = [
  { value: "field", icon: MapPinned, label: "Send someone", consequence: "Case stays open until the visit is done." },
  { value: "support", icon: HandHelping, label: "Provide Advisory or Assistance", consequence: "The reporter receives the advice you choose." },
  { value: "close", icon: CircleCheckBig, label: "No Further Action", consequence: "The case is closed." },
];

export function ReviewDecisionForm({ ref, report, onRefresh, locked = false, onMarkDuplicate, duplicateMatchCount = 0, duplicateBlockedMessage = null }: {
  ref?: Ref<ReviewDecisionHandle>;
  report: DiseaseReport;
  /** Another reviewer holds the case: keep the form visible but inert. */
  locked?: boolean;
  /** Opens the duplicate comparison. The card is not a review choice and never joins the saved decision. */
  onMarkDuplicate?: () => void;
  /** Nearby matches found for this case; shown as a chip on the duplicate card. */
  duplicateMatchCount?: number;
  /** Why linking is unavailable right now; disables the duplicate card. */
  duplicateBlockedMessage?: string | null;
  onRefresh: () => Promise<{ data?: DiseaseReport | null; isError?: boolean }> | void;
}) {
  const [reconciledReport, setReconciledReport] = useState<DiseaseReport | null>(null);
  const [conflictLatest, setConflictLatest] = useState<DiseaseReport | null>(null);
  const effectiveReport = [report, reconciledReport, conflictLatest].reduce<DiseaseReport>((newest, candidate) => (
    candidate && (candidate.reviewVersion ?? -1) > (newest.reviewVersion ?? -1) ? candidate : newest
  ), report);
  const lifecycle = effectiveReport.lifecycle ?? legacyLifecycleForReviewStatus(effectiveReport.reviewStatus);
  const mutation = useUpdateReportReview(report.uuid);
  const advisories = useAdvisories();
  const inspectors = useFieldReporters();
  const location = useLocation();
  const navigate = useNavigate();
  const context = reviewQueueContext(location.state);
  const returnTo = context?.returnTo ?? routes.reports;
  // Hold the version that the draft was based on, even if a background refetch arrives.
  const [expectedVersion, setExpectedVersion] = useState(report.reviewVersion);
  const [classification, setClassification] = useState<AuthorityClassifiedCondition | null>(report.authorityClassifiedCondition ?? null);
  const [verification, setVerification] = useState<VerificationOutcome>(lifecycle.verificationOutcome);
  const [action, setAction] = useState<NextAction | null>(() => (
    (location.state as { preselectAction?: unknown } | null)?.preselectAction === "field"
      && lifecycle.fieldValidationState !== "completed" ? "field" : null));
  const [support, setSupport] = useState<"advisory" | "technical">("advisory");
  // Revisiting a case keeps the advisory it already carries.
  const [advisoryUuid, setAdvisoryUuid] = useState(report.advisory?.uuid ?? "");
  const [advisoryOpen, setAdvisoryOpen] = useState(false);
  const [previousNoteOpen, setPreviousNoteOpen] = useState(false);
  // Set when the server refuses the pick because someone removed it from the office library.
  const [advisoryUnavailable, setAdvisoryUnavailable] = useState<string | null>(null);
  const [inspectorUuid, setInspectorUuid] = useState(report.fieldValidationAssignment?.assignee.uuid ?? "");
  const [targetDate, setTargetDate] = useState(nextRoundDate(report, report.fieldValidationAssignment?.targetVisitDate ?? ""));
  // Always start a new review with blank notes so prior notes are never silently resubmitted.
  const [notes, setNotes] = useState("");
  // Blank notes never clear the saved note; clearing is its own explicit opt-in.
  const [clearNotes, setClearNotes] = useState(false);
  const [reopenError, setReopenError] = useState<string | null>(null);
  // Follow-up visit: hidden until the reviewer asks for it, saved atomically with the advisory.
  const [followUpOn, setFollowUpOn] = useState(false);
  const [followUpOpen, setFollowUpOpen] = useState(false);
  const [followUpInspectorUuid, setFollowUpInspectorUuid] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [closedConfirmed, setClosedConfirmed] = useState(false);
  const [reopenConfirmed, setReopenConfirmed] = useState(false);
  const [failedMessages, setFailedMessages] = useState<string[]>([]);
  // Arriving from To do with "Send someone" already chosen skips straight to its details.
  const [step, setStep] = useState<DecisionStep>(() => (action === "field" ? "details" : "action"));
  const [dirty, setDirty] = useState(false);
  const openedWith = useRef(startingAnswers(classification ?? "", verification, support, advisoryUuid, inspectorUuid, targetDate));
  const [saved, setSaved] = useState(false);
  const [receipt, setReceipt] = useState("");
  const [stale, setStale] = useState(false);
  const [nextPending, setNextPending] = useState(false);
  const [nextMessage, setNextMessage] = useState("");
  const [conflictChoices, setConflictChoices] = useState<ConflictChoices>(allConflictChoices);
  const [conflictLoading, setConflictLoading] = useState(false);
  const [conflictError, setConflictError] = useState<string | null>(null);
  const online = useOnlineStatus();
  const lastSelfWriteVersion = useRef<number | undefined>(undefined);
  // Online-only writes: a draft is never queued for replay after an outage.
  const [offlineResumed, setOfflineResumed] = useState(false);
  const wasOffline = useRef(!online);
  useEffect(() => {
    const handleOffline = () => {
      wasOffline.current = true;
      setOfflineResumed(false);
    };
    const handleOnline = () => {
      if (wasOffline.current) setOfflineResumed(true);
      wasOffline.current = false;
    };
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);
  const saving = useRef(false);
  const currentClosed = lifecycle.caseState === "closed";
  const activeValidation = lifecycle.fieldValidationState === "assigned" || lifecycle.fieldValidationState === "in_progress";
  const completedValidation = lifecycle.fieldValidationState === "completed";
  // A finished visit leaves "Send someone" open for the next round while the case is open and none is out.
  // Without the server's own say-so (older payloads) a completed visit stays final.
  const canSendAgain = completedValidation && !activeValidation && effectiveReport.followUpCycle?.canScheduleFollowUp === true;
  const visitFinal = completedValidation && !canSendAgain;
  // After a completed visit, advice and close come first; another visit is no longer offered.
  const orderedActions = completedValidation ? [...actions.filter((item) => item.value !== "field"), ...actions.filter((item) => item.value === "field")] : actions;
  // The case may take another visit only while it is open and no round is out with an inspector.
  const followUpAvailable = !currentClosed && !activeValidation
    && (effectiveReport.followUpCycle?.canScheduleFollowUp ?? true);
  const nextRoundNumber = (effectiveReport.followUpCycle?.currentRound ?? effectiveReport.fieldValidationAssignment?.roundNumber ?? 0) + 1;
  const followUpActive = action === "support" && followUpOn && followUpAvailable;
  const eligibleInspectors = inspectors.data ?? [];
  // The original reporter is the default when they are an eligible inspector.
  const defaultFollowUpInspector = eligibleInspectors.find((item) => item.uuid === report.submitterUuid)?.uuid ?? "";
  const followUpAssigneeUuid = followUpInspectorUuid || defaultFollowUpInspector;
  const followUpAssignee = eligibleInspectors.find((item) => item.uuid === followUpAssigneeUuid);
  // The conflict comparison reads the draft itself, not whether the latest record still allows it.
  const draftFollowUp = { on: action === "support" && followUpOn, inspectorUuid: followUpAssigneeUuid, targetDate: followUpDate };
  const assignmentNeeded = action === "field" && !activeValidation && !visitFinal;
  const formRef = useRef<HTMLFormElement>(null);
  const preselected = useRef(action === "field");
  useEffect(() => {
    if (preselected.current || location.hash === "#review-decision") {
      formRef.current?.scrollIntoView?.({ block: "start" });
    }
  }, [location.hash]);
  const fieldSelected = action === "field";
  const effectiveVerification: VerificationOutcome = fieldSelected ? "not_determined" : verification;
  const resultingState = fieldSelected ? "open" : action === "close" ? "closed" : lifecycle.caseState;
  const validated = (advisories.data ?? []).filter((item) => item.status === "validated");
  const selectedAdvisory = validated.find((item) => item.uuid === advisoryUuid);
  const selectedInspector = (inspectors.data ?? []).find((item) => item.uuid === inspectorUuid)
    ?? effectiveReport.fieldValidationAssignment?.assignee;
  const assignmentReadOnly = activeValidation || visitFinal;
  const effectiveInspectorUuid = assignmentReadOnly ? effectiveReport.fieldValidationAssignment?.assignee.uuid ?? "" : inspectorUuid;
  const effectiveTargetDate = assignmentReadOnly ? effectiveReport.fieldValidationAssignment?.targetVisitDate ?? "" : targetDate;
  const displayedInspector = activeValidation ? effectiveReport.fieldValidationAssignment?.assignee.name : selectedInspector?.name;
  const displayedTargetDate = effectiveTargetDate;
  const notesErrors = [
    notes.length > 1000 ? "Review notes must be 1,000 characters or fewer." : null,
    effectiveVerification === "unable_to_verify" && !notes.trim() ? "Add a note explaining why the evidence cannot be verified." : null,
    action === "support" && support === "technical" && !notes.trim() ? "Meaningful Technical Assistance details are required." : null,
  ].filter((message): message is string => !!message);
  const fieldErrors = {
    classification: effectiveVerification === "verified" && !classification ? ["Staff-Classified Condition is required for Verified."] : [],
    action: !action ? ["Choose what should happen next."] : [],
    advisory: action === "support" && support === "advisory" && !selectedAdvisory ? ["Pick an advisory to send."] : [],
    inspector: assignmentNeeded && !inspectorUuid ? ["Select a Field Inspector before saving field validation."] : [],
    followUp: [
      ...(followUpActive && !followUpAssigneeUuid ? ["Select who will make the follow-up visit."] : []),
      ...(followUpActive && followUpDateError(followUpDate) ? [followUpDateError(followUpDate)!] : []),
    ],
    reopen: fieldSelected && currentClosed && !reopenConfirmed ? ["Reopen the case before assigning a field validation visit."] : [],
    close: action === "close" && !closedConfirmed ? ["Confirm that you want to close this case."] : [],
    notes: notesErrors,
  };
  const failingMessages = Object.values(fieldErrors).flat();
  const invalid = failingMessages.length > 0;
  // Next only moves on once the step in front of the reviewer is complete, so a
  // missing answer is named where it is, not after the last screen.
  const stepErrors: Record<DecisionStep, string[]> = {
    action: fieldErrors.action,
    details: [
      ...fieldErrors.classification, ...fieldErrors.advisory, ...fieldErrors.inspector,
      ...fieldErrors.followUp, ...fieldErrors.reopen, ...fieldErrors.notes,
    ],
    review: [],
  };
  const unresolvedMessages = failedMessages.filter((message) => failingMessages.includes(message));
  if (unresolvedMessages.length !== failedMessages.length) setFailedMessages(unresolvedMessages);
  const failed = unresolvedMessages.length > 0;
  const apiError = mutation.error instanceof ApiError ? mutation.error : null;
  const conflict = stale || apiError?.status === 409;
  const formState = saved
    ? "saved"
    : !online
      ? "offline"
      : conflict
        ? "conflict"
        : mutation.isPending
          ? "saving"
          : mutation.isError
            ? "error"
            : dirty ? "dirty" : "idle";
  const formErrorKind = formState !== "error"
    ? undefined
    : mutation.error instanceof ZodError
      ? "malformed-data"
      : apiError?.status === 429
        ? "rate-limited"
        : apiError?.status === 403
          ? "access-denied"
          : apiError?.status === 422
            ? "validation"
            : "unavailable";
  const changed = () => { setDirty(true); setSaved(false); setOfflineResumed(false); mutation.reset(); };

  const actionsRef = useRef<HTMLFieldSetElement>(null);
  // Only the pick and its confirmations are undone; the other answers stay but nothing sends without an action.
  const clearAction = () => {
    setAction(null); setClosedConfirmed(false); setReopenConfirmed(false); changed();
    // An open conflict keeps the draft held until the reviewer reconciles it.
    setDirty(conflict || notes !== "" || clearNotes || followUpOn || followUpInspectorUuid !== "" || followUpDate !== ""
      || startingAnswers(classification ?? "", verification, support, advisoryUuid, inspectorUuid, targetDate) !== openedWith.current);
    actionsRef.current?.querySelector<HTMLInputElement>('input[name="next-action"]:not(:disabled)')?.focus();
  };

  // A clean form can safely follow a sibling writer's newer version. Keep the
  // last successful write so a stale refetch cannot rewind the token and make
  // the next save conflict with this form's own earlier write.
  useEffect(() => {
    const incomingVersion = report.reviewVersion;
    if (incomingVersion === undefined || dirty) return;
    const selfWriteVersion = lastSelfWriteVersion.current;
    if (selfWriteVersion !== undefined && incomingVersion < selfWriteVersion) return;
    if (selfWriteVersion !== undefined && incomingVersion >= selfWriteVersion) {
      lastSelfWriteVersion.current = undefined;
    }
    if (expectedVersion !== undefined && incomingVersion <= expectedVersion) return;

    const saved = savedReviewSnapshot(report);
    const selection = parseActionToken(saved.action);
    // Deliberate resync: a clean draft adopts the newer server version in one pass.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReconciledReport(report);
    setClassification((saved.classification || null) as AuthorityClassifiedCondition | null);
    setVerification(saved.verification as VerificationOutcome);
    setAction(selection.action ? selection.action as NextAction : null);
    setSupport(selection.support);
    setAdvisoryUuid(selection.advisoryUuid);
    setNotes("");
    setInspectorUuid(saved.inspector);
    setTargetDate(nextRoundDate(report, saved.targetDate));
    setClosedConfirmed(false);
    setReopenConfirmed(false);
    setFailedMessages([]);
    setExpectedVersion(incomingVersion);
    openedWith.current = startingAnswers(saved.classification, saved.verification, selection.support, selection.advisoryUuid, saved.inspector, nextRoundDate(report, saved.targetDate));
  }, [dirty, expectedVersion, report]);

  useUnsavedWorkGuard(dirty);
  useEffect(() => {
    document.title = `${failed ? "Error: " : ""}CaneGuard | Case Review ${report.referenceCode}`;
  }, [failed, report.referenceCode]);
  const pendingMessage = (field: keyof typeof fieldErrors) => fieldErrors[field].find((message) => unresolvedMessages.includes(message));
  const showsError = (field: keyof typeof fieldErrors) => !!pendingMessage(field);
  const error = (field: keyof typeof fieldErrors) => {
    const message = pendingMessage(field);
    return message ? <p id={`review-error-${field}`} className="form-error" role="alert">{message}</p> : null;
  };

  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstStepRender = useRef(true);
  useEffect(() => {
    if (firstStepRender.current) { firstStepRender.current = false; return; }
    headingRef.current?.focus?.();
  }, [step]);
  const caseStateOutcome = caseStateLabels[resultingState].toLowerCase();
  const chosenAction = actions.find((item) => item.value === action);
  const actionCopy = !chosenAction ? { consequence: null, summary: "No action has been chosen" }
    : chosenAction.value === "field" && visitFinal ? {
      consequence: `You chose ${chosenAction.label}; field validation is already complete, so no new visit will be assigned and the case stays open.`,
      summary: `You chose ${chosenAction.label}; field validation is already complete, so no new visit will be assigned and the case stays open`,
    }
    : chosenAction.value === "field" ? {
      consequence: `You chose ${chosenAction.label}, so ${displayedInspector ?? "a field inspector"} checks the field${canSendAgain ? ` in Round ${nextRoundNumber}` : ""}${displayedTargetDate ? ` on ${displayedTargetDate}` : ""}. The case stays open.`,
      summary: `You chose ${chosenAction.label}, so ${displayedInspector ?? "a field inspector"} checks the field${canSendAgain ? ` in Round ${nextRoundNumber}` : ""}${displayedTargetDate ? ` on ${displayedTargetDate}` : ""} and the case stays open`,
    }
    : chosenAction.value === "close" ? {
      consequence: `You chose ${chosenAction.label}, so the case is closed.`,
      summary: `You chose ${chosenAction.label}, so the case is closed`,
    }
    : followUpActive ? {
      consequence: `${support === "technical" ? "Sends your Technical Assistance" : `Sends ${selectedAdvisory ? selectedAdvisory.code : "your advisory"}`} and dispatches Round ${nextRoundNumber} to ${followUpAssignee?.name ?? "a field inspector"}${followUpDate ? `, due ${formatCalendarDate(followUpDate)}` : ""}. The case stays open and returns to Needs Review when they report back.`,
      summary: `You chose ${chosenAction.label}, sending ${support === "technical" ? "Technical Assistance" : selectedAdvisory ? selectedAdvisory.code : "advisory guidance"} and dispatching Round ${nextRoundNumber} to ${followUpAssignee?.name ?? "a field inspector"}${followUpDate ? ` due ${formatCalendarDate(followUpDate)}` : ""}; the case stays open`,
    }
    : support === "technical" ? {
      consequence: `You chose ${chosenAction.label} with Technical Assistance, so the case stays ${caseStateOutcome}.`,
      summary: `You chose ${chosenAction.label} with Technical Assistance, so the case stays ${caseStateOutcome}`,
    }
    : {
      consequence: `You chose ${chosenAction.label}, sending ${selectedAdvisory ? `${selectedAdvisory.code} - ${selectedAdvisory.title}` : "advisory guidance"}. The case stays ${caseStateOutcome}.`,
      summary: `You chose ${chosenAction.label}, sending ${selectedAdvisory ? `${selectedAdvisory.code} - ${selectedAdvisory.title}` : "advisory guidance"}, and the case stays ${caseStateOutcome}`,
    };
  const consequence = actionCopy.consequence;
  const summaryAction = actionCopy.summary;
  const aiConditionSummary = report.predictedDisease
    ? `the AI Possible Condition is ${predictedDiseaseLabel(report.predictedDisease).replace(/^Possible Condition:\s*/, "")}`
    : "there is no AI scan for this case";
  const summarySentence = `${summaryAction}; Staff finding: ${classification ? authorityClassifiedConditionLabels[classification] : "not classified"}, ${verificationOutcomeLabels[effectiveVerification].toLowerCase()}; ${aiConditionSummary}.`;

  const checkRows: { label: string; value: string; step: DecisionStep }[] = [
    { label: "Action", value: chosenAction?.label ?? "None chosen", step: "action" },
    ...(fieldSelected && !visitFinal ? [{
      label: "Inspector",
      value: `${displayedInspector ?? "Not selected"}${displayedTargetDate ? ` · visit by ${displayedTargetDate}` : ""}`,
      step: "details" as const,
    }] : []),
    ...(action === "support" ? [{
      label: "Advice",
      value: support === "technical" ? "Technical Assistance" : selectedAdvisory ? `${selectedAdvisory.code} - ${selectedAdvisory.title}` : "Not selected",
      step: "details" as const,
    }] : []),
    ...(followUpActive ? [{
      label: "Follow-up visit",
      value: `Round ${nextRoundNumber} · ${followUpAssignee?.name ?? "Not selected"}${followUpDate ? ` · due ${formatCalendarDate(followUpDate)}` : " · no date set"}`,
      step: "details" as const,
    }] : []),
    { label: "Condition", value: classification ? authorityClassifiedConditionLabels[classification] : "Not classified", step: "details" },
    { label: "Verification", value: verificationOutcomeLabels[effectiveVerification], step: "details" },
  ];

  const confirm = async () => {
    if (!online || saving.current || mutation.isPending || conflict || saved || expectedVersion === undefined) return;
    if (invalid) {
      setFailedMessages(failingMessages);
      const detailErrors = failingMessages.filter((message) => !fieldErrors.close.includes(message));
      if (fieldErrors.action.length) setStep("action");
      else if (detailErrors.length) setStep("details");
      return;
    }
    const input: ReportReviewInput = {
      authorityClassifiedCondition: classification,
      verificationOutcome: effectiveVerification,
      ...(notes.trim() ? { notes: notes.trim() } : clearNotes ? { clearNotes: true } : {}),
      expectedVersion,
      ...(action === "support" ? {
        actionTaken: support === "advisory" ? "advisory_provided" : "technical_assistance_provided",
        ...(support === "advisory" ? { advisoryUuid } : {}),
        ...(followUpActive ? { followUp: { assigneeUuid: followUpAssigneeUuid, targetVisitDate: followUpDate || null } } : {}),
      } : {}),
      ...(action === "close" ? { actionTaken: "no_further_action_required", caseState: "closed" } : {}),
      ...(fieldSelected ? { caseState: "open", ...(assignmentNeeded ? {
        fieldValidationState: "assigned", fieldValidationAssigneeUuid: inspectorUuid,
        fieldValidationTargetDate: targetDate || null,
      } : {}) } : {}),
    };
    saving.current = true;
    try {
      const updated = await mutation.mutateAsync(input);
      const nextVersion = updated?.reviewVersion ?? expectedVersion + 1;
      lastSelfWriteVersion.current = nextVersion;
      setExpectedVersion(nextVersion);
      const stillOpen = (context?.remainingIds ?? []).filter((id) => id !== report.uuid && !(context?.reviewedIds ?? []).includes(id)).length;
      setReceipt(`Saved: ${chosenAction?.label ?? "Decision"}. The case is now ${caseStateOutcome}.${stillOpen ? ` ${stillOpen} more loaded.` : ""}`);
      setDirty(false); setSaved(true); setFailedMessages([]); setConflictChoices(allConflictChoices);
      setConflictLatest(null); setConflictError(null);
      setFollowUpOn(false); setFollowUpInspectorUuid(""); setFollowUpDate("");
      onRefresh();
    } catch (error) {
      // Keep the draft intact; a stale draft needs an explicit version refresh.
      if (error instanceof ApiError && error.status === 409) {
        setStale(true);
        void loadLatestVersion();
      }
      // A round already out with an inspector: re-read the case so the form shows its real state.
      if (error instanceof ApiError && error.status === 422 && error.errors?.follow_up) {
        setFollowUpOn(false);
        void onRefresh();
      }
      const removed = error instanceof ApiError && error.status === 422 ? error.errors?.advisory_uuid?.[0] : undefined;
      if (removed) {
        // Another reviewer removed the advisory: drop the stale pick, reload the library, and return to the picker.
        setAdvisoryUnavailable(removed);
        setAdvisoryOpen(true);
        setAdvisoryUuid("");
        mutation.reset();
        void advisories.refetch();
        setStep("details");
      }
    }
    finally { saving.current = false; }
  };

  const latestReadInFlight = useRef(false);
  const loadLatestVersion = useCallback(async () => {
    if (latestReadInFlight.current) return;
    latestReadInFlight.current = true;
    setConflictLoading(true);
    setConflictError(null);
    try {
      const refreshed = await onRefresh();
      if (refreshed?.data && !refreshed.isError
        && (refreshed.data.reviewVersion ?? -1) >= (effectiveReport.reviewVersion ?? -1)) {
        setConflictLatest(refreshed.data);
      } else setConflictError("The latest saved version could not be loaded. Check the connection and try again.");
    } catch {
      setConflictError("The latest saved version could not be loaded. Check the connection and try again.");
    } finally {
      latestReadInFlight.current = false;
      setConflictLoading(false);
    }
  }, [effectiveReport.reviewVersion, onRefresh]);

  // Reopening is its own decision: it needs no inspector and stays available after a completed visit.
  const reopenCase = async (): Promise<ReopenOutcome> => {
    if (saving.current || mutation.isPending) return null;
    if (conflict) return { saved: false, message: reopenStale };
    if (!online || expectedVersion === undefined) return { saved: false, message: reopenFailed };
    saving.current = true;
    setReopenError(null);
    try {
      const updated = await mutation.mutateAsync({ caseState: "open", expectedVersion });
      const nextVersion = updated?.reviewVersion ?? expectedVersion + 1;
      lastSelfWriteVersion.current = nextVersion;
      setExpectedVersion(nextVersion);
      const message = "Saved: Case reopened. The case is now open.";
      setReceipt(message);
      // An unsent draft stays unsaved; only a clean form reads as confirmed.
      if (!dirty) setSaved(true);
      onRefresh();
      return { saved: true, message };
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setStale(true);
        void loadLatestVersion();
        return { saved: false, message: reopenStale };
      }
      const message = error instanceof ApiError && error.status === 423
        ? "Another reviewer is reviewing this case. Nothing was saved."
        : reopenFailed;
      setReopenError(message);
      return { saved: false, message };
    } finally { saving.current = false; }
  };

  // The Resolved banner at the top of the page reopens through this same save.
  useImperativeHandle(ref, () => ({
    reopen: reopenCase,
    // Only our own priority-only write can advance a dirty draft without reconciliation.
    prioritySaved: (from, to) => setExpectedVersion((version) => version === from ? to : version),
  }));

  useEffect(() => {
    if (!conflict || !conflictLatest || conflictLoading || conflictError) return;
    if ((effectiveReport.reviewVersion ?? -1) > (conflictLatest.reviewVersion ?? -1)) {
      void loadLatestVersion();
    }
  }, [conflict, conflictLatest, conflictError, conflictLoading, effectiveReport.reviewVersion, loadLatestVersion]);

  // A 409 starts one automatic read of the latest saved record; a failure stays
  // visible with an explicit retry instead of retrying in a loop.
  const autoCompareRequested = useRef(false);
  useEffect(() => {
    if (!conflict) {
      autoCompareRequested.current = false;
      return;
    }
    if (conflictLatest || conflictLoading || conflictError || autoCompareRequested.current) return;
    autoCompareRequested.current = true;
    void loadLatestVersion();
  }, [conflict, conflictLatest, conflictLoading, conflictError, loadLatestVersion]);

  // Reconciliation never updates only the concurrency token: every field either
  // takes the latest saved value or keeps the reviewer's own draft value.
  // Discarding a draft starts a fresh review with blank notes while showing the
  // latest saved note read-only above the input.
  const applyConflictChoices = (choices: ConflictChoices, options?: { discardDraft?: boolean }) => {
    if (!conflictLatest) return;
    if ((effectiveReport.reviewVersion ?? -1) > (conflictLatest.reviewVersion ?? -1)) {
      setConflictChoices(choices);
      void loadLatestVersion();
      return;
    }
    const saved = savedReviewSnapshot(conflictLatest);
    setReconciledReport(conflictLatest);
    const mine = draftReviewSnapshot({ classification, verification: effectiveVerification, action, support, advisoryUuid, notes, inspectorUuid: effectiveInspectorUuid, targetDate: effectiveTargetDate, followUp: draftFollowUp });
    const resolved = Object.fromEntries(
      conflictFields.map((field) => [field, choices[field] === "latest" ? saved[field] : mine[field]]),
    ) as ConflictSnapshot;
    const selection = parseActionToken(resolved.action);
    const savedSelection = parseActionToken(saved.action);
    openedWith.current = startingAnswers(saved.classification, saved.verification, savedSelection.support, savedSelection.advisoryUuid, saved.inspector, nextRoundDate(conflictLatest, saved.targetDate));
    setClassification((resolved.classification || null) as AuthorityClassifiedCondition | null);
    setVerification(resolved.verification as VerificationOutcome);
    setAction(selection.action ? selection.action as NextAction : null);
    setSupport(selection.support);
    setAdvisoryUuid(selection.advisoryUuid);
    setNotes(options?.discardDraft ? "" : resolved.notes);
    if (options?.discardDraft) setClearNotes(false);
    // Each follow-up field keeps the reviewer's draft or takes the saved value; a round already out cannot take a draft.
    if (options?.discardDraft || resolved.followUp !== FOLLOW_UP_DRAFT) setFollowUpOn(false);
    setFollowUpInspectorUuid(options?.discardDraft ? "" : resolved.followUpInspector);
    setFollowUpDate(options?.discardDraft ? "" : resolved.followUpDate);
    setInspectorUuid(resolved.inspector);
    setTargetDate(nextRoundDate(conflictLatest, resolved.targetDate));
    setExpectedVersion(conflictLatest.reviewVersion);
    lastSelfWriteVersion.current = undefined;
    setStale(false);
    setFailedMessages([]);
    setConflictChoices(allConflictChoices);
    setConflictLatest(null);
    setConflictError(null);
    mutation.reset();
    setDirty(options?.discardDraft
      ? false
      : (Object.keys(resolved) as (keyof typeof resolved)[])
        .some((field) => resolved[field] !== saved[field]));
  };

  const reviewNext = async () => {
    if (nextPending) return;
    setNextPending(true); setNextMessage("");
    const reviewedIds = [...(context?.reviewedIds ?? []), report.uuid];
    let remainingIds = (context?.remainingIds ?? []).filter((id) => !reviewedIds.includes(id));
    const fromSnapshot = remainingIds.length > 0;
    try {
      // The original snapshot survives queue invalidation/removal after saving.
      // At its end, rescan the same filtered order to handle page shifts without skipping cases.
      if (!remainingIds.length && !context?.snapshotOnly) {
        let page = 1;
        while (true) {
          const result = await reportsRepository.listReports({ ...context?.filters, page });
          remainingIds = result.reports.map((item) => item.uuid).filter((id) => !reviewedIds.includes(id));
          if (remainingIds.length || page >= result.meta.lastPage) break;
          page += 1;
        }
      }
      const next = remainingIds[0];
      if (next) navigate(routes.reportDetail(next), { state: { reviewQueue: {
        returnTo, filters: context?.filters ?? {}, remainingIds: remainingIds.slice(1), reviewedIds,
        ...(fromSnapshot && context && Number.isSafeInteger(context.loadedPosition) && context.loadedPosition! > 0
          ? { loadedPosition: context.loadedPosition! + context.remainingIds.indexOf(next) + 1 } : {}),
        ...(context?.snapshotOnly ? { snapshotOnly: true } : {}),
        ...(context?.snapshotTruncated ? { snapshotTruncated: true } : {}),
      } } });
      else setNextMessage(context?.snapshotTruncated
          ? "Review Next covers this section's loaded cases only. Return to the list and narrow the queue to reach the rest."
          : "No more cases in this queue.");
    } catch { setNextMessage("The next case could not be loaded. Try again or return to the queue."); }
    finally { setNextPending(false); }
  };

  return <form ref={formRef} id="review-decision" inert={locked || undefined} data-locked={locked || undefined} data-state={formState} data-error-kind={formErrorKind} tabIndex={-1} aria-label="Report Evidence Review" className="review-decision-flow" noValidate onSubmit={(event) => { event.preventDefault(); if (step === "review") void confirm(); }}>
    <DecisionStepper step={step} />
    <div className="review-decision-body">
    {step === "action" ? <>
    <section className="review-card" aria-labelledby="choose-action-heading">
      <h2 id="choose-action-heading" ref={headingRef} tabIndex={-1}>Choose Action</h2>
      <div className="review-actions-block">
      {action ? <button type="button" className="review-actions__clear" disabled={mutation.isPending} onClick={clearAction}>Clear selection</button> : null}
      <fieldset ref={actionsRef} className="review-actions" disabled={mutation.isPending}>
        <legend>What should happen next?</legend>
        <div className="review-actions__pills">{orderedActions.map((item) => <label key={item.value} className={`review-action-pill ${action === item.value ? "is-selected" : ""}`}>
          <input type="radio" name="next-action" value={item.value} checked={action === item.value}
            aria-labelledby={`next-action-${item.value}-label`} aria-describedby={`next-action-${item.value}-consequence`}
            disabled={item.value === "field" && (activeValidation || visitFinal)}
            onChange={() => { setAction(item.value); setClosedConfirmed(false); setReopenConfirmed(false); changed(); }} />
          <span className="review-action-pill__text"><strong id={`next-action-${item.value}-label`}><item.icon aria-hidden="true" size={16} />{item.label}</strong><small id={`next-action-${item.value}-consequence`}>{item.consequence}</small></span>
        </label>)}
        </div>
      </fieldset>
      </div>{error("action")}
      {onMarkDuplicate ? <p>Duplicate of another case? <button type="button" className="review-duplicate-action" onClick={onMarkDuplicate}><GitBranch aria-hidden="true" size={16} /> Compare &amp; link</button>{duplicateMatchCount > 0 ? ` · ${duplicateMatchCount} nearby ${duplicateMatchCount === 1 ? "match" : "matches"}` : ""}</p> : null}
      {duplicateBlockedMessage ? <p>{duplicateBlockedMessage}</p> : null}
      {currentClosed ? <div className="review-reopen">
        <Button id="reopen-case-button" type="button" variant="secondary" disabled={mutation.isPending || !online || conflict}
          onClick={() => void reopenCase()}>Reopen case</Button>
        <p>Reopens this case without sending anyone. Notes and the visit history stay as they are.</p>
        {reopenError ? <p role="alert" className="form-error">{reopenError}</p> : null}
      </div> : null}
      {consequence ? <p className="review-consequence" role="status">{consequence}</p> : null}
      <p className="review-case-state" data-testid="case-state-line">
        This case is <strong>{caseStateLabels[lifecycle.caseState]}</strong>.{" "}
        {action ? <>After you save it will be <strong>{caseStateLabels[resultingState]}</strong>.</> : "Choose what happens next."}
      </p>
    </section>
    </> : null}
    {step === "details" ? <>
    <section className="review-card" aria-labelledby="action-details-heading">
      <h2 id="action-details-heading" ref={headingRef} tabIndex={-1}>Action details</h2>
      {consequence ? <p className="review-consequence">{consequence}</p> : null}
      <fieldset className="review-conditional-fields" disabled={mutation.isPending}>
        <legend className="sr-only">Action details and notes</legend>
        {fieldSelected ? <div className="review-subform">
          {visitFinal ? <p role="status">Field validation is already complete; no new visit will be assigned.</p> : <p role="status">{canSendAgain ? `Round ${nextRoundNumber} is a new visit. ` : ""}The case stays open until the visit is done.</p>}
          {activeValidation ? <p>Field validation active — assigned to {effectiveReport.fieldValidationAssignment?.assignee.name}. Active assignments and submitted field-validation evidence are not reassigned here.</p> : visitFinal ? null : <>
            <SelectFilter label="Field Inspector assignee" value={inspectorUuid} aria-invalid={showsError("inspector")}
              aria-describedby={showsError("inspector") ? "review-error-inspector" : undefined}
              onChange={(event) => { setInspectorUuid(event.target.value); changed(); }}>
              <option value="">Select a Field Inspector</option>
              {(inspectors.data ?? []).map((item) => <option key={item.uuid} value={item.uuid}>{item.name}</option>)}
            </SelectFilter>{error("inspector")}
            <label className="select-filter"><span>Target visit date (optional)</span><input type="date" value={targetDate} onChange={(event) => { setTargetDate(event.target.value); changed(); }} /></label>
            {inspectorUuid && inspectorUuid === report.submitterUuid ? <p role="status">Same person: the original submitter is also the field validator.</p> : null}
            {inspectors.isError ? <p role="alert" className="form-error">Eligible Field Inspectors could not be loaded. <Button type="button" variant="secondary" onClick={() => inspectors.refetch()}>Retry inspectors</Button></p> : null}
          </>}
          {currentClosed ? <label className="case-confirmation"><input type="checkbox" checked={reopenConfirmed} onChange={(event) => { setReopenConfirmed(event.target.checked); changed(); }} /><span>Reopen this case</span></label> : null}{error("reopen")}
        </div> : null}
        {action === "support" ? <div className="review-subform">
          <fieldset className="review-support-types"><legend>Support type</legend>
            <label><input type="radio" name="support-type" checked={support === "advisory"} onChange={() => { setSupport("advisory"); changed(); }} /> Advisory Guidance</label>
            <label><input type="radio" name="support-type" checked={support === "technical"} onChange={() => { setSupport("technical"); changed(); }} /> Technical Assistance</label>
          </fieldset>
          {support === "advisory" ? <>
            <div className="review-advisory-summary">
              <span>{selectedAdvisory ? `${selectedAdvisory.code} - ${selectedAdvisory.title}` : "No advisory selected"}</span>
              <Button type="button" variant="secondary" onClick={() => setAdvisoryOpen(true)}>Browse advisories</Button>
            </div>
            <Modal title="Advisory library" open={advisoryOpen} onClose={() => setAdvisoryOpen(false)}>
              <AdvisoryPicker advisories={validated} value={advisoryUuid} disabled={mutation.isPending}
                loading={advisories.isPending} loadFailed={advisories.isError} onRefresh={() => advisories.refetch()}
                invalid={showsError("advisory")} describedBy={showsError("advisory") ? "review-error-advisory" : undefined}
                unavailableMessage={advisoryUnavailable}
                onChange={(uuid) => { setAdvisoryUuid(uuid); setAdvisoryUnavailable(null); changed(); }} />
            </Modal>{error("advisory")}
          </> : null}
          <p>Current case state is preserved: {caseStateLabels[lifecycle.caseState]}.</p>
          {activeValidation ? <p role="status" data-testid="follow-up-active-note">
            A follow-up visit is already with {effectiveReport.fieldValidationAssignment?.assignee.name}. Reschedule or withdraw it from the case history before scheduling another.
          </p> : followUpAvailable ? <div className="follow-up-toggle">
            <label className="case-confirmation"><input type="checkbox" checked={followUpOn} disabled={mutation.isPending}
              onChange={(event) => { setFollowUpOn(event.target.checked); changed(); }} />
              <span>Schedule a follow-up visit</span></label>
            {followUpOn ? <>
              <Button type="button" variant="secondary" onClick={() => setFollowUpOpen(true)}>Configure follow-up</Button>{error("followUp")}
              <Modal title="Follow-up visit" open={followUpOpen} onClose={() => setFollowUpOpen(false)}>
              <div id="follow-up-fields" className="follow-up-fields">
              <p className="follow-up-fields__lead">
                Round {nextRoundNumber}: the inspector relays this advice, then revisits to check it worked. The case stays open and comes back to Needs Review when they report.
                {effectiveReport.followUpCycle ? ` They are reminded ${describeLead(effectiveReport.followUpCycle.reminderLeadHours)} before the check-back date.` : ""}
              </p>
              <SelectFilter label="Follow-up inspector" value={followUpAssigneeUuid} aria-invalid={showsError("followUp") && !followUpAssigneeUuid}
                aria-describedby={showsError("followUp") ? "review-error-followUp" : undefined}
                onChange={(event) => { setFollowUpInspectorUuid(event.target.value); changed(); }}>
                <option value="">Select a Field Inspector</option>
                {eligibleInspectors.map((item) => <option key={item.uuid} value={item.uuid}>{item.name}{item.uuid === report.submitterUuid ? " (original reporter)" : ""}</option>)}
              </SelectFilter>
              {inspectors.isError ? <p role="alert" className="form-error">Eligible Field Inspectors could not be loaded. <Button type="button" variant="secondary" onClick={() => inspectors.refetch()}>Retry inspectors</Button></p> : null}
              <fieldset className="follow-up-presets"><legend>Check-back date</legend>
                <div className="follow-up-presets__buttons">
                  {followUpDatePresets.map((preset) => {
                    const value = manilaDatePlusDays(preset.days);
                    return <button key={preset.days} type="button" className="follow-up-preset" aria-pressed={followUpDate === value}
                      onClick={() => { setFollowUpDate(value); changed(); }}>{preset.label}</button>;
                  })}
                </div>
                <label className="select-filter"><span>Custom date</span>
                  <input type="date" value={followUpDate} min={manilaDateAt()}
                    aria-invalid={showsError("followUp") && Boolean(followUpDateError(followUpDate))}
                    aria-describedby={showsError("followUp") ? "review-error-followUp" : undefined}
                    onChange={(event) => { setFollowUpDate(event.target.value); changed(); }} /></label>
                <p className="follow-up-presets__hint">{followUpDate ? `Check back on ${formatCalendarDate(followUpDate)}.` : "Optional. With no date, no reminder is sent."}</p>
              </fieldset>
              </div>
              </Modal>
            </> : null}
          </div> : null}
        </div> : null}
        {action === "close" ? <div className="review-subform">
          <p>Confirming this review will close the case.</p>
        </div> : null}
        {effectiveReport.reviewNotes?.trim() ? (
          <div className="review-previous-note">
            <Button type="button" variant="secondary" onClick={() => setPreviousNoteOpen(true)}>View previous note</Button>
            <Modal title="Previous review note" open={previousNoteOpen} onClose={() => setPreviousNoteOpen(false)}>
              <div role="note" aria-label="Previous review note">
                <p>{effectiveReport.reviewNotes}</p>
                <p>Leave Review notes blank to keep this note. Earlier notes remain in case history.</p>
              </div>
            </Modal>
          </div>
        ) : null}
        <TextArea label={action === "support" && support === "technical" ? "Technical Assistance details / Review notes" : "Review notes"}
          hint="Record treatment, pesticide, medicine, technical assistance, or other action details when applicable."
          placeholder="Describe the intervention or other action used, if applicable..."
          value={notes} rows={3} maxLength={1000} aria-invalid={showsError("notes")}
          aria-describedby={showsError("notes") ? "review-error-notes" : undefined}
          onChange={(event) => { setNotes(event.target.value); changed(); }} />{error("notes")}
        <p className="review-note-count">{notes.length}/1,000</p>
        {effectiveReport.reviewNotes?.trim() && !notes.trim() ? <label className="case-confirmation"><input type="checkbox" checked={clearNotes} onChange={(event) => { setClearNotes(event.target.checked); changed(); }} /><span>Clear note</span></label> : null}
      </fieldset>
    </section>
    <fieldset className="review-card review-finding" disabled={mutation.isPending}>
      <legend>Record Finding</legend>
      <div className="review-finding__fields">
        <div><SelectFilter label="Staff-Classified Condition" value={classification ?? ""}
          aria-invalid={showsError("classification")} aria-describedby={showsError("classification") ? "review-error-classification" : undefined}
          onChange={(event) => { setClassification((event.target.value || null) as AuthorityClassifiedCondition | null); changed(); }}>
          <option value="">Not classified</option>
          {activeAuthorityClassifiedConditions.map((value) => <option key={value} value={value}>{authorityClassifiedConditionLabels[value]}</option>)}
          {isLegacyAuthorityClassifiedCondition(report.authorityClassifiedCondition) ? <option value={report.authorityClassifiedCondition!}>{authorityClassifiedConditionLabels[report.authorityClassifiedCondition!]} (legacy record; not offered for new review)</option> : null}
        </SelectFilter>{error("classification")}</div>
        <SelectFilter label="Verification Outcome" value={effectiveVerification} onChange={(event) => { setVerification(event.target.value as VerificationOutcome); changed(); }}>
          <option value="not_determined">Not Determined</option>
          <option value="verified" disabled={fieldSelected || activeValidation}>Verified</option>
          <option value="unable_to_verify" disabled={fieldSelected}>Unable to Verify</option>
        </SelectFilter>
      </div>
      <p className="authority-classification-help">Human finding; independent of the AI Possible Condition.</p>
    </fieldset>

    </> : null}
    {step === "review" ? (
    <section className="review-card decision-summary" aria-labelledby="review-summary-heading">
      <h2 id="review-summary-heading" ref={headingRef} tabIndex={-1}>Review Summary</h2>
      <p className="review-consequence">{summarySentence}</p>
      <ul className="review-check-list" aria-label="Check your answers">
        {checkRows.map((row) => <li key={row.label} className="review-check-list__row">
          <span className="review-check-list__body"><strong>{row.label}</strong> <span>{row.value}</span></span>
          <button type="button" className="review-check-list__change" disabled={mutation.isPending || saved}
            aria-label={`Change ${row.label.toLowerCase()}`} onClick={() => setStep(row.step)}>Change</button>
        </li>)}
        <li className="review-check-list__row">
          <span className="review-check-list__body">
            {notes.trim().length ? <><p className="review-notes-label">Review notes</p><blockquote className="review-consequence review-note-quote">{notes}</blockquote></> : <p className="review-notes-empty">{effectiveReport.reviewNotes?.trim() ? (clearNotes ? "Review notes: none (clears previous note)" : "Review notes: none (previous note is kept)") : "Review notes: none"}</p>}
          </span>
          <button type="button" className="review-check-list__change" disabled={mutation.isPending || saved}
            aria-label="Change review notes" onClick={() => setStep("details")}>Change</button>
        </li>
      </ul>
      {action === "close" ? <>
        {openDetailRequest(effectiveReport) ? <p className="review-consequence" data-testid="close-closes-detail-request">This also closes the open details request.</p> : null}
        <label className="case-confirmation"><input type="checkbox" checked={closedConfirmed} disabled={mutation.isPending || saved}
          aria-describedby={showsError("close") ? "review-error-close" : undefined}
          onChange={(event) => { setClosedConfirmed(event.target.checked); changed(); }} /><span>I've checked the evidence. Close this case.</span></label>{error("close")}
      </> : null}
      {!online ? (
        <div className="review-offline" role="alert">
          <p>Not saved. CaneGuard is offline, so this review cannot be confirmed. Your draft stays in this tab and is not queued to send later.</p>
        </div>
      ) : null}
      {online && offlineResumed && dirty ? (
        <div className="review-offline review-offline--resumed" role="status">
          <p>You are back online. Check the latest evidence before confirming; nothing was sent while you were offline.</p>
        </div>
      ) : null}
      {conflict ? <ReviewConflictPanel
        latest={conflictLatest}
        draft={draftReviewSnapshot({ classification, verification: effectiveVerification, action, support, advisoryUuid, notes, inspectorUuid: effectiveInspectorUuid, targetDate: effectiveTargetDate, followUp: draftFollowUp })}
        inspectorNames={Object.fromEntries((inspectors.data ?? []).map((item) => [item.uuid, item.name]))}
        advisoryNames={Object.fromEntries(validated.map((item) => [item.uuid, `${item.code} - ${item.title}`]))}
        loading={conflictLoading}
        error={conflictError}
        choices={conflictChoices}
        onChoicesChange={setConflictChoices}
        onLoadLatest={() => void loadLatestVersion()}
        onApply={applyConflictChoices}
        onReloadAll={() => applyConflictChoices({
          classification: "latest", verification: "latest", action: "latest",
          notes: "latest", inspector: "latest", targetDate: "latest",
          followUp: "latest", followUpInspector: "latest", followUpDate: "latest",
        }, { discardDraft: true })}
      /> : null}
      {apiError && !conflict ? <div role="alert" className="form-error">{apiError.status === 429 ? "Too many review attempts were received. Wait a moment before trying again." : apiError.status === 403 ? "Your account no longer has permission to review this report." : apiError.status === 423 ? "Another reviewer is reviewing this case. Nothing was saved, including the follow-up visit. Wait for them to finish or ask them to step away, then save again." : apiError.status === 422 ? Object.values(apiError.errors ?? {}).flat().join(" ") || "The server rejected this review. Check the selected action and notes before trying again." : "The review service is unavailable. No review change was confirmed."}</div> : null}
      {mutation.error instanceof ZodError ? <p role="alert" className="form-error">The server returned an unexpected response. Refresh the report before trying again.</p> : mutation.isError && !apiError ? <p role="alert" className="form-error">The review service is unavailable. No review change was confirmed.</p> : null}
      {saved ? <div className="review-save-success" role="status"><p>{report.referenceCode} — Review confirmed.</p>
        {receipt ? <p>{receipt}</p> : null}
        <Button type="button" variant="secondary" disabled={nextPending} onClick={() => void reviewNext()}>Review Next Case</Button>
        <Link to={returnTo}>{returnLinkLabel(returnTo)}</Link>
      </div> : null}
      {nextMessage ? <p role="status">{nextMessage}</p> : null}
    </section>
    ) : null}
    </div>
    <div className="review-decision-controls">
      <div className="review-step-actions">
        {step !== "action" ? <Button type="button" variant="secondary" disabled={mutation.isPending || saved} onClick={() => setStep(step === "details" ? "action" : "details")}>Back</Button> : null}
        {step === "review" ? <Button type="submit" disabled={!online || mutation.isPending || conflict || saved || expectedVersion === undefined || (action === "close" && !closedConfirmed)}>{mutation.isPending ? "Saving decision..." : "Confirm decision"}</Button>
          : <Button type="button" onClick={() => {
            const missing = stepErrors[step];
            if (missing.length > 0) { setFailedMessages(missing); return; }
            setFailedMessages([]);
            setStep(step === "action" ? "details" : "review");
          }}>Next</Button>}
      </div>
    </div>
  </form>;
}
