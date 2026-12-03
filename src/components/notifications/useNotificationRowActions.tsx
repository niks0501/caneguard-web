import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import type { AppNotification } from "../../domain/notification.types";
import { resolvePrimaryAction, type ResolvedNotificationAction } from "../../domain/notificationActions";
import { routes } from "../../app/routes";
import {
  useMarkNotificationRead,
  useUpdateNotification,
} from "../../hooks/useNotifications";

export const ARCHIVE_UNDO_MS = 6000;

export interface NotificationRowActions {
  open: (notification: AppNotification) => void;
  runAction: (notification: AppNotification, action: ResolvedNotificationAction) => void;
  toggleRead: (notification: AppNotification) => void;
  /** Set the read state of several rows at once (a collapsed case group). */
  setRead: (notifications: AppNotification[], isRead: boolean) => void;
  toggleArchive: (notification: AppNotification) => void;
}

/**
 * Behaviour shared by the bell and the inbox page: navigation, read/unread and
 * archive with an Undo toast. Changes are optimistic; a failure rolls back and
 * is announced.
 */
export function useNotificationRowActions(options: { onNavigate?: () => void } = {}) {
  const navigate = useNavigate();
  const markRead = useMarkNotificationRead();
  const update = useUpdateNotification();
  const [toast, setToast] = useState<
    { kind: "archived"; id: string } | { kind: "error"; message: string } | null
  >(null);
  const timer = useRef<number | null>(null);
  const onNavigateRef = useRef(options.onNavigate);
  useEffect(() => {
    onNavigateRef.current = options.onNavigate;
  });

  const showToast = useCallback((next: NonNullable<typeof toast>) => {
    if (timer.current) window.clearTimeout(timer.current);
    setToast(next);
    timer.current = window.setTimeout(() => setToast(null), ARCHIVE_UNDO_MS);
  }, []);
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );

  const acknowledge = (notification: AppNotification) => {
    if (notification.isRead) return;
    void markRead.mutateAsync(notification.id).catch(() => {
      // Idempotent background acknowledgment, navigation never blocked
    });
  };

  const change = (
    notification: AppNotification,
    patch: { isRead?: boolean; archived?: boolean },
  ) =>
    update.mutateAsync({ id: notification.id, update: patch }).catch(
      () => showToast({ kind: "error", message: "The notification could not be updated." }),
    );

  const actions: NotificationRowActions = {
    open: (notification) => {
      onNavigateRef.current?.();
      if (notification.caseUuid) {
        navigate(routes.reportDetail(encodeURIComponent(notification.caseUuid)));
      } else {
        // No case to open: follow the row's own primary action when it has one.
        const primary = resolvePrimaryAction(notification);
        if (primary) navigate(primary.to);
      }
      acknowledge(notification);
    },
    runAction: (notification, action) => {
      onNavigateRef.current?.();
      navigate(action.to);
      acknowledge(notification);
    },
    toggleRead: (notification) => {
      void change(notification, { isRead: !notification.isRead });
    },
    setRead: (notifications, isRead) => {
      for (const item of notifications) {
        if (item.isRead !== isRead) void change(item, { isRead });
      }
    },
    toggleArchive: (notification) => {
      const archiving = !notification.archivedAt;
      void change(notification, { archived: archiving });
      // Undo is offered straight away; a failure replaces it with the error.
      if (archiving) showToast({ kind: "archived", id: notification.id });
    },
  };

  const toastElement = toast ? (
    <div
      className="notification-toast notification-toast--archive"
      role={toast.kind === "error" ? "alert" : "status"}
    >
      <span>{toast.kind === "error" ? toast.message : "Notification archived"}</span>
      {toast.kind === "archived" ? (
        <button
          type="button"
          onClick={() => {
            const id = toast.id;
            setToast(null);
            void update
              .mutateAsync({ id, update: { archived: false } })
              .catch(() => showToast({ kind: "error", message: "Could not restore the notification." }));
          }}
        >
          Undo
        </button>
      ) : null}
    </div>
  ) : null;

  return { actions, toast: toastElement };
}
