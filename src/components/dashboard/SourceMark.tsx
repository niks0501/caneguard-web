import { useEffect, useState, type ReactNode } from "react";

/** Keep the reading available on touch and let Escape dismiss hover even without focus. */
export function SourceMark({ className, reading, help, children }: {
  className: string;
  reading: string;
  help: string;
  children: ReactNode;
}) {
  const [placement, setPlacement] = useState<"above" | "below" | null>(null);
  function show(mark: HTMLElement) {
    const box = mark.getBoundingClientRect();
    setPlacement(box.top > window.innerHeight - box.bottom ? "above" : "below");
  }

  useEffect(() => {
    if (!placement) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPlacement(null);
    };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [placement]);

  return (
    <div
      className="source-mark"
      onMouseEnter={(event) => show(event.currentTarget)}
      onMouseLeave={() => setPlacement(null)}
    >
      <div
        className={className}
        role="img"
        tabIndex={0}
        aria-label={reading}
        aria-description={help}
        onFocus={(event) => show(event.currentTarget)}
        onBlur={() => setPlacement(null)}
      >
        {children}
      </div>
      {placement ? (
        <div className="source-tip" data-placement={placement} role="tooltip">{reading}. {help}</div>
      ) : null}
    </div>
  );
}
