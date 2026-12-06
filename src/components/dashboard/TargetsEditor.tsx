import { useState, type FormEvent } from "react";
import type { DashboardTargets } from "../../domain/dashboard.types";
import { useUpdateDashboardTargets } from "../../hooks/useDashboard";
import { Button } from "../ui/Button";

function parseDays(value: string): number | null | "invalid" {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const days = Number(trimmed);
  return Number.isInteger(days) && days >= 1 && days <= 365 ? days : "invalid";
}

/**
 * Office targets for the KPI cards, shown to admins only. The review target
 * has a system default; the waiting-for-an-inspector target has none, so its
 * card prints a marked placeholder until an admin enters one here. The server
 * enforces the admin permission and records every change in the audit log.
 */
export function TargetsEditor({ targets }: { targets: DashboardTargets }) {
  const update = useUpdateDashboardTargets();
  const [review, setReview] = useState(targets.reviewDaysConfigured ? String(targets.reviewDays) : "");
  const [unassigned, setUnassigned] = useState(targets.unassignedDays === null ? "" : String(targets.unassignedDays));
  const [problem, setProblem] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const reviewDays = parseDays(review);
    const unassignedDays = parseDays(unassigned);
    if (reviewDays === "invalid" || unassignedDays === "invalid") {
      setProblem("Enter a whole number of days from 1 to 365, or leave the field empty.");
      return;
    }
    setProblem(null);
    update.mutate({ reviewTargetDays: reviewDays, unassignedTargetDays: unassignedDays });
  };

  return (
    <details className="targets-editor">
      <summary>Office targets</summary>
      <form className="targets-editor__form" onSubmit={submit}>
        <label className="select-filter">
          <span>Review target (days)</span>
          <input
            type="number"
            min={1}
            max={365}
            inputMode="numeric"
            value={review}
            placeholder={`Default ${targets.reviewDays}`}
            onChange={(event) => setReview(event.target.value)}
          />
        </label>
        <label className="select-filter">
          <span>Inspector assignment target (days)</span>
          <input
            type="number"
            min={1}
            max={365}
            inputMode="numeric"
            value={unassigned}
            placeholder="Not set"
            onChange={(event) => setUnassigned(event.target.value)}
          />
        </label>
        <Button type="submit" disabled={update.isPending}>
          {update.isPending ? "Saving..." : "Save targets"}
        </Button>
        <p className="targets-editor__status" role="status">
          {problem ??
            (update.isError
              ? "The targets could not be saved. Check your permission and try again."
              : update.isSuccess
                ? "Targets saved."
                : "")}
        </p>
      </form>
    </details>
  );
}
