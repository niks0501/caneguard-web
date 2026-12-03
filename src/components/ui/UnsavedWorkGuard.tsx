import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useBlocker, type BlockerFunction } from "react-router";
import { Button } from "./Button";
import { Modal } from "./Modal";
import { UnsavedWorkContext, UnsavedWorkLeaveContext } from "./unsavedWorkContext";

/**
 * One consistent unsaved-work guard for every case subform. Mount it inside a
 * data router so `useBlocker` can intercept both router navigation and the
 * browser Back/Forward buttons.
 */
export function UnsavedWorkProvider({ children }: { children: ReactNode }) {
  const dirtyDrafts = useRef(0);
  const [hasDirtyDraft, setHasDirtyDraft] = useState(false);
  const dirtyRef = useRef(false);
  const stayButton = useRef<HTMLButtonElement | null>(null);

  const registerDraft = useCallback(() => {
    let active = true;
    dirtyDrafts.current += 1;
    dirtyRef.current = true;
    setHasDirtyDraft(true);
    return () => {
      if (!active) return;
      active = false;
      dirtyDrafts.current = Math.max(0, dirtyDrafts.current - 1);
      if (dirtyDrafts.current === 0) {
        dirtyRef.current = false;
        setHasDirtyDraft(false);
      }
    };
  }, []);

  // A leave the reviewer already confirmed through `confirmLeave` passes once.
  const leaveConfirmedRef = useRef(false);
  const leaveTimerRef = useRef<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const confirmResolveRef = useRef<((leave: boolean) => void) | null>(null);

  const confirmLeave = useCallback<() => Promise<boolean>>(() => {
    if (!dirtyRef.current) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      confirmResolveRef.current?.(false);
      confirmResolveRef.current = resolve;
      setConfirming(true);
    });
  }, []);

  const settleConfirm = useCallback((leave: boolean) => {
    confirmResolveRef.current?.(leave);
    confirmResolveRef.current = null;
    setConfirming(false);
    if (leaveTimerRef.current) window.clearTimeout(leaveTimerRef.current);
    leaveConfirmedRef.current = leave;
    // The caller navigates right after its own work; never leave the pass open.
    if (leave) leaveTimerRef.current = window.setTimeout(() => { leaveConfirmedRef.current = false; }, 15_000);
  }, []);

  const shouldBlock = useCallback<BlockerFunction>(
    ({ currentLocation, nextLocation }) => {
      if (!dirtyRef.current) return false;
      if (leaveConfirmedRef.current) {
        leaveConfirmedRef.current = false;
        return false;
      }
      // An expired session must still be able to leave the workspace.
      if (nextLocation.pathname === "/login") return false;
      return (
        currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search ||
        currentLocation.hash !== nextLocation.hash
      );
    },
    [],
  );

  const blocker = useBlocker(shouldBlock);

  useEffect(() => {
    if (!hasDirtyDraft) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [hasDirtyDraft]);

  return (
    <UnsavedWorkContext.Provider value={registerDraft}>
      <UnsavedWorkLeaveContext.Provider value={confirmLeave}>
      {children}
      <Modal
        id="unsaved-work-guard"
        title="Discard unsaved changes?"
        description="This draft has not been saved. Leaving now discards it, and returning will not restore it."
        open={blocker.state === "blocked" || confirming}
        onClose={() => { if (confirming) settleConfirm(false); else blocker.reset?.(); }}
        initialFocusRef={stayButton}
        footer={
          <>
            <Button
              ref={stayButton}
              type="button"
              variant="primary"
              onClick={() => { if (confirming) settleConfirm(false); else blocker.reset?.(); }}
            >
              Stay on this page
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => { if (confirming) settleConfirm(true); else blocker.proceed?.(); }}
            >
              Discard and leave
            </Button>
          </>
        }
      >
        <p>
          Stay to keep your selections, or discard them and continue. Nothing is
          saved to the server unless you submit the form.
        </p>
      </Modal>
      </UnsavedWorkLeaveContext.Provider>
    </UnsavedWorkContext.Provider>
  );
}
