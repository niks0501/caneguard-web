import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CropFactsGroup, FactGroup } from "./CaseFactGroups";

describe("FactGroup", () => {
  it("shows filled fields and folds empty ones into one Not provided line", () => {
    render(
      <FactGroup
        title="Farm"
        fields={[
          { label: "Farmer or farm owner", short: "farmer or owner", value: "Juan" },
          { label: "Farm reference", short: "farm reference", value: null },
        ]}
      />,
    );
    const group = screen.getByRole("region", { name: "Farm" });
    expect(within(group).getByText("Juan")).toBeInTheDocument();
    expect(within(group).queryByText("Farm reference")).not.toBeInTheDocument();
    expect(within(group).getByText("Not provided: farm reference")).toBeInTheDocument();
  });

  it("omits the Not provided line when every field is filled", () => {
    render(<FactGroup title="Farm" fields={[{ label: "Farm reference", short: "farm reference", value: "NSG-1" }]} />);
    expect(screen.queryByText(/Not provided/)).not.toBeInTheDocument();
  });
});

describe("CropFactsGroup", () => {
  it("is the Crop group and renders its action slot in the header", () => {
    render(
      <CropFactsGroup
        fields={[{ label: "Crop age", short: "crop age", value: null }]}
        action={<button type="button">Ask reporter</button>}
      />,
    );
    const group = screen.getByRole("region", { name: "Crop" });
    expect(within(group).getByRole("button", { name: "Ask reporter" })).toBeInTheDocument();
    expect(within(group).getByText("Not provided: crop age")).toBeInTheDocument();
  });

  it("renders no action wrapper when none is given", () => {
    render(<CropFactsGroup fields={[]} />);
    expect(document.querySelector(".fact-group__action")).toBeNull();
  });
});
