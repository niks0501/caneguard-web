import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toast } from "./Toast";
import { ToastProvider } from "./ToastRegion";
import { useToast } from "./toastContext";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("Toast", () => {
  it("dismisses itself after 8 seconds", () => {
    const onDismiss = vi.fn();
    render(<Toast message="Saved" onDismiss={onDismiss} />);
    act(() => vi.advanceTimersByTime(7999));
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("pauses while hovered and restarts on leave", () => {
    const onDismiss = vi.fn();
    render(<Toast message="Saved" onDismiss={onDismiss} />);
    const toast = screen.getByRole("status");
    fireEvent.mouseEnter(toast);
    act(() => vi.advanceTimersByTime(20000));
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.mouseLeave(toast);
    act(() => vi.advanceTimersByTime(8000));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("pauses while focus is inside", () => {
    const onDismiss = vi.fn();
    render(<Toast message="Saved" onDismiss={onDismiss} action={{ label: "Undo", onAction: vi.fn() }} />);
    const undo = screen.getByRole("button", { name: "Undo" });
    fireEvent.focus(undo);
    act(() => vi.advanceTimersByTime(20000));
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.blur(undo);
    act(() => vi.advanceTimersByTime(8000));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("runs the action and dismisses", () => {
    const onAction = vi.fn();
    const onDismiss = vi.fn();
    render(<Toast message="Archived" onDismiss={onDismiss} action={{ label: "Undo", onAction }} />);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("has no action button unless one is given", () => {
    render(<Toast message="Saved" onDismiss={vi.fn()} />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
});

function Trigger({ onUndo }: { onUndo: () => void }) {
  const toast = useToast();
  return (
    <button type="button" onClick={() => toast.show({ message: "Archived", action: { label: "Undo", onAction: onUndo } })}>
      go
    </button>
  );
}

describe("ToastProvider", () => {
  it("hosts toasts in one persistent live region", () => {
    const onUndo = vi.fn();
    render(
      <ToastProvider>
        <Trigger onUndo={onUndo} />
      </ToastProvider>,
    );
    const region = screen.getByRole("status");
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).toBeEmptyDOMElement();

    fireEvent.click(screen.getByRole("button", { name: "go" }));
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(region).toHaveTextContent("Archived");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(region).toBeEmptyDOMElement();
  });

  it("clears a toast after 8 seconds", () => {
    render(
      <ToastProvider>
        <Trigger onUndo={vi.fn()} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "go" }));
    act(() => vi.advanceTimersByTime(8000));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});
