import { useCallback, useEffect, useRef, useState } from "react";
import { UserPlus, UserRoundCheck } from "lucide-react";
import { useLinkFarmer } from "../../hooks/useReports";
import type { DiseaseReport, LinkedFarmer } from "../../domain/report.types";
import { Button } from "../ui/Button";
import { LinkFarmerDialog } from "./LinkFarmerDialog";
import { UnlinkFarmerDialog } from "./UnlinkFarmerDialog";
import { UNDO_WINDOW_MS, farmerAreaLine, farmerLinkErrorMessage } from "./farmerLink";

type Notice =
  | { kind: "linked"; message: string }
  | { kind: "unlinked"; farmer: LinkedFarmer }
  | { kind: "restored"; message: string }
  | { kind: "error"; message: string };

/**
 * Undo stays for ten seconds. Hovering or focusing the toast holds it open so a
 * keyboard or slow pointer user is never raced.
 */
function FarmerNoticeToast({ notice, onUndo, onDismiss }: { notice: Notice; onUndo: () => void; onDismiss: () => void }) {
  const [held, setHeld] = useState(false);
  const onDismissRef = useRef(onDismiss);
  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(
      () => onDismissRef.current(),
      notice.kind === "unlinked" ? UNDO_WINDOW_MS : 6000,
    );
    return () => window.clearTimeout(timer);
  }, [held, notice]);

  return (
    <div
      className="notification-toast farmer-toast"
      role={notice.kind === "error" ? "alert" : "status"}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <span>
        {notice.kind === "unlinked" ? `${notice.farmer.name} was unlinked.` : notice.message}
      </span>
      {notice.kind === "unlinked" ? (
        <button type="button" onClick={onUndo}>Undo</button>
      ) : null}
      <button type="button" aria-label="Dismiss message" onClick={onDismiss}>Close</button>
    </div>
  );
}

/** Who this case belongs to: what the inspector typed, and which registered Farmer accounts the office connected. */
export function FarmerOnCasePanel({ report, locked = false }: { report: DiseaseReport; locked?: boolean }) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [unlinking, setUnlinking] = useState<LinkedFarmer | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const linkButtonRef = useRef<HTMLButtonElement | null>(null);
  const link = useLinkFarmer(report.uuid);
  const farmers = report.farmers ?? [];
  const typedName = report.farmerOrFarmOwnerName?.trim() || null;

  const focusLinkButton = useCallback(() => {
    // Wait for the dialog to hand focus back, then land somewhere that still exists.
    window.setTimeout(() => linkButtonRef.current?.focus(), 0);
  }, []);

  const undo = async () => {
    if (notice?.kind !== "unlinked") return;
    const farmer = notice.farmer;
    setNotice(null);
    try {
      await link.mutateAsync(farmer.uuid);
      setNotice({ kind: "restored", message: `${farmer.name} is linked again.` });
    } catch (failure) {
      setNotice({ kind: "error", message: farmerLinkErrorMessage(failure, "The link could not be restored. Link the Farmer account again.") });
    }
  };

  return (
    <section className="review-card farmer-case-panel" aria-labelledby="farmer-case-heading">
      <div className="section-heading">
        <div>
          <span className="summary-tag">Planter</span>
          <h2 id="farmer-case-heading">Planter &amp; Farmer account</h2>
        </div>
        <UserRoundCheck aria-hidden="true" />
      </div>

      <dl className="farmer-case-panel__typed">
        <dt>Named in the field report</dt>
        <dd>{typedName ?? "Not entered"}</dd>
      </dl>

      {farmers.length > 0 ? (
        <ul className="farmer-case-panel__list" aria-label="Linked Farmer accounts">
          {farmers.map((farmer) => (
            <li key={farmer.uuid} className="farmer-case-panel__item">
              <div>
                <p className="farmer-case-panel__name">{farmer.name}</p>
                <p className="farmer-case-panel__meta">{farmerAreaLine(farmer)}</p>
              </div>
              <Button
                type="button"
                variant="secondary"
                aria-label={`Unlink ${farmer.name}`}
                disabled={locked}
                onClick={() => setUnlinking(farmer)}
              >
                Unlink
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="farmer-case-panel__empty">No Farmer account linked</p>
      )}

      {locked ? <p className="farmer-case-panel__empty" role="status">Another reviewer is reviewing this case, so Farmer accounts cannot be linked or unlinked right now.</p> : null}
      <div className="farmer-case-panel__actions">
        <Button
          ref={linkButtonRef}
          type="button"
          variant={farmers.length > 0 ? "secondary" : "primary"}
          icon={<UserPlus aria-hidden="true" />}
          disabled={locked}
          onClick={() => setLinkOpen(true)}
        >
          {farmers.length > 0 ? "Link another Farmer account" : "Link a Farmer account"}
        </Button>
      </div>

      <LinkFarmerDialog
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        onLinked={(result) => {
          setLinkOpen(false);
          setNotice({
            kind: "linked",
            message: result.changed ? `${result.farmer.name} was linked.` : `${result.farmer.name} was already linked.`,
          });
        }}
        reportId={report.uuid}
        referenceCode={report.referenceCode}
        caseBarangay={report.barangay}
        typedFarmerName={typedName}
      />
      <UnlinkFarmerDialog
        farmer={unlinking}
        onClose={() => setUnlinking(null)}
        onUnlinked={(farmer) => {
          setUnlinking(null);
          setNotice({ kind: "unlinked", farmer });
          focusLinkButton();
        }}
        reportId={report.uuid}
        referenceCode={report.referenceCode}
      />
      {notice ? (
        <FarmerNoticeToast notice={notice} onUndo={() => void undo()} onDismiss={() => setNotice(null)} />
      ) : null}
    </section>
  );
}
