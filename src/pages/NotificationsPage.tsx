import { LoaderCircle, Settings } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { NotificationPreferencesDialog } from "../components/notifications/NotificationPreferencesDialog";
import { NotificationList } from "../components/notifications/NotificationList";
import { useNotificationRowActions } from "../components/notifications/useNotificationRowActions";
import { PageContent, PageHeader } from "../components/layout/Page";
import { Button } from "../components/ui/Button";
import { EmptyState, ErrorState, LoadingState, NoResultsState } from "../components/ui/States";
import type { AppNotification } from "../domain/notification.types";
import type { NotificationCategory } from "../domain/notificationPresentation";
import { categoryLabels } from "../domain/notificationPresentation";
import { useNotificationPages } from "../hooks/useNotifications";

type CategoryTab = "all" | NotificationCategory;
type InboxView = "inbox" | "unread" | "archived";

const categoryTabs: CategoryTab[] = ["all", "action_needed", "advisory", "update", "reminder"];
const tabLabel = (tab: CategoryTab) => (tab === "all" ? "All" : categoryLabels[tab]);
const views: { key: InboxView; label: string }[] = [
  { key: "inbox", label: "Inbox" },
  { key: "unread", label: "Unread" },
  { key: "archived", label: "Archived" },
];
const SEARCH_DEBOUNCE_MS = 300;

const emptyMessages: Record<InboxView, string> = {
  inbox: "No notifications yet. New activity on your cases will appear here.",
  unread: "You're all caught up. Nothing unread.",
  archived: "Nothing archived.",
};

function useDebounced(value: string, delay: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function NotificationsPage() {
  const [tab, setTab] = useState<CategoryTab>("all");
  const [view, setView] = useState<InboxView>("inbox");
  const [search, setSearch] = useState("");
  const caseQuery = useDebounced(search.trim(), SEARCH_DEBOUNCE_MS);
  const [now] = useState(() => new Date());
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [prefsCategory, setPrefsCategory] = useState<NotificationCategory | undefined>();
  const { actions, toast } = useNotificationRowActions();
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
    // Optimistic changes stay in the cache; the view hides what no longer belongs.
    return merged.filter(
      (item) =>
        Boolean(item.archivedAt) === (view === "archived") &&
        (view !== "unread" || !item.isRead),
    );
  }, [query.data, view]);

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

  return (
    <PageContent className="notifications-page">
      <PageHeader
        title="Notifications"
        description="Unread counts exclude archived items. Search by case reference code."
        actions={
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
        }
      />

      <div className="notifications-page__toolbar">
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
        <label className="notifications-page__search">
          <span>Reference code</span>
          <input
            type="search"
            value={search}
            placeholder="CG-2026-0142"
            autoComplete="off"
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>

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
        {query.isPending ? <LoadingState message="Loading notifications..." /> : null}
        {query.isError ? (
          <ErrorState
            message="Notifications could not be loaded. Please try again."
            onRetry={() => void query.refetch()}
          />
        ) : null}
        {!query.isPending && !query.isError && items.length === 0 ? (
          searching ? (
            <NoResultsState onClear={() => setSearch("")} scopeLabel={`${tabLabel(tab)} notifications`} />
          ) : (
            <EmptyState title="Nothing here" message={emptyMessages[view]} />
          )
        ) : null}
        {showList ? (
          <NotificationList
            items={items}
            now={now}
            actions={actions}
            emptyFocusLabel="Notification list"
            onOpenSettings={(category) => {
              setPrefsCategory(category);
              setPrefsOpen(true);
            }}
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
      {prefsOpen ? (
        <NotificationPreferencesDialog
          open
          initialCategory={prefsCategory}
          onClose={() => setPrefsOpen(false)}
        />
      ) : null}
    </PageContent>
  );
}
