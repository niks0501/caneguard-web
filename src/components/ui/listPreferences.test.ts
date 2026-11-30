import { beforeEach, describe, expect, it } from "vitest";
import {
  LIST_PREFERENCES_STORAGE_KEY,
  LIST_PREFERENCES_VERSION,
  parseListPreferences,
  readListPreferences,
  saveListPreferences,
} from "./listPreferences";

beforeEach(() => window.localStorage.clear());

describe("listPreferences", () => {
  it("round-trips tab and sort per list", () => {
    saveListPreferences("accounts", { tab: "farmers", sort: "-created_at" });
    saveListPreferences("requests", { sort: "name" });
    expect(readListPreferences("accounts")).toEqual({ tab: "farmers", sort: "-created_at" });
    expect(readListPreferences("requests")).toEqual({ sort: "name" });
    expect(readListPreferences("other")).toEqual({});
  });

  it("merges a patch and forgets a field on null", () => {
    saveListPreferences("accounts", { tab: "farmers", sort: "name" });
    saveListPreferences("accounts", { sort: null });
    expect(readListPreferences("accounts")).toEqual({ tab: "farmers" });
  });

  it("stores only tab and sort, never search or filters", () => {
    saveListPreferences("accounts", {
      tab: "web",
      q: "maria",
      status: "active",
    } as never);
    const raw = JSON.parse(window.localStorage.getItem(LIST_PREFERENCES_STORAGE_KEY) ?? "{}");
    expect(raw.lists.accounts).toEqual({ tab: "web" });
  });

  it("falls back to nothing remembered for corrupt data", () => {
    window.localStorage.setItem(LIST_PREFERENCES_STORAGE_KEY, "{not json");
    expect(readListPreferences("accounts")).toEqual({});
    window.localStorage.setItem(LIST_PREFERENCES_STORAGE_KEY, "[]");
    expect(readListPreferences("accounts")).toEqual({});
  });

  it("falls back for a stale version", () => {
    window.localStorage.setItem(
      LIST_PREFERENCES_STORAGE_KEY,
      JSON.stringify({ version: LIST_PREFERENCES_VERSION + 1, lists: { accounts: { tab: "web" } } }),
    );
    expect(readListPreferences("accounts")).toEqual({});
  });

  it("drops invalid entries but keeps valid ones", () => {
    expect(
      parseListPreferences({
        version: LIST_PREFERENCES_VERSION,
        lists: {
          a: { tab: "web", sort: "bad value!" },
          b: { tab: 5 },
          c: "nope",
        },
      }),
    ).toEqual({ a: { tab: "web" } });
  });

  it("works without storage", () => {
    expect(readListPreferences("accounts", null)).toEqual({});
    expect(() => saveListPreferences("accounts", { tab: "web" }, null)).not.toThrow();
  });
});
