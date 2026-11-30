/**
 * Display rules for cane yield and exposure, mirrored from the Yield & Exposure
 * plan (section 06). The server sends unrounded values; every rounding happens here.
 * Pesos show 3 significant figures. Tonnes show 1 decimal, 2 below 1 t, "<0.01 t" for
 * anything smaller but positive.
 */
export function formatPesos(value: number): string {
  if (value === 0) return "₱0";
  return `₱${Number(value.toPrecision(3)).toLocaleString("en-PH", { maximumFractionDigits: 0 })}`;
}

export function formatPesoRange(low: number, high: number): string {
  return `${formatPesos(low)} – ${formatPesos(high)}`;
}

/** Spoken form of a range, so a screen reader says "between … and … pesos". */
export function pesoRangeLabel(low: number, high: number): string {
  const spoken = (value: number) => Number(value.toPrecision(3)).toLocaleString("en-PH");
  return `between ${spoken(low)} and ${spoken(high)} pesos`;
}

export function formatTonnes(tonnes: number): string {
  if (tonnes === 0) return "0 t";
  if (tonnes >= 1) return `${tonnes.toFixed(1)} t`;
  if (tonnes >= 0.01) return `${tonnes.toFixed(2)} t`;
  return "<0.01 t";
}

export function formatTruckloads(truckloads: number): string {
  return `${truckloads >= 0.1 ? truckloads.toFixed(1) : "<0.1"} truckloads`;
}

export function formatHectares(hectares: number): string {
  return `${hectares.toFixed(4)} ha`;
}

/** SRA crop year: September to August. 2026 is September 2026 to August 2027. */
export function cropYearOf(day: string): number | null {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(day);
  if (!match) return null;
  const year = Number(match[1]);
  return Number(match[2]) >= 9 ? year : year - 1;
}
