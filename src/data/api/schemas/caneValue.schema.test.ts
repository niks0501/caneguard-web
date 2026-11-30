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

  it("never accepts a loss figure: actual_loss can only be not_recorded", () => {
    expect(() => caneValueSchema.parse({ ...payload, actual_loss: { status: "estimated" } })).toThrow();
  });
});
