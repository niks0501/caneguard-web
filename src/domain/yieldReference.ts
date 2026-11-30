import { z } from "zod";

export const referenceKeys = [
  "reference_yield_t_per_ha",
  "truckload_t",
  "truck_payment_php",
  "production_cost_php_per_ha",
] as const;
export type ReferenceKey = (typeof referenceKeys)[number];

export const sourceKinds = [
  "stakeholder_interview",
  "peer_reviewed",
  "sra_official",
  "mill_record",
  "office_record",
] as const;
export type SourceKind = (typeof sourceKinds)[number];

export const sourceKindLabels: Record<SourceKind, string> = {
  stakeholder_interview: "Stakeholder interview",
  peer_reviewed: "Peer-reviewed",
  sra_official: "SRA official",
  mill_record: "Mill record",
  office_record: "Office record",
};

const amount = z.object({ value: z.number(), value_high: z.number().nullable() });

const evidenceGroup = z.object({ n: z.number().int(), median_t_per_ha: z.number().nullable() });

const itemSchema = z.object({
  key: z.enum(referenceKeys),
  label: z.string(),
  min: z.number(),
  max: z.number(),
  value: z.number().nullable(),
  value_high: z.number().nullable(),
  unit: z.string(),
  source_kind: z.enum(sourceKinds).nullable(),
  citation: z.string().nullable(),
  source_url: z.string().nullable(),
  source_year: z.number().int().nullable(),
  location: z.string().nullable(),
  sample_note: z.string().nullable(),
});

export const yieldReferenceSchema = z.object({
  data: z.object({
    version: z.number().int(),
    recorded_at: z.string().nullable(),
    missing_keys: z.array(z.string()),
    items: z.array(itemSchema),
    derived: z.object({
      rate_per_tonne_low: z.number().nullable(),
      rate_per_tonne_high: z.number().nullable(),
      truckloads_per_ha: z.number().nullable(),
      gross_value_per_ha_low: z.number().nullable(),
      gross_value_per_ha_high: z.number().nullable(),
      net_return_per_ha_low: z.number().nullable(),
      net_return_per_ha_high: z.number().nullable(),
    }),
    history: z.array(z.object({
      set_version: z.number().int(),
      key: z.enum(referenceKeys),
      label: z.string(),
      unit: z.string(),
      from: amount.nullable(),
      to: amount,
      citation: z.string(),
      recorded_by: z.string().nullable(),
      recorded_at: z.string(),
    })),
    local_evidence: z.object({
      weighed: z.object({
        unaffected: evidenceGroup,
        affected: evidenceGroup,
        unclassified: z.number().int(),
      }),
      farmer_stated: z.object({
        harvests: evidenceGroup,
        survey_truckloads: evidenceGroup,
      }),
      suggestion: z.object({
        available: z.boolean(),
        minimum: z.number().int(),
        n: z.number().int(),
        yield_t_per_ha: z.number().optional(),
        source_kind: z.enum(sourceKinds).optional(),
        source_year: z.number().int().optional(),
        citation: z.string().optional(),
        sample_note: z.string().optional(),
      }),
    }),
    timezone: z.literal("Asia/Manila"),
    can_manage: z.boolean(),
  }),
});

export type YieldReference = z.infer<typeof yieldReferenceSchema>["data"];
export type ReferenceItem = YieldReference["items"][number];
export type HistoryEntry = YieldReference["history"][number];
export type LocalEvidence = YieldReference["local_evidence"];

export interface OneHectarePreview {
  tonnes: number;
  truckloads: number;
  low: number;
  high: number;
}

/** What 1 ha of affected cane is worth under the given values; null while any input is unusable. */
export function previewOneHectare(values: {
  yieldTonnes: number | null;
  truckloadTonnes: number | null;
  paymentLow: number | null;
  paymentHigh: number | null;
}): OneHectarePreview | null {
  const { yieldTonnes, truckloadTonnes, paymentLow, paymentHigh } = values;
  if (
    [yieldTonnes, truckloadTonnes, paymentLow, paymentHigh].some(
      (n) => n === null || !Number.isFinite(n) || n <= 0,
    ) ||
    paymentLow! > paymentHigh!
  ) return null;
  return {
    tonnes: yieldTonnes!,
    truckloads: yieldTonnes! / truckloadTonnes!,
    low: (yieldTonnes! * paymentLow!) / truckloadTonnes!,
    high: (yieldTonnes! * paymentHigh!) / truckloadTonnes!,
  };
}

/** Same typo guard as the server. The message names the field and the fix. */
export function boundsError(item: Pick<ReferenceItem, "label" | "unit" | "min" | "max">, value: number): string | null {
  if (!Number.isFinite(value)) return `${item.label} must be a number.`;
  if (value < item.min || value > item.max) {
    return `${item.label} must be between ${item.min.toLocaleString("en-PH")} and ${item.max.toLocaleString("en-PH")} ${item.unit}. Check for a typo.`;
  }
  return null;
}
