import { Ellipsis } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

export interface NotificationMenuItem {
  key: string;
  label: string;
  onSelect: () => void;
}

/**
 * Menu-button pattern: the button has aria-haspopup, ArrowDown/ArrowUp open
 * it, arrows/Home/End move between items and Escape closes it and returns
 * focus to the button.
 */
export function NotificationMenu({
  label,
  items,
  tabIndex,
}: {
  label: string;
  items: NotificationMenuItem[];
  tabIndex: number;
}) {
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [focusTarget, setFocusTarget] = useState<"first" | "last">("first");

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }, []);

  const menuItems = () =>
    Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

  useEffect(() => {
    if (!open) return;
    const elements = menuItems();
    (focusTarget === "last" ? elements[elements.length - 1] : elements[0])?.focus();
  }, [open, focusTarget]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const openWith = (target: "first" | "last") => {
    setFocusTarget(target);
    setOpen(true);
  };

  const onButtonKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      openWith("first");
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      openWith("last");
    } else if (event.key === "Escape" && open) {
      event.stopPropagation();
      close(true);
    }
  };

  const onMenuKeyDown = (event: ReactKeyboardEvent) => {
    const elements = menuItems();
    const index = elements.indexOf(document.activeElement as HTMLElement);
    let next: number;
    if (event.key === "ArrowDown") next = (index + 1) % elements.length;
    else if (event.key === "ArrowUp") next = (index - 1 + elements.length) % elements.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = elements.length - 1;
    else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    } else if (event.key === "Tab") {
      setOpen(false);
      return;
    } else return;
    event.preventDefault();
    elements[next].focus();
  };

  return (
    <div className="notification-menu" ref={rootRef}>
      <button
        ref={buttonRef}
        className="notification-menu__button"
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        tabIndex={tabIndex}
        onClick={() => (open ? close(false) : openWith("first"))}
        onKeyDown={onButtonKeyDown}
      >
        <Ellipsis aria-hidden="true" />
      </button>
      {open ? (
        <div
          className="notification-menu__list"
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
        >
          {items.map((item) => (
            <button
              key={item.key}
              className="notification-menu__item"
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                close(true);
                item.onSelect();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
