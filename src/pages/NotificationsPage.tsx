import { LoaderCircle, Settings } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { WEB_MOBILE_PUSH_SETTINGS_ENABLED } from "../domain/notificationFeatures";
import { NotificationPreferencesDialog } from "../components/notifications/NotificationPreferencesDialog";
import { NotificationList, SELECT_ALL_ID } from "../components/notifications/NotificationList";
import { useNotificationRowActions } from "../components/notifications/useNotificationRowActions";
import { PageContent, PageHeader } from "../components/layout/Page";
import { Button } from "../components/ui/Button";
import { ListState } from "../components/ui/ListState";
import { ListToolbar } from "../components/ui/ListToolbar";
import { useToast } from "../components/ui/toastContext";
import type { AppNotification, NotificationBulkAction } from "../domain/notification.types";
import type { NotificationCategory } from "../domain/notificationPresentation";
import { categoryLabels } from "../domain/notificationPresentation";
import { useListParams } from "../hooks/useListParams";
import { useBulkUpdateNotifications, useNotificationPages } from "../hooks/useNotifications";

type CategoryTab = "all" | NotificationCategory;
type InboxView = "inbox" | "unread" | "archived";

const categoryTabs: CategoryTab[] = ["all", "action_needed", "advisory", "update", "reminder"];
const tabLabel = (tab: CategoryTab) => (tab === "all" ? "All" : categoryLabels[tab]);
const views: { key: InboxView; label: string }[] = [
  { key: "inbox", label: "Inbox" },
  { key: "unread", label: "Unread" },
  { key: "archived", label: "Archived" },
];

const INBOX_VIEWS = ["inbox", "unread", "archived"] as const;

/**
 * URL state: `?view=` is the inbox view (Inbox, Unread, Archived), `?category=`
 * the category tab and `?q=` the case reference search. A missing or invalid
 * value falls back to today's default (Inbox, All, no search).
 */
const notificationsListSchema = z.object({
  view: z.enum(INBOX_VIEWS).default("inbox"),
  category: z.enum(categoryTabs).default("all"),
  // Matches ListNotificationsRequest's `case` limit (max:32).
  q: z.string().max(32).default(""),
});

/** The API takes at most 50 ids per bulk call. */
const BULK_LIMIT = 50;

const bulkInverse: Record<NotificationBulkAction, NotificationBulkAction> = {
  read: "unread",
  unread: "read",
  archive: "unarchive",
  unarchive: "archive",
};
const bulkVerb: Record<NotificationBulkAction, string> = {
  read: "marked read",
  unread: "marked unread",
  archive: "archived",
  unarchive: "restored",
};

const emptyMessages: Record<InboxView, string> = {
  inbox: "No notifications yet. New activity on your cases will appear here.",
  unread: "You're all caught up. Nothing unread.",
  archived: "Nothing archived.",
};

