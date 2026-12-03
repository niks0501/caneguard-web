import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { knownBarangays } from "../../domain/locationScope";
import { BarangayPicker } from "./BarangayPicker";

describe("BarangayPicker", () => {
  it("offers all 42 listed barangays", () => {
    const { container } = render(<BarangayPicker value="" onChange={vi.fn()} />);
    expect(knownBarangays).toHaveLength(42);
    expect(container.querySelectorAll("datalist option")).toHaveLength(42);
  });

  it("passes on only an exact listed barangay, in its listed spelling, and clears on empty", async () => {
    const onChange = vi.fn();
    function Controlled() {
      const [value, setValue] = useState("");
      return <BarangayPicker value={value} onChange={(next) => { onChange(next); setValue(next); }} />;
    }
    const user = userEvent.setup();
    render(<Controlled />);
    const input = screen.getByRole("combobox", { name: "Barangay" });

    await user.type(input, "agx");
    expect(onChange).not.toHaveBeenCalled();

    await user.clear(input);
    await user.type(input, `  ${knownBarangays[0].toUpperCase()} `);
    expect(onChange).toHaveBeenLastCalledWith(knownBarangays[0]);

    await user.clear(input);
    expect(onChange).toHaveBeenLastCalledWith("");
  });

  it("asks for a listed barangay after a typo is left, and not before", async () => {
    const user = userEvent.setup();
    render(<BarangayPicker value="" onChange={vi.fn()} />);
    const input = screen.getByRole("combobox", { name: "Barangay" });
    await user.type(input, "Nowhere");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.tab();
    expect(screen.getByRole("alert")).toHaveTextContent("Pick a barangay from the list.");
    expect(input).toHaveAttribute("aria-invalid", "true");
  });

  it("follows an outside change, such as Clear filters", async () => {
    function Harness() {
      const [value, setValue] = useState(knownBarangays[1]);
      return (<><BarangayPicker value={value} onChange={setValue} /><button type="button" onClick={() => setValue("")}>Clear</button></>);
    }
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.getByRole("combobox", { name: "Barangay" })).toHaveValue(knownBarangays[1]);
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByRole("combobox", { name: "Barangay" })).toHaveValue("");
  });
});
