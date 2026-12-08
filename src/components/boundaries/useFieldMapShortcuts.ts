import { useEffect, useRef } from "react";
import { isEditableTarget } from "../layout/useGoToNotificationsShortcut";

const PREVIOUS_KEYS = new Set(["ArrowUp", "ArrowLeft", "k", "K"]);
const NEXT_KEYS = new Set(["ArrowDown", "ArrowRight", "j", "J"]);

interface FieldMapShortcuts {
  onPrevious: () => void;
  onNext: () => void;
  onReview: () => void;
  onClose: () => void;
}

/**
 * Keys for the open field map panel: arrows or J/K step plots, Enter reviews
 * the case, Esc closes. They stay out of the way while typing, with a modifier
 * held, inside a dialog or menu, and wherever the key already does something.
 */
export function useFieldMapShortcuts(active: boolean, shortcuts: FieldMapShortcuts) {
  const latest = useRef(shortcuts);
  useEffect(() => {
    latest.current = shortcuts;
  });

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[role="dialog"], [role="menu"]')) return;
      if (document.querySelector('[aria-modal="true"]')) return;

      if (event.key === "Escape") {
        event.preventDefault();
        latest.current.onClose();
        return;
      }
      if (event.key === "Enter") {
        // Buttons and links keep their own Enter. The one exception is the
        // already-selected plot's name in the list, where it would do nothing.
        const selectedRowName = target?.matches('.boundaries-list__select[aria-pressed="true"]');
        if (event.repeat || (!selectedRowName && target?.closest('a, button, summary, [role="button"]'))) return;
        event.preventDefault();
        latest.current.onReview();
        return;
      }
      const previous = PREVIOUS_KEYS.has(event.key);
      if (!previous && !NEXT_KEYS.has(event.key)) return;
      // A focused map pans with the arrow keys; J and K still step.
      if (event.key.startsWith("Arrow") && target?.closest(".maplibregl-map")) return;
      event.preventDefault();
      if (previous) latest.current.onPrevious();
      else latest.current.onNext();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active]);
}
