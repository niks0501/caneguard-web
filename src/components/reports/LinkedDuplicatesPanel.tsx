import { Link } from "react-router";
import { routes } from "../../app/routes";
import type { CanonicalCaseLink } from "../../domain/report.types";
import { useUnlinkDuplicateReport } from "../../hooks/useReports";
import { formatDateTime } from "../../lib/formatters";
import { Button } from "../ui/Button";

type LinkedDuplicate = NonNullable<CanonicalCaseLink["linkedDuplicates"]>[number];

function LinkedDuplicateRow({ item, onRemoved }: { item: LinkedDuplicate; onRemoved: () => void }) {
  const unlink = useUnlinkDuplicateReport(item.uuid);
  return <li>
    <strong>{item.referenceCode}</strong>{item.submittedAt ? ` · ${formatDateTime(item.submittedAt)}` : ""}
    {item.submittedByName ? ` · ${item.submittedByName}` : ""}{item.linkedBy ? ` · Linked by ${item.linkedBy}` : ""}{" "}
    <Link to={routes.reportDetail(item.uuid)}>Open record</Link>{" "}
    <Button type="button" variant="secondary" disabled={unlink.isPending || item.linkBlockedReason === "visit_completed" || item.lockedByAnother}
      onClick={() => void unlink.mutateAsync({ expectedVersion: item.version, reopen: true }).then(onRemoved).catch(() => undefined)}>
      Remove link &amp; reopen
    </Button>
    {item.lockedByAnother ? <span>Another reviewer holds this case.</span> : null}
    {item.linkBlockedReason === "visit_completed" ? <span>Completed field evidence prevents removal.</span> : null}
    {unlink.error ? <p role="alert">The link could not be removed. Refresh the case and try again.</p> : null}
  </li>;
}

export function LinkedDuplicatesPanel({ items, onRemoved }: { items: LinkedDuplicate[]; onRemoved: () => void }) {
  if (!items.length) return null;
  return <section aria-label="Linked duplicates"><h3>Linked duplicates ({items.length})</h3>
    <ul>{items.map((item) => <LinkedDuplicateRow key={item.uuid} item={item} onRemoved={onRemoved} />)}</ul>
  </section>;
}
