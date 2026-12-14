// @vitest-environment jsdom
// jsdom fallback (D1): happy-dom matches both the field and its show/hide toggle for a wrapping label (getByLabelText finds two elements).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../../test/server";
import { settingsSections } from "./settingsSections";
import { YieldReferenceSettings } from "./YieldReferenceSettings";

const url = "http://localhost:8000/api/v1/settings/yield-reference";
const base = {
  source_kind: "stakeholder_interview", source_url: null, source_year: 2026, location: null, sample_note: "1 farmer",
  citation: "Local farmer interview (stakeholder), 2026",
};
const reference = {
  version: 1,
  recorded_at: "2026-11-30T05:14:00+00:00",
  missing_keys: [],
  items: [
    { key: "reference_yield_t_per_ha", label: "Reference yield", min: 1, max: 250, value: 40, value_high: null, unit: "t/ha", ...base },
    { key: "truckload_t", label: "Truckload", min: 1, max: 40, value: 12, value_high: null, unit: "t", ...base },
    { key: "truck_payment_php", label: "Gross payment per truck", min: 1000, max: 500000, value: 32000, value_high: 40000, unit: "PHP/truck", ...base },
    {
      key: "production_cost_php_per_ha", label: "Production cost", min: 1000, max: 1000000, value: 58953.84, value_high: null, unit: "PHP/ha",
      source_kind: "peer_reviewed", source_url: "https://doi.org/10.11648/j.ijae.20220705.16", source_year: 2022, location: "Balayan, Batangas",
      sample_note: null, citation: "Fernandez et al. (2022), Balayan, Batangas. doi:10.11648/j.ijae.20220705.16",
    },
  ],
  derived: {
    rate_per_tonne_low: 2666.6667, rate_per_tonne_high: 3333.3333, truckloads_per_ha: 3.3333,
    gross_value_per_ha_low: 106666.67, gross_value_per_ha_high: 133333.33,
    net_return_per_ha_low: 47712.83, net_return_per_ha_high: 74379.49,
  },
  history: [
    {
      set_version: 1, key: "reference_yield_t_per_ha", label: "Reference yield", unit: "t/ha", from: null,
      to: { value: 40, value_high: null }, citation: "Local farmer interview (stakeholder), 2026", recorded_by: null,
      recorded_at: "2026-11-30T13:05:00+00:00",
    },
  ],
  local_evidence: {
    weighed: { unaffected: { n: 0, median_t_per_ha: null }, affected: { n: 0, median_t_per_ha: null }, unclassified: 0 },
    farmer_stated: { harvests: { n: 0, median_t_per_ha: null }, survey_truckloads: { n: 0, median_t_per_ha: null } },
    suggestion: { available: false, minimum: 10, n: 0 },
  },
  timezone: "Asia/Manila",
  can_manage: true,
};

const evidence = {
  weighed: { unaffected: { n: 12, median_t_per_ha: 35.5 }, affected: { n: 4, median_t_per_ha: 24 }, unclassified: 2 },
  farmer_stated: { harvests: { n: 3, median_t_per_ha: 60 }, survey_truckloads: { n: 5, median_t_per_ha: 72 } },
  suggestion: {
    available: true, minimum: 10, n: 12, yield_t_per_ha: 35.5, source_kind: "office_record", source_year: 2026,
    citation: "Median of 12 weighed harvests (weight tickets and mill records) from fields with no affected area found, crop years 2025–2026, recorded in CaneGuard.",
    sample_note: "12 weighed harvests",
  },
};

function show() {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><YieldReferenceSettings /></QueryClientProvider>);
}

