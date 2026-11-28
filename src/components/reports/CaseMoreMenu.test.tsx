import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CaseMoreMenu } from "./CaseMoreMenu";

function renderMenu(onSelect = vi.fn()) {
  render(
    <>
      <button type="button">Elsewhere</button>
      <CaseMoreMenu
        items={[
          { key: "print", label: "Print", href: "/print", external: true },
          { key: "fix", label: "Fix", onSelect },
        ]}
      />
    </>,
  );
}

describe("CaseMoreMenu", () => {
  it("opens from a button that reports aria-expanded and lists links and buttons", async () => {
    const user = userEvent.setup();
    renderMenu();
    const trigger = screen.getByRole("button", { name: "More" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: "Print" })).not.toBeInTheDocument();

    await user.click(trigger);

    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "Print" })).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("button", { name: "Fix" })).toBeInTheDocument();
  });

  it("closes on Escape and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    renderMenu();
    const trigger = screen.getByRole("button", { name: "More" });
    await user.click(trigger);
    await user.tab();
    expect(screen.getByRole("link", { name: "Print" })).toHaveFocus();

    await user.keyboard("{Escape}");

    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();
  });

  it("runs the chosen action, closes, and returns focus to the trigger", async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    renderMenu(onSelect);
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(screen.getByRole("button", { name: "Fix" }));

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "More" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: "More" })).toHaveFocus();
  });

  it("closes when focus or a press leaves the menu", async () => {
    const user = userEvent.setup();
    renderMenu();
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(screen.getByRole("button", { name: "More" })).toHaveAttribute("aria-expanded", "false");

    await user.click(screen.getByRole("button", { name: "More" }));
    await user.tab();
    await user.tab();
    await user.tab();
    expect(screen.getByRole("button", { name: "More" })).toHaveAttribute("aria-expanded", "false");
  });
});
