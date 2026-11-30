import { useEffect, type RefObject } from "react";
import { isEditableTarget } from "../layout/useGoToNotificationsShortcut";

/**
 * "/" focuses the list's search box, like "g n" opens notifications. It stays
 * out of the way while typing, with any modifier held, and inside a dialog.
 */
export function useFocusSearchShortcut(inputRef: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.repeat || event.defaultPrevented) return;
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) return;
      if (event.target instanceof Element && event.target.closest('[role="dialog"]')) return;
      const input = inputRef.current;
      if (!input) return;
      event.preventDefault();
      input.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [inputRef]);
}
