import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { routes } from "../../app/routes";
import { SHORTCUT_SEQUENCE_MS, useGoToNotificationsShortcut } from "./useGoToNotificationsShortcut";

function Harness() {
  useGoToNotificationsShortcut();
  const location = useLocation();
  return (
    <div>
      <span data-testid="path">{location.pathname}</span>
      <input aria-label="Search" />
      <textarea aria-label="Note" />
      <select aria-label="Pick">
        <option>a</option>
      </select>
      <div contentEditable suppressContentEditableWarning aria-label="Editor" role="textbox" />
      <button type="button">Plain</button>
    </div>
  );
}

const renderHarness = () =>
  render(
    <MemoryRouter initialEntries={["/start"]}>
      <Routes>
        <Route path="*" element={<Harness />} />
      </Routes>
    </MemoryRouter>,
  );

const path = () => screen.getByTestId("path").textContent;

describe("g then n shortcut", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("opens notifications on g then n", () => {
    renderHarness();
    fireEvent.keyDown(document.body, { key: "g" });
    fireEvent.keyDown(document.body, { key: "n" });
    expect(path()).toBe(routes.notifications);
  });

  it("works from a focused button", () => {
    renderHarness();
    const button = screen.getByRole("button", { name: "Plain" });
    fireEvent.keyDown(button, { key: "g" });
    fireEvent.keyDown(button, { key: "n" });
    expect(path()).toBe(routes.notifications);
  });

  it("ignores n without g, and a different second key", () => {
    renderHarness();
    fireEvent.keyDown(document.body, { key: "n" });
    fireEvent.keyDown(document.body, { key: "g" });
    fireEvent.keyDown(document.body, { key: "x" });
    fireEvent.keyDown(document.body, { key: "n" });
    expect(path()).toBe("/start");
  });

  it("drops the sequence after the timeout", () => {
    renderHarness();
    fireEvent.keyDown(document.body, { key: "g" });
    act(() => {
      vi.advanceTimersByTime(SHORTCUT_SEQUENCE_MS + 1);
    });
    fireEvent.keyDown(document.body, { key: "n" });
    expect(path()).toBe("/start");
  });

  it.each([["Search"], ["Note"], ["Pick"], ["Editor"]])("is ignored while focus is in %s", (name) => {
    renderHarness();
    const field = screen.getByLabelText(name);
    fireEvent.keyDown(field, { key: "g" });
    fireEvent.keyDown(field, { key: "n" });
    expect(path()).toBe("/start");
  });

  it("is ignored when focus moves into a field between the two keys", () => {
    renderHarness();
    fireEvent.keyDown(document.body, { key: "g" });
    fireEvent.keyDown(screen.getByLabelText("Search"), { key: "n" });
    expect(path()).toBe("/start");
  });

  it.each(["ctrlKey", "altKey", "metaKey", "shiftKey"])("is ignored with %s held", (modifier) => {
    renderHarness();
    fireEvent.keyDown(document.body, { key: "g", [modifier]: true });
    fireEvent.keyDown(document.body, { key: "n" });
    expect(path()).toBe("/start");

    fireEvent.keyDown(document.body, { key: "g" });
    fireEvent.keyDown(document.body, { key: "n", [modifier]: true });
    expect(path()).toBe("/start");
  });
});
