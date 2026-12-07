import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CaseReviewTour } from "./CaseReviewTour";

describe("approved case review guide", () => {
  it("guides a reviewer through three stops and closes with Escape", async () => {
    const user = userEvent.setup({ delay: null });
    const close = vi.fn();
    render(<><div className="review-evidence__photo">Submitted photo</div><div className="evidence-tabs__list">Evidence tabs</div><div className="review-decision-flow">Decision</div><CaseReviewTour onClose={close} /></>);
    expect(screen.getByRole("dialog", { name: "Start with the photo and symptoms" })).toHaveFocus();
    await user.keyboard("{Shift>}{Tab}{/Shift}");
    expect(screen.getByRole("button", { name: "Next" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("dialog", { name: "Open details when you need them" })).toBeInTheDocument();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("dialog", { name: "Decide beside the evidence" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(close).toHaveBeenCalledOnce();
  });
});

// Intent: the Step 1 highlight and card stay aligned across screen sizes. The DOM test
// environment has no layout, so the boxes below are readings taken from a real browser.
describe("case review guide placement", () => {
  afterEach(() => {
    document.querySelectorAll("body > .review-evidence__photo").forEach((node) => node.remove());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function openGuide(viewport: { width: number; height: number }, photo: { x: number; y: number; width: number; height: number }) {
    vi.stubGlobal("innerWidth", viewport.width);
    vi.stubGlobal("innerHeight", viewport.height);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(294);
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
    const target = document.body.appendChild(document.createElement("div"));
    target.className = "review-evidence__photo";
    const box = { ...photo };
    vi.spyOn(target, "getBoundingClientRect").mockImplementation(() => new DOMRect(box.x, box.y, box.width, box.height));
    render(<CaseReviewTour onClose={() => {}} />);
    const spotlight = () => document.querySelector<HTMLElement>(".case-tour__spotlight");
    return { box, scrollBy, spotlight, card: screen.getByRole("dialog") };
  }

  it("keeps the highlight on the photo when the case header shrinks without a scroll or resize", async () => {
    const guide = openGuide({ width: 1280, height: 800 }, { x: 24, y: 448, width: 536, height: 402 });
    await vi.waitFor(() => expect(guide.spotlight()?.style.top).toBe("448px"));
    guide.box.y = 394;
    await vi.waitFor(() => expect(guide.spotlight()?.style.top).toBe("394px"));
  });

  it("keeps the whole card on screen when the photo sits low", async () => {
    const guide = openGuide({ width: 1024, height: 768 }, { x: 24, y: 540, width: 470, height: 380 });
    await vi.waitFor(() => expect(guide.card.style.top).toBe("458px"));
  });

  it("scrolls a below-the-fold photo into view and puts the card under it on a phone", async () => {
    const guide = openGuide({ width: 390, height: 844 }, { x: 16, y: 776, width: 358, height: 402 });
    expect(guide.scrollBy).toHaveBeenCalledWith({ top: 760 });
    guide.box.y = 16;
    await vi.waitFor(() => expect(guide.card.style.top).toBe("430px"));
  });
});
