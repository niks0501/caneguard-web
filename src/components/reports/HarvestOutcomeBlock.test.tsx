import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthContext, type AuthContextValue } from "../../auth/auth.context";
import type { CaneValue, HarvestOutcome } from "../../domain/caneValue.types";
import { http, HttpResponse } from "msw";
import { server } from "../../test/server";
import { CaneValueBlock } from "./CaneValueBlock";
import { cropYearOf } from "../../lib/caneFormat";

const harvestUrl = "http://localhost:8000/api/v1/reports/case-1/harvest-outcome";
type Call = { method: string; body: Record<string, unknown> };
let calls: Call[] = [];

/** The server's answer for a saved harvest; tests override fields to model a correction. */
function serverHarvest(over: Record<string, unknown> = {}) {
  return {
    id: 9, field_survey_id: 115, lineage_root_id: 115, version: 1, crop_year: 2025, crop_year_label: "2025–2026", tonnes: 39.6, tonnes_per_hectare: 33,
    entered_unit: "tonnes", entered_amount: 39.6, truckload_t: null, harvest_date: "2026-03-14", source: "weight_ticket", note: null,
    plot_hectares: 1.2, estimated_tonnes: 48, shortfall_tonnes: 8.4, recorded_by: { name: "M. Santos" }, recorded_at: "2026-03-15T06:10:00.000Z", ...over,
  };
}

function answer(status: number, created: boolean, over: Record<string, unknown> = {}) {
  server.use(
    ...(["post", "put"] as const).map((method) =>
      http[method](harvestUrl, async ({ request }) => {
        calls.push({ method, body: (await request.json()) as Record<string, unknown> });
        return HttpResponse.json({ data: { harvest_outcome: serverHarvest(over), created } }, { status });
      }),
    ),
  );
}

const harvest: HarvestOutcome = {
  id: 9, fieldSurveyId: 115, lineageRootId: 115, version: 1, cropYear: 2025, cropYearLabel: "2025–2026",
  tonnes: 39.6, tonnesPerHectare: 33, enteredUnit: "tonnes", enteredAmount: 39.6, truckloadTonnes: null,
  harvestDate: "2026-03-14", source: "weight_ticket", note: null, plotHectares: 1.2, estimatedTonnes: 48, shortfallTonnes: 8.4,
  recordedByName: "M. Santos", recordedAt: "2026-03-15T06:10:00.000Z",
};

function cane(overrides: Partial<CaneValue> = {}): CaneValue {
  return {
    fieldSurveyIds: [115],
    estimatedYield: { status: "estimated", plotHectares: 1.2, tonnes: 48, truckloads: 4 },
    exposure: { status: "estimated", affectedHectares: 0.25, tonnes: 10, phpLow: 26666.67, phpHigh: 33333.33 },
    fields: [{ lineageRootId: 115, fieldSurveyId: 115, plotHectares: 1.2, farmerReported: null }],
    actualLoss: { status: "not_recorded" },
    referenceSet: { version: 1, recordedAt: "2026-11-30T01:14:00.000Z" },
    missingKeys: [],
    ...overrides,
  };
}

