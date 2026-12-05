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

  it("opens and closes caution details", async () => {
    const user = userEvent.setup({ delay: null });
    render(<CaseAttentionStrip items={items} />);
    await user.click(screen.getByRole("button", { name: "2 cautions" }));
    const dialog = screen.getByRole("dialog", { name: "2 cautions" });
    expect(within(dialog).getByText("Cautions: Location unconfirmed")).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByText("Cautions: Location unconfirmed")).not.toBeInTheDocument();
  });

  it("keeps the next alert accessible when the lead goes away", async () => {
    const user = userEvent.setup({ delay: null });
    const { rerender } = render(<CaseAttentionStrip items={items} />);
    rerender(<CaseAttentionStrip items={items.slice(1)} />);
    await user.click(screen.getByRole("button", { name: "Handoff note" }));
    expect(screen.getByRole("dialog", { name: "Handoff note" })).toHaveTextContent("Ana stepped away.");
  });
});
