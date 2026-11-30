import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { AuthContext, type AuthContextValue } from "../../auth/auth.context";
import type { CaneNotEstimatedReason, CaneValue } from "../../domain/caneValue.types";
import { CaneValueBlock } from "./CaneValueBlock";

const referenceSet = { version: 1, recordedAt: "2026-11-30T01:14:00.000Z" };

function estimated(overrides: Partial<CaneValue> = {}): CaneValue {
  return {
    fieldSurveyIds: [115],
    estimatedYield: { status: "estimated", plotHectares: 1.2, tonnes: 48, truckloads: 4 },
    exposure: { status: "estimated", affectedHectares: 0.25, tonnes: 10, phpLow: 26666.67, phpHigh: 33333.33 },
    fields: [{ lineageRootId: 115, fieldSurveyId: 115, plotHectares: 1.2, farmerReported: null }],
    actualLoss: { status: "not_recorded" },
    referenceSet,
    missingKeys: [],
    ...overrides,
  };
}

function notEstimated(reason: CaneNotEstimatedReason, missingKeys: string[] = []): CaneValue {
  return {
    fieldSurveyIds: [],
    estimatedYield: { status: "not_estimated", reason },
    exposure: { status: "not_estimated", reason },
    fields: [],
    actualLoss: { status: "not_recorded" },
    referenceSet,
    missingKeys,
  };
}

function show(caneValue: CaneValue, role: "admin" | "reviewer" = "reviewer") {
  const auth = { user: { role } } as unknown as AuthContextValue;
  return render(
    <MemoryRouter>
      <AuthContext value={auth}><CaneValueBlock caneValue={caneValue} /></AuthContext>
    </MemoryRouter>,
  );
}

describe("CaneValueBlock", () => {
  it("AC-C1: shows the golden estimate with the value-at-stake wording", () => {
    show(estimated());
    expect(screen.getByRole("heading", { name: "Cane on this field" })).toBeInTheDocument();
    expect(screen.getByText("48.0 t")).toBeInTheDocument();
    expect(screen.getByText("about 4.0 truckloads")).toBeInTheDocument();
    expect(screen.getByText("₱26,700 – ₱33,300")).toBeInTheDocument();
    expect(screen.getByText("between 26,700 and 33,300 pesos")).toBeInTheDocument();
    expect(screen.getByText("10.0 t at stake · not a loss figure")).toBeInTheDocument();
    expect(screen.getByText("Loss: not known until harvest")).toBeInTheDocument();
    expect(screen.getByText(/Reference set v1 · Nov 30, 2026, 9:14 AM/)).toBeInTheDocument();
  });

  it("AC-U3: the formula and where the sources live are one disclosure away", () => {
    show(estimated());
    const how = screen.getByText("How this is calculated").closest("details")!;
    expect(how).not.toHaveAttribute("open");
    expect(within(how).getByText("1.2000 ha × 40 t/ha = 48.0 t")).toBeInTheDocument();
    expect(within(how).getByText("48.0 t ÷ 12 t per truck = 4.0 truckloads")).toBeInTheDocument();
    expect(within(how).getByText("0.2500 ha × 40 t/ha = 10.0 t on the affected ground")).toBeInTheDocument();
    expect(within(how).getByText(/10\.0 t × ₱2,666\.7–₱3,333\.3 per t \(₱32,000–₱40,000 per 12 t truck\)/)).toBeInTheDocument();
    expect(how).toHaveTextContent("It does not say how much will be lost");
    expect(how).toHaveTextContent("Settings › Yield reference values");
  });

  it("AC-C2: a 40 m² patch shows 0.16 t and ₱427 – ₱533, never ₱0", () => {
    show(estimated({ exposure: { status: "estimated", affectedHectares: 0.004, tonnes: 0.16, phpLow: 426.67, phpHigh: 533.33 } }));
    expect(screen.getByText("₱427 – ₱533")).toBeInTheDocument();
    expect(screen.getByText("0.16 t at stake · not a loss figure")).toBeInTheDocument();
    expect(screen.queryByText("₱0")).not.toBeInTheDocument();
  });

  it("AC-C3 / AC-U5: unmeasured affected area is explained and no peso sign appears anywhere in the block", () => {
    const { container } = show(estimated({ exposure: { status: "not_estimated", reason: "affected_not_measured" } }));
    expect(screen.getByText("Not estimated: affected area not measured")).toBeInTheDocument();
    expect(screen.getByText("48.0 t")).toBeInTheDocument();
    expect(container.textContent).not.toContain("₱");
  });

  it("AC-C4: a measured zero is a real zero with its reason", () => {
    show(estimated({ exposure: { status: "estimated", affectedHectares: 0, tonnes: 0, phpLow: 0, phpHigh: 0 } }));
    expect(screen.getByText("₱0")).toBeInTheDocument();
    expect(screen.getByText("No affected area found")).toBeInTheDocument();
  });

  it("AC-U5: every not-estimated state uses the plan's exact copy", () => {
    const cases: Array<[CaneNotEstimatedReason, string]> = [
      ["field_not_confirmed", "Confirm the field above to estimate cane on it."],
      ["no_field_map", "Link a field map to estimate cane."],
      ["plot_not_measured", "Not estimated: plot not measured"],
    ];
    for (const [reason, copy] of cases) {
      const { unmount, container } = show(notEstimated(reason));
      expect(screen.getAllByText(copy).length).toBeGreaterThan(0);
      expect(container.textContent).not.toContain("₱");
      unmount();
    }
  });

  it("plot not measured still prices the affected ground on its own", () => {
    show(estimated({ estimatedYield: { status: "not_estimated", reason: "plot_not_measured" } }));
    expect(screen.getByText("Not estimated: plot not measured")).toBeInTheDocument();
    expect(screen.getByText("₱26,700 – ₱33,300")).toBeInTheDocument();
  });

  it("names the missing reference values, and only admins get the Settings link", () => {
    const missing = notEstimated("reference_incomplete", ["truckload_t", "truck_payment_php"]);
    const { unmount } = show(missing, "reviewer");
    expect(screen.getAllByText(/Estimates are off until an admin sets truckload, truck payment\./).length).toBe(2);
    expect(screen.queryByRole("link", { name: "Open yield reference values" })).not.toBeInTheDocument();
    unmount();
    show(missing, "admin");
    expect(screen.getByRole("link", { name: "Open yield reference values" })).toHaveAttribute("href", "/settings/yield-reference");
  });
});