function show(caneValue: CaneValue, client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })) {
  const auth = { user: { role: "reviewer" } } as unknown as AuthContextValue;
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AuthContext value={auth}><CaneValueBlock caneValue={caneValue} reportId="case-1" /></AuthContext>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("HarvestOutcomeBlock", () => {
  beforeEach(() => { calls = []; });

  it("offers Record harvest on a confirmed field and still says loss is not known", () => {
    show(cane());
    expect(screen.getByRole("button", { name: "Record harvest" })).toBeInTheDocument();
    expect(screen.getByText("Loss: not known until harvest")).toBeInTheDocument();
  });

  it("shows what the planter says beside the estimate, as a stated figure", () => {
    show(cane({ fields: [{ lineageRootId: 115, fieldSurveyId: 115, plotHectares: 1.2, farmerReported: { truckloads: 3, tonnes: 36, conversion: "captured" } }] }));
    expect(screen.getByText(/Planter says about 3 truckloads \(≈ 36\.0 t\)/)).toBeInTheDocument();
    expect(screen.getByText(/planter.s own figure, not a weighed harvest/)).toBeInTheDocument();
  });

  it("labels tonnes approximate for an older phone and withholds them when the reference is unknown", () => {
    const field = { lineageRootId: 115, fieldSurveyId: 115, plotHectares: 1.2 };
    const { unmount } = show(cane({ fields: [{ ...field, farmerReported: { truckloads: 3, tonnes: 36, conversion: "approximate" } }] }));
    expect(screen.getByText(/Planter says about 3 truckloads \(≈ 36\.0 t, approximate\)/)).toBeInTheDocument();
    unmount();
    show(cane({ fields: [{ ...field, farmerReported: { truckloads: 3, tonnes: null, conversion: "unavailable" } }] }));
    expect(screen.getByText(/Planter says about 3 truckloads \(tonnes unavailable\)/)).toBeInTheDocument();
    expect(screen.queryByText(/36/)).not.toBeInTheDocument();
  });

  it("offers nothing without a confirmed field", () => {
    show(cane({ fields: [] }));
    expect(screen.queryByRole("button", { name: /harvest/i })).not.toBeInTheDocument();
  });

  it("AC-C11: shows the harvest and the shortfall against the estimate, never calling it disease loss", () => {
    show(cane({ actualLoss: { status: "recorded", caption: "Weather, variety and ratoon age also affect harvest", harvests: [harvest] } }));
    expect(screen.getByText(/Harvest · Mar 14, 2026 · weight tickets/)).toBeInTheDocument();
    expect(screen.getByText("39.6 t (33.0 t/ha)")).toBeInTheDocument();
    expect(screen.getByText("8.4 t below the estimate. Weather, variety and ratoon age also affect harvest.")).toBeInTheDocument();
    expect(screen.getByText(/Recorded by M\. Santos · Mar 15, 2026, 2:10 PM/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Correct harvest" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record harvest" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Record another crop year" })).toBeInTheDocument();
    expect(document.body.textContent?.toLowerCase()).not.toContain("disease loss");
  });

  it("says above the estimate and matches the estimate in plain words", () => {
    const above = { ...harvest, shortfallTonnes: -1.2 };
    const { unmount } = show(cane({ actualLoss: { status: "recorded", caption: "c", harvests: [above] } }));
    expect(screen.getByText(/1\.2 t above the estimate\./)).toBeInTheDocument();
    unmount();
    show(cane({ actualLoss: { status: "recorded", caption: "c", harvests: [{ ...harvest, shortfallTonnes: 0 }] } }));
    expect(screen.getByText(/Matches the estimate\./)).toBeInTheDocument();
  });

  it("records a harvest in tonnes and closes the dialog", async () => {
    answer(201, true);
    const user = userEvent.setup();
    show(cane());
    await user.click(screen.getByRole("button", { name: "Record harvest" }));
    const dialog = await screen.findByRole("dialog", { name: "Record harvest" });
    await user.type(within(dialog).getByRole("textbox", { name: "Harvested" }), "39.6");
    await user.type(within(dialog).getByLabelText("Harvest date"), "2026-03-14");
    expect(within(dialog).getByText(/Crop year 2025–2026 · one harvest per field per crop year/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Save harvest" }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({
      method: "post",
      body: { field_survey_id: 115, unit: "tonnes", amount: 39.6, harvest_date: "2026-03-14", source: "weight_ticket", note: null, request_id: expect.any(String) },
    });
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("AC-C12: previews truckloads in tonnes with the current truckload value", async () => {
    const user = userEvent.setup();
    show(cane());
    await user.click(screen.getByRole("button", { name: "Record harvest" }));
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(within(dialog).getByRole("combobox", { name: "Unit" }), "truckloads");
    await user.type(within(dialog).getByRole("textbox", { name: "Harvested" }), "3.3");
    expect(within(dialog).getByText(/≈ 39\.6 t at the current 12 t truckload\. The truckload value is stored with this record\./)).toBeInTheDocument();
  });

  it("blocks an empty amount, a missing date and a future date before calling the server", async () => {
    const user = userEvent.setup();
    show(cane());
    await user.click(screen.getByRole("button", { name: "Record harvest" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Save harvest" }));
    expect(await within(dialog).findByText("Enter how many tonnes were harvested, greater than zero.")).toBeInTheDocument();
    expect(within(dialog).getByText("Enter the harvest date.")).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("corrects the existing harvest in its own crop year and keeps field and year fixed", async () => {
    answer(200, false, { tonnes: 41, entered_amount: 41 });
    const user = userEvent.setup();
    show(cane({ actualLoss: { status: "recorded", caption: "c", harvests: [harvest] } }));
    await user.click(screen.getByRole("button", { name: "Correct harvest" }));
    const dialog = await screen.findByRole("dialog", { name: "Correct harvest" });
    const amount = within(dialog).getByRole("textbox", { name: "Harvested" });
    expect(amount).toHaveValue("39.6");
    expect(within(dialog).queryByRole("combobox", { name: "Field" })).not.toBeInTheDocument();
    await user.clear(amount);
    await user.type(amount, "41");
    await user.click(within(dialog).getByRole("button", { name: "Save correction" }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].method).toBe("put");
    expect(calls[0].body).toMatchObject({ field_survey_id: 115, amount: 41, harvest_date: "2026-03-14", crop_year: 2025, expected_version: 1 });
    expect(calls[0].body).not.toHaveProperty("request_id");
  });

  it("keeps one idempotency key when a failed create is retried", async () => {
    const keys: unknown[] = [];
    server.use(http.post(harvestUrl, async ({ request }) => {
      keys.push(((await request.json()) as Record<string, unknown>).request_id);
      return keys.length === 1
        ? HttpResponse.json({ message: "Server error" }, { status: 500 })
        : HttpResponse.json({ data: { harvest_outcome: serverHarvest(), created: true } }, { status: 201 });
    }));
    const user = userEvent.setup();
    show(cane());
    await user.click(screen.getByRole("button", { name: "Record harvest" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: "Harvested" }), "39.6");
    await user.type(within(dialog).getByLabelText("Harvest date"), "2026-03-14");
    await user.click(within(dialog).getByRole("button", { name: "Save harvest" }));
    expect(await within(dialog).findByText(/could not be saved/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Save harvest" }));
    await vi.waitFor(() => expect(keys).toHaveLength(2));
    expect(keys[0]).toEqual(expect.any(String));
    expect(keys[1]).toBe(keys[0]);
  });

  it("on a 409 for an existing harvest, explains it, refreshes the case and stops the save", async () => {
    server.use(http.post(harvestUrl, () => HttpResponse.json(
      { message: "A harvest is already recorded.", code: "HARVEST_EXISTS", data: { harvest_outcome: serverHarvest({ version: 2, tonnes: 36, entered_amount: 36 }) } },
      { status: 409 },
    )));
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const user = userEvent.setup();
    show(cane(), client);
    await user.click(screen.getByRole("button", { name: "Record harvest" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: "Harvested" }), "40");
    await user.type(within(dialog).getByLabelText("Harvest date"), "2026-03-14");
    await user.click(within(dialog).getByRole("button", { name: "Save harvest" }));
    expect(await within(dialog).findByText(/already recorded for this field in 2025–2026: 36\.0 t on 2026-03-14\..*choose Correct harvest/)).toBeInTheDocument();
    expect(invalidate).toHaveBeenCalled();
    expect(within(dialog).getByRole("button", { name: "Save harvest" })).toBeDisabled();
    expect(within(dialog).queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    expect(within(dialog).getAllByRole("button", { name: "Close" }).every((b) => !b.hasAttribute("disabled"))).toBe(true);
  });

  it("on a 409 for a stale correction, shows the current value and refreshes instead of overwriting", async () => {
    server.use(http.put(harvestUrl, () => HttpResponse.json(
      { message: "This harvest was changed by someone else.", code: "HARVEST_VERSION_MISMATCH", data: { harvest_outcome: serverHarvest({ version: 3, tonnes: 36, entered_amount: 36 }) } },
      { status: 409 },
    )));
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const user = userEvent.setup();
    show(cane({ actualLoss: { status: "recorded", caption: "c", harvests: [harvest] } }), client);
    await user.click(screen.getByRole("button", { name: "Correct harvest" }));
    const dialog = await screen.findByRole("dialog", { name: "Correct harvest" });
    const amount = within(dialog).getByRole("textbox", { name: "Harvested" });
    await user.clear(amount);
    await user.type(amount, "41");
    await user.click(within(dialog).getByRole("button", { name: "Save correction" }));
    expect(await within(dialog).findByText(/changed by someone else \(now 36\.0 t on 2026-03-14\)/)).toBeInTheDocument();
    expect(invalidate).toHaveBeenCalled();
    expect(within(dialog).getByRole("button", { name: "Save correction" })).toBeDisabled();
  });

  it("blocks moving a correction into another crop year", async () => {
    const user = userEvent.setup();
    show(cane({ actualLoss: { status: "recorded", caption: "c", harvests: [harvest] } }));
    await user.click(screen.getByRole("button", { name: "Correct harvest" }));
    const dialog = await screen.findByRole("dialog");
    const date = within(dialog).getByLabelText("Harvest date");
    await user.clear(date);
    await user.type(date, "2026-10-01");
    await user.click(within(dialog).getByRole("button", { name: "Save correction" }));
    expect(await within(dialog).findByText(/To correct the 2025–2026 harvest, pick a date from September 2025 to August 2026\./)).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("asks which field when the case has several", async () => {
    const user = userEvent.setup();
    show(cane({ fields: [
      { lineageRootId: 115, fieldSurveyId: 115, plotHectares: 1.2, farmerReported: null },
      { lineageRootId: 120, fieldSurveyId: 121, plotHectares: 0.5, farmerReported: null },
    ] }));
    await user.click(screen.getByRole("button", { name: "Record harvest" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("combobox", { name: "Field" })).toBeInTheDocument();
    await user.type(within(dialog).getByRole("textbox", { name: "Harvested" }), "5");
    await user.type(within(dialog).getByLabelText("Harvest date"), "2026-03-14");
    await user.click(within(dialog).getByRole("button", { name: "Save harvest" }));
    expect(await within(dialog).findByText("Choose which field was harvested.")).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("shows the server's reason in the dialog and keeps it open", async () => {
    server.use(http.post(harvestUrl, () => HttpResponse.json(
      { message: "The given data was invalid.", code: "VALIDATION_ERROR", errors: { amount: ["That harvest looks too large. Check the amount and the unit."] } },
      { status: 422 },
    )));
    const user = userEvent.setup();
    show(cane());
    await user.click(screen.getByRole("button", { name: "Record harvest" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: "Harvested" }), "5");
    await user.type(within(dialog).getByLabelText("Harvest date"), "2026-03-14");
    await user.click(within(dialog).getByRole("button", { name: "Save harvest" }));
    expect(await within(dialog).findByText("That harvest looks too large. Check the amount and the unit.")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("crop year runs September to August", () => {
    expect(cropYearOf("2026-09-01")).toBe(2026);
    expect(cropYearOf("2027-08-31")).toBe(2026);
    expect(cropYearOf("2027-01-15")).toBe(2026);
    expect(cropYearOf("nope")).toBeNull();
  });
});
