import { createContext, useContext, useEffect } from "react";

/** Registers one dirty draft and returns its unregister cleanup. */
export type RegisterDraft = () => () => void;

export const UnsavedWorkContext = createContext<RegisterDraft | null>(null);

/**
 * Asks the reviewer to confirm leaving while a draft is dirty, resolving true
 * when it is safe to go (nothing dirty, or the reviewer chose to discard). A
 * confirmed leave lets the very next navigation through the guard. Callers
 * that do something irreversible before navigating (releasing a review claim)
 * must confirm first, so choosing "Stay" costs nothing.
 */
export type ConfirmLeave = () => Promise<boolean>;

export const UnsavedWorkLeaveContext = createContext<ConfirmLeave | null>(null);

/** Outside a provider (isolated tests) leaving is always confirmed. */
export function useConfirmUnsavedLeave(): ConfirmLeave {
  return useContext(UnsavedWorkLeaveContext) ?? (() => Promise.resolve(true));
}

/**
 * Marks the caller's draft as unsaved work. While any registered draft is
 * dirty, in-app navigation (links, sidebar, Back) is blocked behind a single
 * Stay / Discard decision, and leaving the page warns the browser. Autosave is
 * deliberately not used: a review keeps its meaning only when a reviewer
 * submits it explicitly.
 *
 * Outside an `UnsavedWorkProvider` (isolated component tests) this is a no-op.
 */
export function useUnsavedWorkGuard(isDirty: boolean) {
  const registerDraft = useContext(UnsavedWorkContext);

  useEffect(() => {
    if (!isDirty || !registerDraft) return;
    return registerDraft();
  }, [isDirty, registerDraft]);
}
