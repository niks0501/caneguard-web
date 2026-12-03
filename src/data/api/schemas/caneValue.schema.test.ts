import { describe, expect, it } from "vitest";
import { caneValueSchema } from "./report.schema";

const payload = {
  area_source: "confirmed_field_maps",
  field_survey_ids: [115],
  estimated_yield: { status: "estimated", reason: null, plot_hectares: 1.2, tonnes: 48, truckloads: 4 },
  exposure: { status: "estimated", reason: null, affected_hectares: 0.25, tonnes: 10, php_low: 26666.67, php_high: 33333.33 },
  actual_loss: { status: "not_recorded" },
  reference_set: { version: 1, recorded_at: "2026-11-30T01:14:00.000Z" },
};

describe("cane_value schema", () => {
  it("accepts the section 11 shape", () => {
    expect(caneValueSchema.parse(payload).exposure).toMatchObject({ status: "estimated", php_low: 26666.67 });
  });

  it("requires a reason when not estimated and rejects unknown reasons", () => {
    const base = { ...payload, exposure: { status: "not_estimated", reason: "affected_not_measured", affected_hectares: null, tonnes: null, php_low: null, php_high: null } };
    expect(caneValueSchema.parse(base).exposure).toMatchObject({ status: "not_estimated", reason: "affected_not_measured" });
    expect(() => caneValueSchema.parse({ ...payload, exposure: { status: "not_estimated" } })).toThrow();
    expect(() => caneValueSchema.parse({ ...payload, exposure: { status: "not_estimated", reason: "guess" } })).toThrow();
  });

  it("never accepts a modelled loss figure: actual_loss is not_recorded or a recorded shortfall", () => {
    expect(() => caneValueSchema.parse({ ...payload, actual_loss: { status: "estimated" } })).toThrow();
  });

  it("reads the farmer's stated truckloads per field and defaults to none", () => {
    const field = { lineage_root_id: 115, field_survey_id: 115, plot_hectares: 1.2 };
    const parsed = caneValueSchema.parse({ ...payload, fields: [{ ...field, farmer_reported: { truckloads: 3, tonnes: 36 } }, field] });
    expect(parsed.fields[0].farmer_reported).toEqual({ truckloads: 3, tonnes: 36, conversion: "captured" });
    const withheld = caneValueSchema.parse({ ...payload, fields: [{ ...field, farmer_reported: { truckloads: 3, tonnes: null, conversion: "unavailable" } }] });
    expect(withheld.fields[0].farmer_reported).toEqual({ truckloads: 3, tonnes: null, conversion: "unavailable" });
    expect(parsed.fields[1].farmer_reported).toBeNull();
  });

  it("accepts a recorded harvest as a shortfall against the estimate, with its caption", () => {
    const harvest = {
      id: 9, field_survey_id: 115, lineage_root_id: 115, version: 1, crop_year: 2026, crop_year_label: "2026–2027", tonnes: 39.6, tonnes_per_hectare: 33,
      entered_unit: "tonnes", entered_amount: 39.6, truckload_t: null, harvest_date: "2027-03-14", source: "weight_ticket", note: null,
      plot_hectares: 1.2, estimated_tonnes: 48, shortfall_tonnes: 8.4, recorded_by: { name: "M. Santos" }, recorded_at: "2027-03-15T06:10:00.000Z",
    };
    const parsed = caneValueSchema.parse({
      ...payload,
      fields: [{ lineage_root_id: 115, field_survey_id: 115, plot_hectares: 1.2 }],
      actual_loss: { status: "recorded", measure: "shortfall_against_estimate", caption: "Weather, variety and ratoon age also affect harvest", harvests: [harvest] },
    });
    expect(parsed.actual_loss).toMatchObject({ status: "recorded", caption: "Weather, variety and ratoon age also affect harvest" });
    expect(() => caneValueSchema.parse({ ...payload, actual_loss: { status: "recorded", measure: "disease_loss", caption: "x", harvests: [harvest] } })).toThrow();
    expect(() => caneValueSchema.parse({ ...payload, actual_loss: { status: "recorded", measure: "shortfall_against_estimate", caption: "x", harvests: [{ ...harvest, source: "guess" }] } })).toThrow();
  });
});
