import { useEffect } from "react";
import { useNavigate } from "react-router";
import { routes } from "../../app/routes";

/** How long "g" waits for "n" before the sequence is dropped. */
export const SHORTCUT_SEQUENCE_MS = 1500;

const EDITABLE =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

export function isEditableTarget(target: EventTarget | null) {
  return target instanceof Element && target.closest(EDITABLE) !== null;
}

/** "g then n" opens the notifications page. Ignored while typing or with any modifier held. */
export function useGoToNotificationsShortcut() {
  const navigate = useNavigate();

  useEffect(() => {
    let pending: number | null = null;
    const clear = () => {
      if (pending !== null) window.clearTimeout(pending);
      pending = null;
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return clear();
      if (event.repeat || isEditableTarget(event.target)) return clear();

      if (pending !== null) {
        clear();
        if (event.key === "n") {
          event.preventDefault();
          navigate(routes.notifications);
        }
        return;
      }
      if (event.key === "g") {
        pending = window.setTimeout(clear, SHORTCUT_SEQUENCE_MS);
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      clear();
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [navigate]);
}
