import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { DashboardAttention } from "../../domain/dashboard.types";
import { NeedsAttentionStrip } from "./NeedsAttentionStrip";

// BAT 405 Level 1: each item names its case, how long it is overdue or
// waiting, and opens it; the group total is the drill-down row count.
function item(n: number, days: number) {
  return {
    reportUuid: `00000000-0000-4000-8000-00000000000${n}`,
    referenceCode: `CG-2026-000${n}`,
    barangay: "Aga",
    days,
  };
}

const attention: DashboardAttention = {
  overdueVisits: { total: 1, oldestDays: 4, items: [item(1, 4)] },
  unreviewed: {
    total: 5,
    oldestDays: 6,
    items: [item(2, 6), item(3, 5), item(4, 3), item(5, 2)],
  },
  unassigned: { total: 0, oldestDays: null, items: [] },
};

function renderStrip(value: DashboardAttention, scope = {}) {
  return render(
    <MemoryRouter>
      <NeedsAttentionStrip attention={value} scope={scope} />
    </MemoryRouter>,
  );
}

describe("NeedsAttentionStrip", () => {
  it("lists case ID, days overdue or waiting, and an Open case link per item", () => {
    renderStrip(attention);
    const overdue = within(screen.getByRole("region", { name: /Overdue field visits/ }));
    expect(overdue.getByText("CG-2026-0001")).toBeInTheDocument();
    expect(overdue.getByText(/4 days overdue/)).toBeInTheDocument();
    expect(overdue.getByRole("link", { name: "Open case CG-2026-0001" })).toHaveAttribute(
      "href",
      "/reports/00000000-0000-4000-8000-000000000001",
    );
  });

  it("shows three items and a View all link to the filtered Cases list for the full total", () => {
    renderStrip(attention, { barangay: "Aga" });
    const review = within(screen.getByRole("region", { name: /waiting for review/ }));
    expect(review.getAllByRole("link", { name: /^Open case / })).toHaveLength(3);
    expect(review.getByRole("link", { name: "View all 5" })).toHaveAttribute(
      "href",
      "/reports?queue=needs_review&barangay=Aga",
    );
  });

  it("says plainly when a group is empty and when nothing needs attention", () => {
    renderStrip(attention);
    expect(screen.getByText("No reports waiting for an inspector")).toBeInTheDocument();

    const empty = { total: 0, oldestDays: null, items: [] };
    renderStrip({ overdueVisits: empty, unreviewed: empty, unassigned: empty });
    expect(screen.getByText("Nothing needs attention right now.")).toBeInTheDocument();
  });
});
