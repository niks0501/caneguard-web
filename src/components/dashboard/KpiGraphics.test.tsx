import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SegmentedBar } from "./SegmentedBar";
import { Sparkline } from "./Sparkline";
import {
  KPI_BANDS,
  kpiBandFillClass,
  kpiBandFillToken,
  kpiBandForIndex,
} from "./kpiBandEncoding";
import { metricSegmentName } from "./metricSegments";

/** One attribute read from every node matching a selector. */
function attrValues(
  container: HTMLElement,
  selector: string,
  attribute: string,
): string[] {
  return Array.from(container.querySelectorAll(selector), (node) =>
    node.getAttribute(attribute) ?? "",
  );
}

describe("KPI graphics", () => {
  it("indexes every band onto one four-step solid ramp", () => {
    // The whole encoding is the shared `--kpi-band-<N>` ramp: four ordered
    // solids, one class and one token per band, cycled by segment index.
    expect(KPI_BANDS).toEqual([1, 2, 3, 4]);
    expect(KPI_BANDS.map(kpiBandFillToken)).toEqual([
      "--kpi-band-1",
      "--kpi-band-2",
      "--kpi-band-3",
      "--kpi-band-4",
    ]);
    expect(KPI_BANDS.map(kpiBandFillClass)).toEqual([
      "kpi-band-fill--1",
      "kpi-band-fill--2",
      "kpi-band-fill--3",
      "kpi-band-fill--4",
    ]);
    // The fifth segment wraps to band 1, so a long split keeps cycling the
    // ramp instead of inventing a fifth fill.
    expect(kpiBandForIndex(0)).toBe(1);
    expect(kpiBandForIndex(3)).toBe(4);
    expect(kpiBandForIndex(4)).toBe(1);
  });

  it("names every segment of a bar in text, so the split never rests on colour", () => {
    const { container } = render(
      <SegmentedBar
        label="Field-validation schedule"
        segments={[
          { label: "Past target date", count: 1 },
          { label: "Scheduled ahead", count: 2 },
        ]}
      />,
    );

    expect(
      screen.getByRole("img", {
        name: "Field-validation schedule: Past target date 1 report, Scheduled ahead 2 reports",
      }),
    ).toBeInTheDocument();
    const segments = container.querySelectorAll(".kpi-bar__segment");
    expect(segments).toHaveLength(2);
    // Proportional widths come from counts.
    expect((segments[0] as HTMLElement).style.flexGrow).toBe("1");
    expect((segments[1] as HTMLElement).style.flexGrow).toBe("2");
    // Adjacent segments paint two distinct band solids, and the whole track
    // is texture-free: a flat fill carries the split.
    expect(segments[0]).toHaveClass("kpi-band-fill--1");
    expect(segments[1]).toHaveClass("kpi-band-fill--2");
    expect(segments[0].getAttribute("data-kpi-band")).toBe("1");
    expect(segments[1].getAttribute("data-kpi-band")).toBe("2");
    expect(container.querySelector("pattern")).toBeNull();
    expect(container.querySelector("[data-kpi-pattern]")).toBeNull();
  });

  it("keeps a zero-count bar proportional instead of dividing by zero", () => {
    const { container } = render(
      <SegmentedBar
        label="Field-validation schedule"
        segments={[
          { label: "Past target date", count: 0 },
          { label: "Scheduled ahead", count: 0 },
          { label: "Unscheduled", count: 0 },
        ]}
      />,
    );

    const segments = Array.from(container.querySelectorAll(".kpi-bar__segment"));
    expect(segments).toHaveLength(3);
    for (const segment of segments) {
      // Equal shares, never "0" or "NaN".
      expect((segment as HTMLElement).style.flexGrow).toBe("1");
    }
    // Four-band cycle: the third segment is a third band, not a repeat.
    expect(new Set(attrValues(container, ".kpi-bar__segment", "data-kpi-band")).size).toBe(3);
  });

  it("renders an empty track, not equal shares, for an empty split", () => {
    const { container } = render(
      <SegmentedBar label="Field-validation schedule" segments={[]} />,
    );

    expect(
      screen.getByRole("img", {
        name: "Field-validation schedule: nothing recorded",
      }),
    ).toBeInTheDocument();
    expect(container.querySelectorAll(".kpi-bar__segment")).toHaveLength(0);
  });

  it("separates the sparkline line from its area with a surface halo", () => {
    const { container } = render(
      <Sparkline points={[1, 4, 2, 6]} label="Submissions 2026-09-01 to 2026-09-30" />,
    );

    expect(
      screen.getByRole("img", {
        name: "Submissions 2026-09-01 to 2026-09-30",
      }),
    ).toBeInTheDocument();
    // Area, halo, line and an end marker all use the same path geometry, so
    // the line is drawn over a separator rather than beside its area. The
    // sparkline has no band split, so all of it is flat solid fill.
    const area = container.querySelector(".kpi-sparkline__area");
    const halo = container.querySelector(".kpi-sparkline__halo");
    const line = container.querySelector(".kpi-sparkline__line");
    expect(area).toBeInTheDocument();
    expect(halo).toBeInTheDocument();
    expect(line).toBeInTheDocument();
    expect(halo?.getAttribute("d")).toBe(line?.getAttribute("d"));
    expect(area?.getAttribute("d")).toContain(line?.getAttribute("d") ?? "");
    expect(container.querySelector(".kpi-sparkline__end")).toBeInTheDocument();
    // All four are decoration: the name carries the series.
    for (const node of [area, halo, line]) {
      expect(node).toHaveAttribute("aria-hidden", "true");
    }
    expect(container.querySelector("pattern")).toBeNull();
    expect(container.querySelector("[fill^='url(']")).toBeNull();
  });

  it("returns no sparkline for a series too short to plot", () => {
    const { container } = render(<Sparkline points={[3]} label="Submissions" />);
    expect(container.querySelector(".kpi-sparkline")).toBeNull();
  });

  it("falls back to a plain sentence for an empty segment list", () => {
    expect(metricSegmentName("Waiting age", [])).toBe(
      "Waiting age: nothing recorded",
    );
  });
});
