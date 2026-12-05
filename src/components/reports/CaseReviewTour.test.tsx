import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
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
