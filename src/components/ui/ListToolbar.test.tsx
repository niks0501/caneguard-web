import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ListState } from "./ListState";
import { ListToolbar } from "./ListToolbar";
import { LoadingState } from "./States";

function Toolbar() {
  return (
    <>
      <ListToolbar
        label="Farmer accounts"
        search={{ value: "", onChange: vi.fn() }}
        filters={<span>filters</span>}
        sort={<span>sort</span>}
        actions={<span>actions</span>}
      />
      <input aria-label="Other field" />
      <textarea aria-label="Note" />
      <select aria-label="Pick">
        <option>a</option>
      </select>
      <div contentEditable suppressContentEditableWarning role="textbox" aria-label="Editor" />
      <div role="dialog" aria-modal="true">
        <button type="button">In dialog</button>
      </div>
      <button type="button">Plain</button>
    </>
  );
}

describe("ListToolbar", () => {
  it("is a search landmark ordered search, filters, sort, actions", () => {
    render(<Toolbar />);
    const toolbar = screen.getByRole("search", { name: "Farmer accounts" });
    expect(Array.from(toolbar.children, (child) => child.className)).toEqual([
      "list-toolbar__search",
      "list-toolbar__filters",
      "list-toolbar__sort",
      "list-toolbar__actions",
    ]);
    expect(toolbar.firstElementChild).toContainElement(screen.getByRole("searchbox"));
  });

  it("focuses search on / and swallows the key", () => {
    render(<Toolbar />);
    const notPrevented = fireEvent.keyDown(screen.getByRole("button", { name: "Plain" }), { key: "/" });
    expect(notPrevented).toBe(false);
    expect(screen.getByRole("searchbox")).toHaveFocus();
  });

  it.each([
    ["input", () => screen.getByLabelText("Other field")],
    ["textarea", () => screen.getByLabelText("Note")],
    ["select", () => screen.getByLabelText("Pick")],
    ["contenteditable", () => screen.getByLabelText("Editor")],
    ["the search box itself", () => screen.getByRole("searchbox")],
  ])("ignores / while focus is in %s", (_name, target) => {
    render(<Toolbar />);
    const element = target();
    element.focus();
    const notPrevented = fireEvent.keyDown(element, { key: "/" });
    expect(notPrevented).toBe(true);
    expect(element).toHaveFocus();
  });

  it("ignores / with a modifier or inside a dialog", () => {
    render(<Toolbar />);
    const plain = screen.getByRole("button", { name: "Plain" });
    fireEvent.keyDown(plain, { key: "/", ctrlKey: true });
    fireEvent.keyDown(plain, { key: "/", metaKey: true });
    fireEvent.keyDown(screen.getByRole("button", { name: "In dialog" }), { key: "/" });
    expect(screen.getByRole("searchbox")).not.toHaveFocus();
  });
});

describe("ListState", () => {
  const base = { isLoading: false, isError: false, isEmpty: false, hasActiveFilters: false, onClear: vi.fn() };

  it("renders nothing while rows show", () => {
    const { container } = render(<ListState {...base} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("offers Clear filters whenever nothing matches", () => {
    const onClear = vi.fn();
    render(<ListState {...base} isEmpty hasActiveFilters onClear={onClear} />);
    expect(screen.getByRole("status")).toHaveAttribute("data-state", "no-results");
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(onClear).toHaveBeenCalled();
  });

  it("marks empty, error and loading states", () => {
    const { rerender } = render(<ListState {...base} isEmpty />);
    expect(screen.getByRole("status")).toHaveAttribute("data-state", "empty");
    rerender(<ListState {...base} isError />);
    expect(screen.getByRole("alert")).toHaveAttribute("data-state", "error");
    rerender(<ListState {...base} isLoading columns={3} />);
    expect(screen.getByRole("status")).toHaveAttribute("data-state", "loading");
  });
});

describe("LoadingState rows", () => {
  it("is busy, labelled off-screen, and matches the column count", () => {
    const { container } = render(<LoadingState variant="rows" columns={5} rows={3} />);
    const region = screen.getByRole("status");
    expect(region).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText("Loading…")).toHaveClass("sr-only");
    expect(container.querySelectorAll(".skeleton-rows__row")).toHaveLength(3);
    expect(container.querySelectorAll(".skeleton-rows__row:first-of-type .skeleton-rows__cell")).toHaveLength(5);
    expect(container.querySelector(".skeleton-rows__row")).toHaveAttribute("aria-hidden", "true");
  });
});
