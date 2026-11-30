import { useEffect, useRef, useState, type FocusEvent } from "react";
import { CheckCircle2, X } from "lucide-react";

const DEFAULT_DISMISS_MS = 8000;

export interface ToastAction {
  /** Short verb for the button: "Undo", "Open". */
  label: string;
  onAction: () => void;
}

export interface ToastProps {
  message: string;
  onDismiss: () => void;
  autoDismissMs?: number;
  /** Optional follow-up on the message, such as Undo or Open. Running it dismisses the toast. */
  action?: ToastAction;
  /**
   * Set when a `ToastRegion` hosts the toast: the region is the one live
   * region, so the toast drops its own `role` and stacks instead of floating.
   */
  inRegion?: boolean;
}

/**
 * Floating success message for a save that keeps the reviewer on the case.
 * It sits above the page instead of pushing content down, and clears itself
 * so it never needs dismissing to keep reading. The clock stops while the
 * pointer or keyboard focus is on it, and restarts when they leave.
 */
export function Toast({
  message,
  onDismiss,
  autoDismissMs = DEFAULT_DISMISS_MS,
  action,
  inRegion = false,
}: ToastProps) {
  const onDismissRef = useRef(onDismiss);
  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;

  useEffect(() => {
    if (autoDismissMs <= 0 || paused) return;
    const timer = window.setTimeout(() => onDismissRef.current(), autoDismissMs);
    return () => window.clearTimeout(timer);
  }, [autoDismissMs, message, paused]);

  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
  };

  return (
    <div
      className={inRegion ? "review-toast review-toast--stacked" : "review-toast"}
      role={inRegion ? undefined : "status"}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={onBlur}
    >
      <CheckCircle2 aria-hidden="true" />
      <span>{message}</span>
      {action ? (
        <button
          type="button"
          className="review-toast__action"
          onClick={() => {
            action.onAction();
            onDismiss();
          }}
        >
          {action.label}
        </button>
      ) : null}
      <button
        type="button"
        className="review-toast__dismiss"
        aria-label="Dismiss saved message"
        onClick={onDismiss}
      >
        <X aria-hidden="true" />
      </button>
    </div>
  );
}
