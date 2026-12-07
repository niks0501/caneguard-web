import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const stops = [
  { selector: ".review-evidence__photo", title: "Start with the photo and symptoms", body: "Compare the submitted photo, possible condition and reporter observations." },
  { selector: ".evidence-tabs__list", title: "Open details when you need them", body: "Use these tabs to inspect case details, visits, maps and history." },
  { selector: ".review-decision-flow", title: "Decide beside the evidence", body: "Choose an action, record your finding and confirm your decision here." },
];

const cardWidthFor = () => Math.min(320, window.innerWidth - 32);
const fitsRight = (rect: DOMRect) => rect.right + cardWidthFor() + 24 < window.innerWidth;
const hasSideRoom = (rect: DOMRect) => fitsRight(rect) || rect.left - cardWidthFor() - 12 >= 16;

// Beside the target when there is room; otherwise below it, above it, or pinned to the bottom.
function placeCard(rect: DOMRect | null, height: number) {
  const width = cardWidthFor();
  if (!rect) return { width, left: 16, top: 16 };
  const clampTop = (top: number) => Math.max(16, Math.min(top, window.innerHeight - height - 16));
  if (hasSideRoom(rect)) return { width, left: fitsRight(rect) ? rect.right + 12 : rect.left - width - 12, top: clampTop(rect.top) };
  const left = Math.max(16, Math.min(rect.left, window.innerWidth - width - 16));
  const below = rect.bottom + 12;
  const above = rect.top - 12 - height;
  const top = below + height + 16 <= window.innerHeight ? below : above >= 16 ? above : window.innerHeight;
  return { width, left, top: clampTop(top) };
}

export function CaseReviewTour({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0);
  const [{ rect, cardHeight }, setLayout] = useState<{ rect: DOMRect | null; cardHeight: number }>({ rect: null, cardHeight: 0 });
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const selectedTab = document.querySelector<HTMLButtonElement>('.evidence-tabs__list [role="tab"][aria-selected="true"]');
    const evidenceTab = document.querySelector<HTMLButtonElement>('.evidence-tabs__list [role="tab"]');
    evidenceTab?.click();
    panel.current?.focus();
    return () => {
      if (selectedTab?.isConnected && selectedTab !== evidenceTab) selectedTab.click();
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => {
    const target = () => document.querySelector(stops[step].selector);
    const box = target()?.getBoundingClientRect();
    if (box) {
      const headerBottom = document.querySelector(".app-header")?.getBoundingClientRect().bottom ?? 0;
      // Beside the card the top of the target is enough; stacked, the card has to fit under it.
      const needed = hasSideRoom(box) ? box.top + 120 : box.bottom + (panel.current?.offsetHeight ?? 0) + 28;
      if (box.top < headerBottom || needed > window.innerHeight) window.scrollBy({ top: box.top - headerBottom - 16 });
    }
    // The target can move without a scroll or resize event (the case header shrinks), so check each frame.
    let last = "";
    let frame = requestAnimationFrame(function track() {
      const rect = target()?.getBoundingClientRect() ?? null;
      const cardHeight = panel.current?.offsetHeight ?? 0;
      const next = [rect?.left, rect?.top, rect?.width, rect?.height, cardHeight, window.innerWidth, window.innerHeight].join();
      if (next !== last) { last = next; setLayout({ rect, cardHeight }); }
      frame = requestAnimationFrame(track);
    });
    return () => cancelAnimationFrame(frame);
  }, [step]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); closeRef.current(); }
      if (event.key === "ArrowLeft") { event.preventDefault(); setStep((current) => Math.max(0, current - 1)); }
      if (event.key === "ArrowRight") { event.preventDefault(); setStep((current) => Math.min(stops.length - 1, current + 1)); }
      if (event.key === "Tab" && panel.current) {
        const buttons = Array.from(panel.current.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
        if (!buttons.length) return;
        if (!panel.current.contains(document.activeElement) || document.activeElement === panel.current) {
          event.preventDefault();
          (event.shiftKey ? buttons[buttons.length - 1] : buttons[0]).focus();
        } else if (event.shiftKey && document.activeElement === buttons[0]) { event.preventDefault(); buttons[buttons.length - 1].focus(); }
        else if (!event.shiftKey && document.activeElement === buttons[buttons.length - 1]) { event.preventDefault(); buttons[0].focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const stop = stops[step];
  const { width: cardWidth, left: cardLeft, top: cardTop } = placeCard(rect, cardHeight);
  return createPortal(<div className="case-tour" role="presentation">
    {rect ? <div className="case-tour__spotlight" aria-hidden="true" style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }} /> : <div className="case-tour__scrim" aria-hidden="true" />}
    <div className="case-tour__card" role="dialog" aria-modal="true" aria-labelledby="case-tour-title" tabIndex={-1} ref={panel} style={{ top: cardTop, left: cardLeft, width: cardWidth }}>
      <div className="case-tour__progress"><span>Step {step + 1} of {stops.length}</span><span aria-hidden="true">{stops.map((item, index) => <i key={item.title} className={index === step ? "is-current" : ""} />)}</span></div>
      <h2 id="case-tour-title">{stop.title}</h2>
      <p>{stop.body}</p>
      <div className="case-tour__actions">
        <button type="button" className="button button--quiet" onClick={onClose}>Skip</button>
        <div>{step > 0 ? <button type="button" className="button button--secondary" onClick={() => setStep(step - 1)}>Back</button> : null}
          <button type="button" className="button button--primary" onClick={() => step === stops.length - 1 ? onClose() : setStep(step + 1)}>{step === stops.length - 1 ? "Done" : "Next"}</button>
        </div>
      </div>
    </div>
  </div>, document.body);
}
