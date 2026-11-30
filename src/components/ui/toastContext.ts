import { createContext, useContext } from "react";
import type { ToastAction } from "./Toast";

export interface ToastOptions {
  message: string;
  action?: ToastAction;
  /** Override the 8 s default; 0 keeps the toast until dismissed. */
  autoDismissMs?: number;
}

export interface ToastApi {
  /** Show a toast and return its id. */
  show: (options: ToastOptions) => number;
  dismiss: (id: number) => void;
}

/** Outside a provider (an isolated page test) toasts are dropped, not thrown. */
const inertApi: ToastApi = { show: () => -1, dismiss: () => {} };

export const ToastContext = createContext<ToastApi>(inertApi);

/** `useToast().show({ message, action? })`: report a result without moving the page. */
export function useToast(): ToastApi {
  return useContext(ToastContext);
}
