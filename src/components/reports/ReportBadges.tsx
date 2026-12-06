import { reviewStatusLabels, predictedDiseaseLabel } from "../../domain/report.metadata";
import type { DiseaseKey, IdentificationGapState, ReviewStatus } from "../../domain/report.types";

export function AiInferenceBadge() {
  return <span className="ai-inference-badge">From AI model</span>;
}

export function DiseaseBadge({
  disease,
  includePossibleConditionPrefix = true,
  showAiTag = false,
}: {
  disease: DiseaseKey | null;
  includePossibleConditionPrefix?: boolean;
  showAiTag?: boolean;
}) {
  const label = predictedDiseaseLabel(disease);
  return (
    <span className="badge disease-badge">
      <span aria-hidden="true" />
      {showAiTag && disease ? "AI · " : null}
      {includePossibleConditionPrefix ? label : label.replace(/^Possible Condition:\s*/, "")}
    </span>
  );
}

export function ReviewStatusBadge({ status }: { status: ReviewStatus }) {
  return (
    <span className={`badge status-badge status-badge--${status}`}>
      <span className="status-badge__label">{reviewStatusLabels[status]}</span>
    </span>
  );
}

export function IdentificationGapBadge({ state }: { state?: IdentificationGapState }) {
  if (state !== "unidentified") return null;

  return (
    <span className="badge identification-gap-badge" title="Review the report before deciding the next action">
      Condition not identified — review needed
    </span>
  );
}