export function NotificationsPage() {
  const { params, search, setSearch, setParams, clearFilters } = useListParams(
    notificationsListSchema,
    { keepOnClear: ["view", "category"] },
  );
  const tab: CategoryTab = params.category;
  const view: InboxView = params.view;
  const caseQuery = params.q.trim();
  const setTab = (next: CategoryTab) => setParams({ category: next });
  const setView = (next: InboxView) => setParams({ view: next });
  const [now] = useState(() => new Date());
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [prefsCategory, setPrefsCategory] = useState<NotificationCategory | undefined>();
  const { actions, toast } = useNotificationRowActions();
  const toaster = useToast();
  const bulk = useBulkUpdateNotifications();
  // The selection belongs to one view, category and search: it is stored with
  // that key and reads as empty as soon as any of them changes.
  const selectionKey = `${view}|${tab}|${caseQuery}`;
  const [selection, setSelection] = useState<{ key: string; ids: ReadonlySet<string> }>({
    key: selectionKey,
    ids: new Set(),
  });
  useEffect(() => {
    document.title = "Notifications | CaneGuard";
  }, []);

  const query = useNotificationPages({
    category: tab === "all" ? undefined : tab,
    unread: view === "unread" ? true : undefined,
    archived: view === "archived" ? true : undefined,
    caseQuery: caseQuery || undefined,
  });

  const items = useMemo(() => {
    const seen = new Set<string>();
    const merged: AppNotification[] = [];
    for (const page of query.data?.pages ?? []) {
      for (const item of page.notifications) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        merged.push(item);
      }
    }
    // While the next view loads, the previous rows stay as they were.
    if (query.isPlaceholderData) return merged;
    // Optimistic changes stay in the cache; the view hides what no longer belongs.
    return merged.filter(
      (item) =>
        Boolean(item.archivedAt) === (view === "archived") &&
        (view !== "unread" || !item.isRead),
    );
  }, [query.data, query.isPlaceholderData, view]);

  // Reset during render (React's adjust-state-on-change pattern) so coming back
  // to an earlier view never revives its old selection.
  if (selection.key !== selectionKey) setSelection({ key: selectionKey, ids: new Set() });

  // Rows that left the list (archived, filtered out) drop out of the selection.
  const selectedIds = useMemo<ReadonlySet<string>>(() => {
    if (selection.key !== selectionKey) return new Set();
    const present = new Set(items.map((item) => item.id));
    return new Set([...selection.ids].filter((id) => present.has(id)));
  }, [selection, selectionKey, items]);
  const selectedCount = selectedIds.size;

  const toggleSelected = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else if (next.size < BULK_LIMIT) next.add(id);
    setSelection({ key: selectionKey, ids: next });
  };
  const selectMany = (ids: string[]) => setSelection({ key: selectionKey, ids: new Set(ids) });
  const clearSelection = () => {
    setSelection({ key: selectionKey, ids: new Set() });
    // The bar unmounts with the selection, so hand focus back to the list.
    window.setTimeout(() => document.getElementById(SELECT_ALL_ID)?.focus(), 0);
  };

  const runBulk = async (action: NotificationBulkAction, ids: string[]) => {
    let results;
    try {
      results = await bulk.mutateAsync({ ids, action });
    } catch {
      toaster.show({ message: "The notifications could not be updated. Nothing was changed." });
      return;
    }
    const okIds = results.filter((entry) => entry.ok).map((entry) => entry.id);
    // Undo reverses only rows this call really changed: a row that was already
    // read (or archived) must never be flipped back by Undo.
    const wasUnread = new Set(items.filter((item) => !item.isRead).map((item) => item.id));
    const wasActive = new Set(items.filter((item) => !item.archivedAt).map((item) => item.id));
    const changedIds = results
      .filter((entry) => entry.ok && entry.changed !== false)
      .map((entry) => entry.id)
      .filter((id) =>
        action === "read" ? wasUnread.has(id) : action === "archive" ? wasActive.has(id) : true,
      );
    const failed = results.length - okIds.length;
    const verb = bulkVerb[action];
    const message =
      okIds.length === 0
        ? `None of the ${results.length} could be updated.`
        : failed === 0
          ? `${okIds.length} ${okIds.length === 1 ? "notification" : "notifications"} ${verb}.`
          : `${okIds.length} ${verb}, ${failed} couldn't be.`;
    toaster.show({
      message,
      // Undo covers only what succeeded, so a failed row is never touched.
      action:
        changedIds.length > 0 && (action === "read" || action === "archive")
          ? {
              label: "Undo",
              onAction: () => {
                void bulk
                  .mutateAsync({ ids: changedIds, action: bulkInverse[action] })
                  .then((undone) => {
                    if (undone.some((entry) => !entry.ok)) {
                      toaster.show({ message: "Some notifications could not be restored." });
                    }
                  })
                  .catch(() => toaster.show({ message: "Could not undo. Nothing was changed." }));
              },
            }
          : undefined,
    });
    // Succeeded rows leave the selection; failed rows stay selected.
    setSelection({ key: selectionKey, ids: new Set(ids.filter((id) => !okIds.includes(id))) });
  };

  const counts = query.data?.pages[0]?.unreadCounts;
  const countFor = (key: CategoryTab) =>
    counts ? (key === "all" ? counts.total : counts[key]) : null;

  const onTabKeyDown = (event: ReactKeyboardEvent, index: number) => {
    let next: number;
    if (event.key === "ArrowRight") next = (index + 1) % categoryTabs.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + categoryTabs.length) % categoryTabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = categoryTabs.length - 1;
    else return;
    event.preventDefault();
    setTab(categoryTabs[next]);
    document.getElementById(`inbox-tab-${categoryTabs[next]}`)?.focus();
  };

  const searching = caseQuery !== "";
  const showList = !query.isPending && !query.isError && items.length > 0;
  const updating = query.isFetching && !query.isPending && !query.isFetchingNextPage;

  return (
    <PageContent className="notifications-page">
      <PageHeader
        title="Notifications"
        description="Unread counts exclude archived items. Search by case reference code."
        actions={
          WEB_MOBILE_PUSH_SETTINGS_ENABLED ? (
            <Button
              type="button"
              variant="secondary"
              icon={<Settings aria-hidden="true" />}
              onClick={() => {
                setPrefsCategory(undefined);
                setPrefsOpen(true);
              }}
            >
              Notification settings
            </Button>
          ) : undefined
        }
      />

      {selectedCount > 0 ? (
        <div className="notification-selection-bar" role="region" aria-label="Selected notifications">
          <span className="notification-selection-bar__count" aria-live="polite">
            {selectedCount} selected
          </span>
          {view !== "archived" ? (
            <>
              <Button
                type="button"
                variant="secondary"
                disabled={bulk.isPending}
                onClick={() => void runBulk("read", [...selectedIds])}
              >
                Mark read
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={bulk.isPending}
                onClick={() => void runBulk("archive", [...selectedIds])}
              >
                Archive
              </Button>
            </>
          ) : (
            <Button
              type="button"
              variant="secondary"
              disabled={bulk.isPending}
              onClick={() => void runBulk("unarchive", [...selectedIds])}
            >
              Unarchive
            </Button>
          )}
          <Button type="button" variant="quiet" onClick={clearSelection}>
            Clear
          </Button>
        </div>
      ) : (
        <ListToolbar
          label="Notifications"
          search={{
            value: search,
            onChange: setSearch,
            label: "Reference code",
            placeholder: "CG-2026-0142",
          }}
          filters={
            <div className="notifications-page__views" role="group" aria-label="Inbox view">
              {views.map((entry) => (
                <button
                  key={entry.key}
                  type="button"
                  className="notification-tab"
                  aria-pressed={view === entry.key}
                  onClick={() => setView(entry.key)}
                >
                  {entry.label}
                </button>
              ))}
            </div>
          }
        />
      )}

      <div className="notification-tabs" role="tablist" aria-label="Notification category">
        {categoryTabs.map((key, index) => (
          <button
            key={key}
            id={`inbox-tab-${key}`}
            className="notification-tab"
            type="button"
            role="tab"
            aria-selected={tab === key}
            aria-controls="inbox-tabpanel"
            tabIndex={tab === key ? 0 : -1}
            onClick={() => setTab(key)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
          >
            {tabLabel(key)}
            {countFor(key) !== null ? (
              <span className="notification-tab__count" aria-label={`${countFor(key)} unread`}>
                {countFor(key)}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      <div
        id="inbox-tabpanel"
        className="notifications-page__panel"
        role="tabpanel"
        aria-labelledby={`inbox-tab-${tab}`}
        aria-busy={query.isFetching}
      >
        {updating ? (
          <span className="notifications-page__updating" aria-live="polite">
            Updating…
          </span>
        ) : null}
        <ListState
          isLoading={query.isPending}
          isError={query.isError}
          isEmpty={!query.isPlaceholderData && items.length === 0}
          hasActiveFilters={searching}
          onClear={clearFilters}
          onRetry={() => void query.refetch()}
          columns={1}
          loadingMessage="Loading notifications..."
          errorMessage="Notifications could not be loaded. Please try again."
          scopeLabel={`${tabLabel(tab)} notifications`}
          emptyTitle="Nothing here"
          emptyMessage={emptyMessages[view]}
        />
        {showList ? (
          <NotificationList
            items={items}
            now={now}
            actions={actions}
            emptyFocusLabel="Notification list"
            selection={{
              selectedIds,
              limit: BULK_LIMIT,
              onToggle: toggleSelected,
              onSelectMany: selectMany,
            }}
            onOpenSettings={WEB_MOBILE_PUSH_SETTINGS_ENABLED ? (category) => {
              setPrefsCategory(category);
              setPrefsOpen(true);
            } : undefined}
          />
        ) : null}
        {query.hasNextPage ? (
          <div className="notifications-page__more">
            <Button
              type="button"
              variant="secondary"
              disabled={query.isFetchingNextPage}
              icon={query.isFetchingNextPage ? <LoaderCircle className="spin" aria-hidden="true" /> : undefined}
              onClick={() => void query.fetchNextPage()}
            >
              {query.isFetchingNextPage ? "Loading..." : "Load more"}
            </Button>
          </div>
        ) : null}
        {query.isFetchNextPageError ? (
          <p className="notification-panel__state notification-panel__state--error" role="alert">
            More notifications could not be loaded. Try Load more again.
          </p>
        ) : null}
      </div>
      {toast}
      {WEB_MOBILE_PUSH_SETTINGS_ENABLED && prefsOpen ? (
        <NotificationPreferencesDialog
          open
          initialCategory={prefsCategory}
          onClose={() => setPrefsOpen(false)}
        />
      ) : null}
    </PageContent>
  );
}
