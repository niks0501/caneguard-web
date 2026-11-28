import { Button } from "./Button";

function goToTarget(targetId: string) {
  const target = document.getElementById(targetId);
  if (!target) return;
  target.scrollIntoView({ block: "start" });
  target.focus({ preventScroll: true });
}

/** `compact` renders only the jump button, for use inside a header row. */
export function NeedsDecisionBanner({ targetId, compact = false }: { targetId: string; compact?: boolean }) {
  const button = (
    <Button type="button" variant="secondary" onClick={() => goToTarget(targetId)}>
      Go to decision
    </Button>
  );
  return compact ? button : <div className="needs-decision-banner">{button}</div>;
}
