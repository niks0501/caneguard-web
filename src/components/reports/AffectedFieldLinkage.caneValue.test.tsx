import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CaneValue } from "../../domain/caneValue.types";
import type { ReportAffectedField } from "../../domain/fieldSurvey.types";
import type { DiseaseReport } from "../../domain/report.types";
import { useFieldSurveys } from "../../hooks/fieldSurveys";
import { useUpdateReportAffectedFields } from "../../hooks/useReports";
import { AffectedFieldLinkage } from "./AffectedFieldLinkage";

vi.mock("../../hooks/fieldSurveys", () => ({ useFieldSurveys: vi.fn() }));
vi.mock("../../hooks/useReports", () => ({ useUpdateReportAffectedFields: vi.fn() }));

const field: ReportAffectedField = {
  fieldSurveyId: 115,
  geometry: { type: "Polygon", coordinates: [[[122.95, 10.7], [122.951, 10.7], [122.951, 10.701], [122.95, 10.7]]] },
  capturedAt: "2026-10-04T02:30:12.123456Z",
  areaSqm: 12_000,
  areaSource: "device_reported",
  inspector: { uuid: "i-1", name: "J. Reyes" },
  affectedAreaSqm: 2_500,
  affectedPercent: 20.8,
  lossRatePercent: null,
};

const cane: CaneValue = {
  fieldSurveyIds: [115],
  estimatedYield: { status: "estimated", plotHectares: 1.2, tonnes: 48, truckloads: 4 },
  exposure: { status: "estimated", affectedHectares: 0.25, tonnes: 10, phpLow: 26666.67, phpHigh: 33333.33 },
  fields: [{ lineageRootId: 115, fieldSurveyId: 115, plotHectares: 1.2, farmerReported: null }],
  actualLoss: { status: "not_recorded" },
  referenceSet: { version: 1, recordedAt: "2026-11-30T01:14:00.000Z" },
  missingKeys: [],
};

function report(overrides: Partial<DiseaseReport>): DiseaseReport {
  return {
    uuid: "case-1", referenceCode: "CG-1", barangay: "Mabini", submittedByName: "FR", submitterRole: "field_reporter",
    capturedAt: "2026-10-04T02:00:00.000Z", submittedAt: "2026-10-04T03:00:00.000Z", predictedDisease: "rust",
    imageStatus: "unavailable", symptoms: [], reviewStatus: "submitted_unverified", reviewVersion: 4, affectedFields: [], ...overrides,
  };
}

function show(r: DiseaseReport) {
  return render(<MemoryRouter><AffectedFieldLinkage report={r} onRefresh={vi.fn()} /></MemoryRouter>);
}

beforeEach(() => {
  vi.mocked(useFieldSurveys).mockReturnValue({ data: undefined, isPending: false, isSuccess: false, isError: false } as unknown as ReturnType<typeof useFieldSurveys>);
  vi.mocked(useUpdateReportAffectedFields).mockReturnValue({ error: null, isError: false, isPending: false, mutateAsync: vi.fn(), reset: vi.fn() } as unknown as ReturnType<typeof useUpdateReportAffectedFields>);
});

describe("cane value inside the Field measurement card", () => {
  it("AC-U2: renders in the existing card, with no new card and no new input", () => {
    show(report({ affectedFields: [field], caneValue: cane }));
    const card = screen.getByRole("heading", { name: "Field measurement" }).closest("section")!;
    expect(within(card).getByRole("heading", { name: "Cane on this field" })).toBeInTheDocument();
    expect(document.querySelectorAll("section.review-card").length).toBe(1);
    expect(within(card).queryByRole("spinbutton")).toBeNull();
    expect(within(card).queryByRole("textbox")).toBeNull();
  });

  it("is absent for roles that never receive cane_value", () => {
    show(report({ affectedFields: [field] }));
    expect(screen.queryByRole("heading", { name: "Cane on this field" })).not.toBeInTheDocument();
  });

  it("hides while it is behind the maps shown (just confirmed, refetch pending)", () => {
    show(report({
      affectedFields: [field],
      caneValue: { ...cane, fieldSurveyIds: [], estimatedYield: { status: "not_estimated", reason: "field_not_confirmed" }, exposure: { status: "not_estimated", reason: "field_not_confirmed" } },
    }));
    expect(screen.queryByRole("heading", { name: "Cane on this field" })).not.toBeInTheDocument();
  });

  it("is hidden on a case with no field map and no field workflow, and shown when a visit is assigned", () => {
    const none: CaneValue = { ...cane, fieldSurveyIds: [], estimatedYield: { status: "not_estimated", reason: "no_field_map" }, exposure: { status: "not_estimated", reason: "no_field_map" } };
    const { unmount } = show(report({ caneValue: none }));
    expect(screen.queryByRole("heading", { name: "Cane on this field" })).not.toBeInTheDocument();
    unmount();
    show(report({ caneValue: none, fieldValidationAssignment: { uuid: "a" } as unknown as DiseaseReport["fieldValidationAssignment"] }));
    expect(screen.getAllByText("Link a field map to estimate cane.").length).toBeGreaterThan(0);
  });
});
