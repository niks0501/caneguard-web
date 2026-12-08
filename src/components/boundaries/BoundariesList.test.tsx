import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { FieldSurveyBoundariesData, FieldSurveyBoundaryFeature } from "../../domain/fieldSurvey.types";
import { BoundariesList } from "./BoundariesList";

function feature(
  id: number,
  overrides: Partial<FieldSurveyBoundaryFeature["properties"]> = {},
): FieldSurveyBoundaryFeature {
  return {
    type: "Feature",
    id: String(id),
    geometry: {
      type: "Polygon",
      coordinates: [[[122.95, 10.7], [122.951, 10.7], [122.951, 10.701], [122.95, 10.7]]],
    },
    properties: {
      id,
      capturedAt: "2026-10-04T02:30:12.123456Z",
      areaSqm: 12_000,
      areaSource: "device_reported",
      affectedAreas: [],
      affectedAreaSqm: null,
      affectedAreaMeasurement: "not_measured",
      cases: [],
      inspector: { uuid: "inspector-1", name: "Maria Santos" },
      ...overrides,
    },
  };
}

function renderList(
  features: FieldSurveyBoundaryFeature[],
  props: Partial<Parameters<typeof BoundariesList>[0]> = {},
) {
  const data: FieldSurveyBoundariesData = {
    type: "FeatureCollection",
    features,
    metadata: {
      totalCount: features.length,
      returnedCount: features.length,
      limit: 100,
      truncated: false,
      page: 1,
      pageCount: 1,
    },
  };

  return render(
    <MemoryRouter>
      <BoundariesList data={data} selectedBoundaryId={null} onSelect={vi.fn()} {...props} />
    </MemoryRouter>,
  );
}

describe("BoundariesList", () => {
  it("shows plot area, affected ground area, percentage, confirmed zero, unmeasured, and small patches", () => {
    renderList([
      feature(1, { label: "Plot A", areaSqm: 12_000, affectedAreaSqm: 3_000, affectedAreaMeasurement: "measured" }),
      feature(2, { label: "Plot Unmeasured", areaSqm: 12_000, affectedAreaSqm: 0, affectedAreaMeasurement: "not_measured" }),
      feature(3, { label: "Plot Zero", areaSqm: 12_000, affectedAreaSqm: 0, affectedAreaMeasurement: "measured" }),
      feature(4, { label: "Plot Tiny", areaSqm: 12_000, affectedAreaSqm: 40, affectedAreaMeasurement: "measured" }),
      feature(5, { label: "Plot Small Share", areaSqm: 100_000, affectedAreaSqm: 40, affectedAreaMeasurement: "measured" }),
      feature(6, { label: "Plot Sub Threshold", areaSqm: 100_000, affectedAreaSqm: 1, affectedAreaMeasurement: "measured" }),
    ]);

    const rows = screen.getAllByRole("row").slice(1);
    expect(within(rows[0]).getByText("1.2 ha")).toBeInTheDocument();
    expect(within(rows[0]).getByText("0.3 ha · 25%")).toBeInTheDocument();

    expect(within(rows[1]).getByText("1.2 ha")).toBeInTheDocument();
    expect(within(rows[1]).getByText("Not measured")).toBeInTheDocument();
    expect(within(rows[1]).queryByText("0%")).not.toBeInTheDocument();

    expect(within(rows[2]).getByText("0 ha · 0%")).toBeInTheDocument();
    expect(within(rows[3]).getByText("0.004 ha · 0.33%")).toBeInTheDocument();
    expect(within(rows[4]).getByText("0.004 ha · 0.04%")).toBeInTheDocument();
    expect(within(rows[5]).getByText("0.0001 ha · <0.01%")).toBeInTheDocument();
  });
});

// Intent: the approved Field maps plan - the Case column reviews the primary case,
// counts the others, and a map pick brings its row into view.
describe("BoundariesList case column and row reveal", () => {
  it("shows Review for one case, +N for more, and status text only for none", async () => {
    const user = userEvent.setup();
    const onShowCases = vi.fn();
    renderList([
      feature(1, { label: "One", cases: [{ uuid: "a", referenceCode: "CG-1", link: "confirmed" }] }),
      feature(2, { label: "Three", cases: [
        { uuid: "b", referenceCode: "CG-2", link: "attached" },
        { uuid: "c", referenceCode: "CG-3", link: "confirmed" },
        { uuid: "d", referenceCode: "CG-4", link: "attached" },
      ] }),
      feature(3, { label: "None" }),
    ], { onShowCases });

    const cells = screen.getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell")[1]);
    expect(cells[0]).toHaveTextContent(/^ConfirmedReview CG-1$/);
    expect(cells[1]).toHaveTextContent(/^ConfirmedReview CG-3\+2$/);
    expect(cells[2]).toHaveTextContent(/^Unlinked field map$/);

    await user.click(screen.getByRole("button", { name: "Show all 3 linked cases for Three" }));
    expect(onShowCases).toHaveBeenCalledWith("2");
  });

  it("scrolls only the list to a selected row below its visible part", () => {
    const boxes = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const [top, bottom] = this.tagName === "TR" ? [500, 560] : [0, 300];
      return { top, bottom } as DOMRect;
    });
    try {
      const { container } = renderList([feature(1)], { selectedBoundaryId: "1" });

      expect(container.querySelector(".boundaries-list__scroll")!.scrollTop).toBe(260);
    } finally {
      boxes.mockRestore();
    }
  });
});
