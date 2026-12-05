import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { CaseAttentionStrip } from "./CaseAttentionStrip";

describe("approved compact case alerts", () => {
  it("opens duplicate guidance without removing its action", async () => {
    const user = userEvent.setup({ delay: null });
    render(<CaseAttentionStrip items={[{ id: "duplicate", chip: "2 possible duplicates", content: <button type="button">Compare cases</button> }]} />);
    expect(screen.queryByRole("button", { name: "Compare cases" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "2 possible duplicates" }));
    expect(screen.getByRole("dialog", { name: "2 possible duplicates" })).toContainElement(screen.getByRole("button", { name: "Compare cases" }));
  });
});
