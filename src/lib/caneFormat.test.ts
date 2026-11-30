import { describe, expect, it } from "vitest";
import { formatPesoRange, formatPesos, formatTonnes, formatTruckloads, pesoRangeLabel } from "./caneFormat";

describe("cane display rules", () => {
  it("shows pesos to 3 significant figures (AC-C1)", () => {
    expect(formatPesoRange(26666.67, 33333.33)).toBe("₱26,700 – ₱33,300");
    expect(pesoRangeLabel(26666.67, 33333.33)).toBe("between 26,700 and 33,300 pesos");
  });

  it("never rounds a small positive value to zero (AC-C2)", () => {
    expect(formatPesoRange(426.6667, 533.3333)).toBe("₱427 – ₱533");
    expect(formatPesos(0)).toBe("₱0");
  });

  it("shows tonnes to 1 decimal, 2 below 1 t, and <0.01 t for dust", () => {
    expect(formatTonnes(48)).toBe("48.0 t");
    expect(formatTonnes(0.16)).toBe("0.16 t");
    expect(formatTonnes(0.004)).toBe("<0.01 t");
    expect(formatTonnes(0)).toBe("0 t");
  });

  it("shows truckloads to 1 decimal and <0.1 for tiny plots", () => {
    expect(formatTruckloads(4)).toBe("4.0 truckloads");
    expect(formatTruckloads(0.03)).toBe("<0.1 truckloads");
  });
});
