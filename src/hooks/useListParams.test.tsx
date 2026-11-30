import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import { z } from "zod";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveListPreferences } from "../components/ui/listPreferences";
import { parseListParams, useListParams } from "./useListParams";

const schema = z.object({
  tab: z.enum(["web", "field", "farmers"]).default("web"),
  q: z.string().max(120).default(""),
  status: z.enum(["active", "invited"]).optional(),
  sort: z.enum(["name", "-created_at"]).default("name"),
  page: z.coerce.number().int().min(1).default(1),
});

describe("parseListParams", () => {
  it("parses present values and defaults the rest", () => {
    const { values } = parseListParams(
      schema,
      new URLSearchParams("tab=farmers&q=ana&status=active&page=3"),
    );
    expect(values).toEqual({ tab: "farmers", q: "ana", status: "active", sort: "name", page: 3 });
    expect(parseListParams(schema, new URLSearchParams()).values).toEqual({
      tab: "web", q: "", status: undefined, sort: "name", page: 1,
    });
  });

  it("falls back per key when a value is invalid", () => {
    const parsed = parseListParams(schema, new URLSearchParams("tab=nope&status=zzz&page=-4&sort=-created_at"));
    expect(parsed.values).toEqual({ tab: "web", q: "", status: undefined, sort: "-created_at", page: 1 });
    expect(parsed.invalidKeys.sort()).toEqual(["page", "status", "tab"]);
  });

  it("treats a blank value as absent", () => {
    expect(parseListParams(schema, new URLSearchParams("tab=&page=%20")).values.tab).toBe("web");
  });

  it("lets a valid stored override replace the default, and the URL win over it", () => {
    const overrides = { tab: "field", sort: "-created_at" };
    expect(parseListParams(schema, new URLSearchParams(), overrides).values).toMatchObject({ tab: "field", sort: "-created_at" });
    expect(parseListParams(schema, new URLSearchParams("tab=farmers"), overrides).values.tab).toBe("farmers");
    expect(parseListParams(schema, new URLSearchParams(), { tab: "bogus" }).values.tab).toBe("web");
  });
});

function Harness({ memoryKey }: { memoryKey?: string }) {
  const list = useListParams(schema, { memoryKey });
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <div>
      <output data-testid="url">{location.search}</output>
      <output data-testid="values">{JSON.stringify(list.params)}</output>
      <output data-testid="active">{String(list.hasActiveFilters)}</output>
      <input aria-label="search" value={list.search} onChange={(e) => list.setSearch(e.target.value)} />
      <button onClick={() => list.setParams({ status: "active" })}>status</button>
      <button onClick={() => list.setParams({ tab: "farmers" })}>tab</button>
      <button onClick={() => list.setParams({ sort: "-created_at" })}>sort</button>
      <button onClick={() => list.setPage(3)}>page3</button>
      <button onClick={() => list.clearFilters()}>clear</button>
      <button onClick={() => navigate(-1)}>back</button>
    </div>
  );
}

const renderAt = (url: string, memoryKey?: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Harness memoryKey={memoryKey} />
    </MemoryRouter>,
  );
const url = () => screen.getByTestId("url").textContent;
const values = () => JSON.parse(screen.getByTestId("values").textContent ?? "{}");
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("useListParams", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
  });
  afterEach(() => vi.useRealTimers());

  it("reads state from the URL with an invalid value falling back", () => {
    renderAt("/?tab=farmers&status=bad&page=2");
    expect(values()).toMatchObject({ tab: "farmers", page: 2 });
    expect(values().status).toBeUndefined();
  });

  it("resets the page to 1 when a filter, tab or sort changes", () => {
    renderAt("/?page=4&tab=field");
    click("status");
    expect(url()).toBe("?tab=field&status=active");
    click("page3");
    expect(values().page).toBe(3);
    click("sort");
    expect(values().page).toBe(1);
    expect(url()).not.toContain("page=");
    click("page3");
    click("tab");
    expect(values().page).toBe(1);
  });

  it("keeps the page when only the page changes, and drops defaults from the URL", () => {
    renderAt("/");
    click("page3");
    expect(url()).toBe("?page=3");
  });

  it("debounces search by 300 ms, replaces history, and resets the page", () => {
    renderAt("/?page=5");
    const input = screen.getByLabelText("search");
    fireEvent.change(input, { target: { value: "an" } });
    fireEvent.change(input, { target: { value: "ana" } });
    act(() => vi.advanceTimersByTime(299));
    expect(url()).toBe("?page=5");
    act(() => vi.advanceTimersByTime(1));
    expect(url()).toBe("?q=ana");
    expect(values().page).toBe(1);
    // replace: Back leaves the list instead of stepping through "ana"
    click("back");
    expect(url()).toBe("?q=ana");
  });

  it("pushes history for filters so Back restores the previous view", () => {
    renderAt("/?tab=field");
    click("status");
    expect(url()).toBe("?tab=field&status=active");
    click("back");
    expect(url()).toBe("?tab=field");
  });

  it("clears filters back to the default, keeping the tab, and clears the search box", () => {
    renderAt("/?tab=farmers&q=ana&status=active&sort=-created_at&page=2");
    expect(screen.getByTestId("active").textContent).toBe("true");
    click("clear");
    expect(url()).toBe("?tab=farmers");
    expect(screen.getByLabelText("search")).toHaveValue("");
    expect(screen.getByTestId("active").textContent).toBe("false");
  });

  it("adopts an external URL change over a stale debounce", () => {
    renderAt("/?q=old");
    click("status");
    const input = screen.getByLabelText("search");
    fireEvent.change(input, { target: { value: "typing" } });
    click("clear"); // the URL changes from outside before the debounce fires
    expect(input).toHaveValue("");
    act(() => vi.advanceTimersByTime(1000));
    expect(url()).toBe("");
  });

  it("uses the remembered tab and sort only when the URL lacks them", () => {
    saveListPreferences("accounts", { tab: "field", sort: "-created_at" });
    renderAt("/", "accounts");
    expect(values()).toMatchObject({ tab: "field", sort: "-created_at" });
    expect(url()).toBe("");
  });

  it("lets the URL win over a remembered value", () => {
    saveListPreferences("accounts", { tab: "field" });
    renderAt("/?tab=farmers", "accounts");
    expect(values().tab).toBe("farmers");
  });

  it("remembers tab and sort when they change, but never search or filters", () => {
    renderAt("/", "accounts");
    click("tab");
    click("sort");
    click("status");
    fireEvent.change(screen.getByLabelText("search"), { target: { value: "ana" } });
    act(() => vi.advanceTimersByTime(300));
    const stored = JSON.parse(window.localStorage.getItem("caneguard.list.preferences") ?? "{}");
    expect(stored.lists.accounts).toEqual({ tab: "farmers", sort: "-created_at" });
  });

  it("ignores corrupt remembered data", () => {
    window.localStorage.setItem("caneguard.list.preferences", "{oops");
    renderAt("/", "accounts");
    expect(values()).toMatchObject({ tab: "web", sort: "name" });
  });
});
