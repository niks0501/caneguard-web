import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { CaseAttentionStrip } from "./CaseAttentionStrip";

const items = [
  { id: "lock", chip: "Read-only", content: <p role="status">Being reviewed by Maria.</p> },
  { id: "handoff", chip: "Handoff note", content: <p role="status">Ana stepped away.</p> },
  { id: "cautions", chip: "2 cautions", content: <p role="status">Cautions: Location unconfirmed</p> },
];

describe("CaseAttentionStrip", () => {
  it("renders nothing when there is nothing to show", () => {
    const { container } = render(<CaseAttentionStrip items={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the first item in full and the rest as chips, in the order given", () => {
    render(<CaseAttentionStrip items={items} />);
    const strip = screen.getByRole("region", { name: "Case cautions" });

    expect(within(strip).getByText("Being reviewed by Maria.")).toBeInTheDocument();
    expect(within(strip).queryByText("Ana stepped away.")).not.toBeInTheDocument();
    const chips = within(strip).getAllByRole("button").map((chip) => chip.textContent);
    expect(chips).toEqual(["Handoff note", "2 cautions"]);
  });

  it("expands and collapses a chip in place", async () => {
    const user = userEvent.setup();
    render(<CaseAttentionStrip items={items} />);
    const chip = screen.getByRole("button", { name: "2 cautions" });
    expect(chip).toHaveAttribute("aria-expanded", "false");

    await user.click(chip);
    expect(chip).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Cautions: Location unconfirmed")).toBeInTheDocument();

    await user.click(chip);
    expect(screen.queryByText("Cautions: Location unconfirmed")).not.toBeInTheDocument();
  });

  it("promotes the next item to the lead when the lead goes away", () => {
    const { rerender } = render(<CaseAttentionStrip items={items} />);
    rerender(<CaseAttentionStrip items={items.slice(1)} />);
    expect(screen.getByText("Ana stepped away.")).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
});
