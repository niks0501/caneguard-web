import { Image as ImageIcon } from "lucide-react";
import { useId, useState } from "react";
import { formatDateTime } from "../../lib/formatters";
import { followUpOutcomeLabels } from "../../domain/report.metadata";
import type { DiseaseReport, FieldValidationCompletion } from "../../domain/report.types";
import { DetailField } from "../layout/Page";
import { ClampedText } from "../ui/ClampedText";
import { DiseaseBadge } from "./ReportBadges";
import { EvidenceThumbnail } from "./EvidenceThumbnail";

/**
 * Reported vs Visited, side by side. A round of a multi-round case passes its own
 * inspector, photo wording and ids so every round can show its own comparison.
 */
export function BeforeAfterPanels({ report, completion, assignee, photoAlt }: {
  report: DiseaseReport;
  completion: FieldValidationCompletion;
  /** The round's inspector; defaults to the case's current assignment. */
  assignee?: { name: string } | null;
  photoAlt?: string;
}) {
  const ids = useId();
  const assignment = report.fieldValidationAssignment;
  const inspector = assignee ?? assignment?.assignee;
  const freshUrl = completion.freshPhoto?.available ? completion.freshPhoto.roundUrl ?? completion.freshPhoto.url : null;
  const [freshFailed, setFreshFailed] = useState(false);
  const outcome = completion.followUpOutcome ? followUpOutcomeLabels[completion.followUpOutcome] : "Not provided";
  return (
    <div className="before-after">
      <section className="before-after__panel" aria-labelledby={`${ids}-reported`}>
        <h3 id={`${ids}-reported`}>Reported</h3>
        <div className="before-after__photo">
          <EvidenceThumbnail
            status={report.imageStatus}
            src={report.imageUrl}
            label={`Reported photo for ${report.referenceCode}`}
          />
        </div>
        <dl className="before-after__rows">
          <DetailField label={report.predictedDisease ? "Possible condition (AI)" : "Condition"}><DiseaseBadge disease={report.predictedDisease} includePossibleConditionPrefix={false} showAiTag /></DetailField>
          <DetailField label="Who">{report.submittedByName}</DetailField>
          <DetailField label="When">{report.capturedAt ? formatDateTime(report.capturedAt) : "Not provided"}</DetailField>
        </dl>
      </section>
      <section className="before-after__panel" aria-labelledby={`${ids}-visited`}>
        <h3 id={`${ids}-visited`}>Visited</h3>
        <div className="before-after__photo">
          {freshUrl && !freshFailed ? (
            <img
              src={freshUrl}
              alt={photoAlt ?? `Visit photo for ${report.referenceCode}`}
              loading="lazy"
              onError={() => setFreshFailed(true)}
            />
          ) : (
            <div className="evidence-thumbnail evidence-thumbnail--empty" role="img" aria-label="Visit photo not shown">
              <ImageIcon aria-hidden="true" />
            </div>
          )}
        </div>
        {freshUrl && freshFailed ? (
          <a className="table-action" href={freshUrl} target="_blank" rel="noreferrer">Open authorized photo</a>
        ) : null}
        {!freshUrl ? <p className="before-after__none">Fresh validation photo not provided</p> : null}
        <dl className="before-after__rows">
          <DetailField label="Finding"><ClampedText text={completion.fieldFinding} /></DetailField>
          <DetailField label="Who">{inspector?.name ?? "Not provided"}</DetailField>
          <DetailField label="When">{completion.visitedAt ? formatDateTime(completion.visitedAt) : "Not provided"}</DetailField>
          <DetailField label="Follow-up outcome"><span className="summary-tag">{outcome}</span></DetailField>
        </dl>
        <dl className="before-after__rows before-after__rows--notes">
          <DetailField label="Observation"><ClampedText text={completion.fieldObservation} /></DetailField>
        </dl>
      </section>
    </div>
  );
}
