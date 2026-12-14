import type { DiseaseKey } from "../../domain/report.types";

export interface ReportedConcernEntry {
  value: string;
  label: string;
}

export const REPORTED_CONCERNS: ReportedConcernEntry[] = [
  { value: "RSSI", label: "RSSI" },
  { value: "smut", label: "Smut" },
  { value: "mosaic", label: "Mosaic" },
  { value: "rust", label: "Rust" },
  { value: "other", label: "Other reported" },
  { value: "not_stated", label: "Not stated" },
];

export const aiSuggestionLabels: Record<DiseaseKey, string> = {
  healthy: "No supported disease detected",
  mosaic: "Mosaic",
  rust: "Rust",
  smut: "Smut",
  rssi: "RSSI",
};
