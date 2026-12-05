import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Modal } from "./Modal";

function NestedDialogs() {
  const [outer, setOuter] = useState(true);
  const [inner, setInner] = useState(false);
  return <Modal title="Advisory library" open={outer} onClose={() => setOuter(false)}>
    <button type="button" onClick={() => setInner(true)}>Edit advisory</button>
    <Modal title="Edit advisory" open={inner} onClose={() => setInner(false)}><label>Title <input /></label></Modal>
  </Modal>;
}

describe("approved case review advisory dialog", () => {
  it("closes only the nested advisory editor on Escape", async () => {
    const user = userEvent.setup({ delay: null });
    render(<NestedDialogs />);
    await user.click(screen.getByRole("button", { name: "Edit advisory" }));
    expect(screen.getByRole("dialog", { name: "Edit advisory" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Edit advisory" })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Advisory library" })).toBeInTheDocument();
  });
});
