import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export interface CaseMoreMenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  /** Renders a link. Without it the item is a button that calls `onSelect`. */
  href?: string;
  /** Opens the link in a new tab. */
  external?: boolean;
  onSelect?: () => void;
}

/**
 * Disclosure menu for the quiet record actions in the case header: a button
 * with `aria-expanded` and a list of links and buttons. Escape or a click
 * outside closes it, focus leaving it closes it, and Escape or a choice
 * returns focus to the trigger.
 */
export function CaseMoreMenu({
  items,
  label = "More",
  triggerAriaLabel,
  listAriaLabel = "Case actions",
}: {
  items: CaseMoreMenuItem[];
  label?: string;
  /** Names the trigger when its visible text is not enough, e.g. a row's "⋯". */
  triggerAriaLabel?: string;
  /** Names the list of actions. Defaults to the case header's wording. */
  listAriaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePress = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePress);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePress);
  }, [open]);

  if (items.length === 0) return null;

  const closeAndReturnFocus = () => {
    triggerRef.current?.focus();
    setOpen(false);
  };

  return (
    <div
      ref={rootRef}
      className="case-more"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        closeAndReturnFocus();
      }}
      onBlur={(event) => {
        if (open && !rootRef.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="button button--secondary case-more__trigger"
        aria-label={triggerAriaLabel}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        {label}
        <ChevronDown aria-hidden="true" />
      </button>
      {open ? (
        <ul id={listId} className="case-more__list" aria-label={listAriaLabel}>
          {items.map((item) => (
            <li key={item.key}>
              {item.href ? (
                <a
                  className="case-more__item"
                  href={item.href}
                  {...(item.external ? { target: "_blank", rel: "noreferrer" } : {})}
                  onClick={closeAndReturnFocus}
                >
                  {item.icon}
                  {item.label}
                </a>
              ) : (
                <button
                  type="button"
                  className="case-more__item"
                  onClick={() => {
                    closeAndReturnFocus();
                    item.onSelect?.();
                  }}
                >
                  {item.icon}
                  {item.label}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
