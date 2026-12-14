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

export const HARVEST_SOURCES = ["weight_ticket", "mill_record", "farmer_reported"] as const;
export type HarvestSource = (typeof HARVEST_SOURCES)[number];
export type HarvestUnit = "tonnes" | "truckloads";

export const harvestSourceLabels: Record<HarvestSource, string> = {
  weight_ticket: "weight tickets",
  mill_record: "mill record",
  farmer_reported: "planter's report",
};

/** What one confirmed field actually yielded in one crop year (September to August). */
export interface HarvestOutcome {
  id: number;
  fieldSurveyId: number;
  lineageRootId: number;
  /** Counts writes to this record; a correction must name the version it saw. */
  version: number;
  cropYear: number;
  cropYearLabel: string;
  tonnes: number;
  tonnesPerHectare: number | null;
  enteredUnit: HarvestUnit;
  enteredAmount: number;
  /** The truckload value stored with the record; null when tonnes were entered. */
  truckloadTonnes: number | null;
  /** Calendar day, YYYY-MM-DD. */
  harvestDate: string;
  source: HarvestSource;
  note: string | null;
  plotHectares: number | null;
  estimatedTonnes: number | null;
  /** Estimate minus harvest. Negative means the harvest came in above the estimate. */
  shortfallTonnes: number | null;
  recordedByName: string | null;
  recordedAt: string;
}

/** A confirmed field on the case: where a harvest is recorded. */
export interface CaneField {
  lineageRootId: number;
  fieldSurveyId: number;
  plotHectares: number | null;
  /** What the planter told the inspector the plot usually fills. Stated, never weighed. */
  farmerReported: {
    truckloads: number;
    /** Null when the phone's reference version cannot be found: the count stands, the tonnes are withheld. */
    tonnes: number | null;
    /** approximate: an older phone sent no version, so today's truckload size was used. */
    conversion: "captured" | "approximate" | "unavailable";
  } | null;
}

/** "Shortfall against estimate", never a disease loss: other factors also affect harvest. */
export type CaneActualLoss =
  | { status: "not_recorded" }
  | { status: "recorded"; caption: string; harvests: HarvestOutcome[] };

/** Office-only estimate of cane on the confirmed field. Exposure is value at stake, never a loss. */
export interface CaneValue {
  fieldSurveyIds: number[];
  estimatedYield: CaneYield;
  exposure: CaneExposure;
  fields: CaneField[];
  actualLoss: CaneActualLoss;
  referenceSet: { version: number; recordedAt: string | null };
  /** Reference keys the estimate cannot run without; empty unless `reference_incomplete`. */
  missingKeys: string[];
}

/** What the office types when recording or correcting a harvest. */
export interface HarvestOutcomeInput {
  /** Which confirmed field; needed only when the case has more than one. */
  fieldSurveyId?: number;
  unit: HarvestUnit;
  amount: number;
  /** Calendar day, YYYY-MM-DD. */
  harvestDate: string;
  source: HarvestSource;
  note?: string;
  /** Set to correct the existing harvest of that crop year; omit to record. */
  correctCropYear?: number;
  /** Create only: one key per submission, reused on retry, so a replayed create changes nothing. */
  requestId?: string;
  /** Correction only: the record version the office was looking at. */
  expectedVersion?: number;
}
