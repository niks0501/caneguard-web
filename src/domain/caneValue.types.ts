/** Why a part of the cane estimate is missing. Each one names its next step in the UI. */
export type CaneNotEstimatedReason =
  | "field_not_confirmed"
  | "no_field_map"
  | "plot_not_measured"
  | "affected_not_measured"
  | "reference_incomplete";

export type CaneYield =
  | { status: "estimated"; plotHectares: number; tonnes: number; truckloads: number }
  | { status: "not_estimated"; reason: CaneNotEstimatedReason };

export type CaneExposure =
  | { status: "estimated"; affectedHectares: number; tonnes: number; phpLow: number; phpHigh: number }
  | { status: "not_estimated"; reason: CaneNotEstimatedReason };

/** Office-only estimate of cane on the confirmed field. Exposure is value at stake, never a loss. */
export interface CaneValue {
  fieldSurveyIds: number[];
  estimatedYield: CaneYield;
  exposure: CaneExposure;
  referenceSet: { version: number; recordedAt: string | null };
  /** Reference keys the estimate cannot run without; empty unless `reference_incomplete`. */
  missingKeys: string[];
}