describe("yield reference settings", () => {
  it("is an admin-only Workspace section", () => {
    const section = settingsSections.find((s) => s.id === "yield-reference");
    expect(section).toMatchObject({ group: "Workspace", adminOnly: true, label: "Yield reference values" });
  });

  it("shows each value with its source, the derived rate and 12-hour Manila history stamps", async () => {
    server.use(http.get(url, () => HttpResponse.json({ data: reference })));
    show();
    expect(await screen.findByText("Set v1")).toBeInTheDocument();
    expect(screen.getByText("40 t/ha")).toBeInTheDocument();
    expect(screen.getByText("₱32,000 – ₱40,000")).toBeInTheDocument();
    expect(screen.getByText("= ₱2,670 – ₱3,330 per t")).toBeInTheDocument();
    expect(screen.getByText("3.3 truckloads per ha")).toBeInTheDocument();
    expect(screen.getByText("₱58,953.84 /ha")).toBeInTheDocument();
    expect(screen.getByText(/Fernandez et al\. \(2022\)/)).toBeInTheDocument();
    expect(screen.getByText(/Reference net return per ha \(illustrative\): ₱47,700 – ₱74,400/)).toBeInTheDocument();
    expect(screen.getByText(/Loss is not modelled/)).toBeInTheDocument();
    const history = screen.getByRole("list", { name: "Change history" });
    expect(within(history).getByText(/Nov 30, 2026, 9:05 PM/)).toBeInTheDocument();
    expect(history.textContent).not.toMatch(/\b2[0-3]:\d\d\b/);
  });

  it("offers no edit controls to a viewer without manage rights", async () => {
    server.use(http.get(url, () => HttpResponse.json({ data: { ...reference, can_manage: false } })));
    show();
    await screen.findByText("Set v1");
    expect(screen.queryByRole("button", { name: /Edit/ })).not.toBeInTheDocument();
  });

  it("previews the 1 ha effect live, blocks a short citation and out-of-bound values, then saves with step-up", async () => {
    let body: Record<string, unknown> | undefined;
    server.use(
      http.get(url, () => HttpResponse.json({ data: reference })),
      http.post(url, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ data: { ...reference, version: 2 } }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole("button", { name: "Edit Reference yield" }));
    const dialog = await screen.findByRole("dialog");
    const preview = within(dialog).getByRole("status");
    expect(preview).toHaveTextContent("40.0 t · 3.3 truckloads · ₱107,000 – ₱133,000 on 1 ha affected");

    const value = within(dialog).getByRole("textbox", { name: /Value \(t\/ha\)/ });
    await user.clear(value);
    await user.type(value, "50");
    expect(preview).toHaveTextContent("50.0 t · 4.2 truckloads · ₱133,000 – ₱167,000 on 1 ha affected");

    await user.type(within(dialog).getByRole("textbox", { name: "Office decision reference" }), "memo-12");
    await user.type(within(dialog).getByLabelText("Current password"), "synthetic-password");
    const citation = within(dialog).getByRole("textbox", { name: /Citation/ });
    await user.clear(citation);
    await user.type(citation, "too short");
    await user.click(within(dialog).getByRole("button", { name: "Save new set" }));
    expect(await within(dialog).findByText(/Citation needs at least 10 characters/)).toBeInTheDocument();
    expect(body).toBeUndefined();

    await user.clear(value);
    await user.type(value, "999");
    await user.click(within(dialog).getByRole("button", { name: "Save new set" }));
    expect(await within(dialog).findByText("Reference yield must be between 1 and 250 t/ha. Check for a typo.")).toBeInTheDocument();
    expect(body).toBeUndefined();

    await user.clear(value);
    await user.type(value, "50");
    await user.clear(citation);
    await user.type(citation, "SRA Balayan crop estimate 2026");
    await user.click(within(dialog).getByRole("button", { name: "Save new set" }));
    expect(await screen.findByText("Reference values saved as a new set.")).toBeInTheDocument();
    expect(body).toMatchObject({
      key: "reference_yield_t_per_ha", value: 50, source_kind: "stakeholder_interview",
      citation: "SRA Balayan crop estimate 2026", office_reference: "memo-12", current_password: "synthetic-password",
    });
    expect(body).not.toHaveProperty("value_high");
  });

  it("shows server 422 messages for fields the dialog has no input for", async () => {
    server.use(
      http.get(url, () => HttpResponse.json({ data: reference })),
      http.post(url, () => HttpResponse.json(
        { message: "invalid", errors: { key: ["This value is locked for the season."] } },
        { status: 422 },
      )),
    );
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole("button", { name: "Edit Reference yield" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: "Office decision reference" }), "memo-12");
    await user.type(within(dialog).getByLabelText("Current password"), "synthetic-password");
    await user.click(within(dialog).getByRole("button", { name: "Save new set" }));
    expect(await within(dialog).findByText("This value is locked for the season.")).toBeInTheDocument();
  });

  it("asks before Cancel discards an edited draft", async () => {
    server.use(http.get(url, () => HttpResponse.json({ data: reference })));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole("button", { name: "Edit Reference yield" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: "Office decision reference" }), "memo-12");

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(confirm).toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    confirm.mockReturnValue(true);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    confirm.mockRestore();
  });

  it("asks for both ends of the truck payment range and rejects low above high", async () => {
    server.use(http.get(url, () => HttpResponse.json({ data: reference })));
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole("button", { name: "Edit Gross payment per truck" }));
    const dialog = await screen.findByRole("dialog");
    const low = within(dialog).getByRole("textbox", { name: /Low/ });
    await user.clear(low);
    await user.type(low, "45000");
    await user.type(within(dialog).getByRole("textbox", { name: "Office decision reference" }), "memo-13");
    await user.type(within(dialog).getByLabelText("Current password"), "synthetic-password");
    await user.click(within(dialog).getByRole("button", { name: "Save new set" }));
    expect(await within(dialog).findByText(/low payment cannot be above the high payment/)).toBeInTheDocument();
  });

  it("shows an empty Local evidence panel and no suggestion before any harvest", async () => {
    server.use(http.get(url, () => HttpResponse.json({ data: reference })));
    show();
    const panel = (await screen.findByRole("heading", { name: "Local evidence" })).closest("section")!;
    expect(within(panel).getByText(/No harvests recorded yet/)).toBeInTheDocument();
    expect(within(panel).getByText(/0 of 10 weighed harvests/)).toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "Use as reference yield" })).not.toBeInTheDocument();
  });

  it("lists weighed medians split by affected area and keeps farmer-stated figures apart", async () => {
    server.use(http.get(url, () => HttpResponse.json({ data: { ...reference, local_evidence: evidence } })));
    show();
    const panel = (await screen.findByRole("heading", { name: "Local evidence" })).closest("section")!;
    const weighed = within(panel).getByRole("list", { name: "Weighed harvests" });
    expect(within(weighed).getByText("35.5 t/ha")).toBeInTheDocument();
    expect(within(weighed).getByText("12 harvests")).toBeInTheDocument();
    expect(within(weighed).getByText("24 t/ha")).toBeInTheDocument();
    expect(within(weighed).getByText(/2 harvests left out: affected area not measured/)).toBeInTheDocument();
    expect(within(panel).getByText(/Planter-stated harvests, not weighed: 60 t\/ha from 3 harvests/)).toBeInTheDocument();
    expect(within(panel).getByText(/Told to inspectors in the field, not weighed: 72 t\/ha from 5 plots/)).toBeInTheDocument();
    expect(within(panel).getByText(/never count toward a suggested reference yield/)).toBeInTheDocument();
  });

  it("applies the suggestion through the step-up dialog, prefilled, as a new set", async () => {
    let body: Record<string, unknown> | undefined;
    server.use(
      http.get(url, () => HttpResponse.json({ data: { ...reference, local_evidence: evidence } })),
      http.post(url, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ data: { ...reference, version: 2 } }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole("button", { name: "Use as reference yield" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("textbox", { name: /Value \(t\/ha\)/ })).toHaveValue("35.5");
    expect(within(dialog).getByRole("textbox", { name: /Citation/ })).toHaveValue(evidence.suggestion.citation);
    expect(within(dialog).getByRole("combobox", { name: "Source type" })).toHaveValue("office_record");
    expect(body).toBeUndefined();

    await user.type(within(dialog).getByRole("textbox", { name: "Office decision reference" }), "memo-20");
    await user.type(within(dialog).getByLabelText("Current password"), "synthetic-password");
    await user.click(within(dialog).getByRole("button", { name: "Save new set" }));
    expect(await screen.findByText("Reference values saved as a new set.")).toBeInTheDocument();
    expect(body).toMatchObject({
      key: "reference_yield_t_per_ha", value: 35.5, source_kind: "office_record", sample_note: "12 weighed harvests",
      office_reference: "memo-20", current_password: "synthetic-password",
    });
  });

  it("offers no apply button to a viewer without manage rights", async () => {
    server.use(http.get(url, () => HttpResponse.json({ data: { ...reference, can_manage: false, local_evidence: evidence } })));
    show();
    await screen.findByRole("heading", { name: "Local evidence" });
    expect(screen.queryByRole("button", { name: "Use as reference yield" })).not.toBeInTheDocument();
  });
});
