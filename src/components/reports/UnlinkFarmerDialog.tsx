import { useState } from "react";
import { useUnlinkFarmer } from "../../hooks/useReports";
import type { LinkedFarmer } from "../../domain/report.types";
import { Button } from "../ui/Button";
import { TextArea } from "../ui/FormControls";
import { Modal } from "../ui/Modal";
import { confirmDiscardUnsavedChanges } from "../ui/confirmDiscard";
import { UNLINK_REASON_MAX, farmerLinkErrorMessage } from "./farmerLink";

interface UnlinkFarmerDialogProps {
  farmer: LinkedFarmer | null;
  onClose: () => void;
  onUnlinked: (farmer: LinkedFarmer) => void;
  reportId: string;
  referenceCode: string;
}

/** Asking for a reason and confirming are one step: the button names exactly what it does. */
export function UnlinkFarmerDialog({ farmer, onClose, onUnlinked, reportId, referenceCode }: UnlinkFarmerDialogProps) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const unlink = useUnlinkFarmer(reportId);
  const trimmed = reason.trim();

  const close = () => {
    if (unlink.isPending) return;
    setReason("");
    setError(null);
    onClose();
  };
  const submit = async () => {
    if (!farmer || !trimmed) return;
    setError(null);
    try {
      await unlink.mutateAsync({ farmerUuid: farmer.uuid, reason: trimmed });
      setReason("");
      onUnlinked(farmer);
    } catch (failure) {
      setError(farmerLinkErrorMessage(failure, "The Farmer account could not be unlinked. Try again."));
    }
  };

  return (
    <Modal
      id="unlink-farmer"
      open={farmer !== null}
      onClose={close}
      title={farmer ? `Unlink ${farmer.name}?` : "Unlink Farmer account"}
      description={`They will stop receiving updates for ${referenceCode}, and updates already sent will no longer show in their notifications.`}
      disabled={unlink.isPending}
      isDirty={trimmed.length > 0}
      footer={(
        <>
          <Button type="button" variant="secondary" disabled={unlink.isPending} onClick={() => { if (confirmDiscardUnsavedChanges(trimmed.length > 0)) close(); }}>Keep link</Button>
          <Button type="button" variant="danger" disabled={unlink.isPending || !trimmed} onClick={() => void submit()}>
            {unlink.isPending ? "Unlinking..." : "Unlink Farmer account"}
          </Button>
        </>
      )}
    >
      <TextArea
        id="unlink-farmer-reason"
        label="Reason"
        hint="Recorded in the case history."
        value={reason}
        maxLength={UNLINK_REASON_MAX}
        rows={3}
        required
        aria-required="true"
        aria-describedby="unlink-farmer-count"
        onChange={(event) => setReason(event.target.value)}
      />
      <p id="unlink-farmer-count" className="farmer-hint" aria-live="off">{reason.length} / {UNLINK_REASON_MAX}</p>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
    </Modal>
  );
}
