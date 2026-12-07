import { describe, expect, it } from "vitest";
import { DEFAULT_FIELD_MAP_FILTERS } from "./fieldMapStatus";
import { parseFieldMapFilters, writeFieldMapFilters } from "./fieldMapUrlState";

describe("field map url state", () => {
  it("defaults missing and invalid values to confirmed status", () => {
    expect(parseFieldMapFilters(new URLSearchParams())).toEqual(DEFAULT_FIELD_MAP_FILTERS);
    expect(parseFieldMapFilters(new URLSearchParams("fm_status=bogus&fm_period=5"))).toEqual(DEFAULT_FIELD_MAP_FILTERS);
  });
  it("parses valid values including explicit all status", () => {
    expect(parseFieldMapFilters(new URLSearchParams("fm_inspector=u1&fm_status=waiting&fm_period=30"))).toEqual({
      inspector: "u1", status: "waiting", period: "30",
    });
    expect(parseFieldMapFilters(new URLSearchParams("fm_status=all"))).toEqual({
      inspector: "all", status: "all", period: "all",
    });
  });
  it("writes only non-default values and preserves other params", () => {
    const next = writeFieldMapFilters(
      new URLSearchParams("view=boundaries&boundary=4&report=r&fm_period=7"),
      { inspector: "u1", status: "confirmed", period: "all" },
    );
    expect(next.toString()).toBe("view=boundaries&boundary=4&report=r&fm_inspector=u1");

    const allStatus = writeFieldMapFilters(
      new URLSearchParams("view=boundaries"),
      { inspector: "all", status: "all", period: "all" },
    );
    expect(allStatus.toString()).toBe("view=boundaries&fm_status=all");
  });

  it("parses and writes overlaps status and fm_q search query", () => {
    expect(parseFieldMapFilters(new URLSearchParams("fm_status=overlaps&fm_q=Lot+7"))).toEqual({
      inspector: "all",
      status: "overlaps",
      period: "all",
      search: "Lot 7",
    });

    const written = writeFieldMapFilters(
      new URLSearchParams("view=boundaries"),
      { inspector: "all", status: "overlaps", period: "all", search: "Lot 7" },
    );
    expect(written.get("fm_status")).toBe("overlaps");
    expect(written.get("fm_q")).toBe("Lot 7");

    const cleared = writeFieldMapFilters(written, DEFAULT_FIELD_MAP_FILTERS);
    expect(cleared.has("fm_status")).toBe(false);
    expect(cleared.has("fm_q")).toBe(false);
  });
});
