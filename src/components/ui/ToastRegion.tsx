import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { Toast } from "./Toast";
import { ToastContext, type ToastApi, type ToastOptions } from "./toastContext";

interface ActiveToast extends ToastOptions {
  id: number;
}

/**
 * Owns the toast queue and mounts the one live region for the app. It sits in
 * `AppShell`, above every page, so a toast survives a list refetch or a route
 * change. Blocking form errors stay inline in their form (`role="alert"`).
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ActiveToast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const show = useCallback((options: ToastOptions) => {
    const id = nextId.current++;
    setToasts((current) => [...current, { ...options, id }]);
    return id;
  }, []);

  const api = useMemo<ToastApi>(() => ({ show, dismiss }), [show, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <ToastRegion toasts={toasts} onDismiss={dismiss} />
    </ToastContext.Provider>
  );
}

function ToastRegion({
  toasts,
  onDismiss,
}: {
  toasts: ActiveToast[];
  onDismiss: (id: number) => void;
}) {
  // Always mounted, even when empty: a live region is only announced reliably
  // when it exists before its content changes.
  return (
    <div className="toast-region" role="status" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <Toast
          key={toast.id}
          inRegion
          message={toast.message}
          action={toast.action}
          autoDismissMs={toast.autoDismissMs}
          onDismiss={() => onDismiss(toast.id)}
        />
      ))}
    </div>
  );
}
