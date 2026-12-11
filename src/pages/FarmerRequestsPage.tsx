import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError } from "../api/ApiError";
import { useAuth } from "../auth/useAuth";
import { ExportMenu } from "../components/reports/ExportMenu";
import { Button } from "../components/ui/Button";
import { AppliedFilterChips } from "../components/ui/AppliedFilterChips";
import type { AppliedFilterChip } from "../components/ui/AppliedFilterChips";
import { confirmDiscardUnsavedChanges } from "../components/ui/confirmDiscard";
import { SelectFilter } from "../components/ui/FormControls";
import { highlightMatch } from "../components/ui/highlightMatch";
import { ListState } from "../components/ui/ListState";
import { Modal } from "../components/ui/Modal";
import { Pagination } from "../components/ui/Pagination";
import { useToast } from "../components/ui/toastContext";
import { useUnsavedWorkGuard } from "../components/ui/unsavedWorkContext";
import { PageContent } from "../components/layout/Page";
import { WorkspaceFreshness } from "../components/layout/WorkspaceFreshness";
import { env } from "../config/env";
import { knownBarangays } from "../domain/locationScope";
import { useListParams } from "../hooks/useListParams";
import { formatDateTime } from "../lib/formatters";
import { requestWaiting } from "../lib/farmerRequestWaiting";
import {
  concernLabels,
  askForMore,
  withdrawFollowup,
  exportFarmerInquiries,
  FARMER_REQUESTS_PAUSED,
  getFarmerInquiry,
  isFarmerRequestsPaused,
  hintLabels,
  inquiryStatuses,
  listFarmerInquiries,
  listValidatedAdvisories,
  replyToInquiry,
  startInquiryReview,
} from "../services/farmerInquiries.api";
import type { FarmerInquiry, InquiryStatus } from "../services/farmerInquiries.api";
import "./FarmerRequestsPage.css";

const listSchema = z.object({
  status: z.enum(["new", "reviewing", "replied"]).optional(),
  barangay: z.string().refine(value => knownBarangays.includes(value)).optional(),
  q: z.string().max(160).default(""),
  sort: z.enum(["waiting", "-created_at"]).default("waiting"),
  page: z.coerce.number().int().min(1).default(1),
  request: z.uuid().optional(),
});
const UNAVAILABLE = "That request isn't available";
const pillStatuses: ("" | InquiryStatus)[] = ["", "new", "reviewing", "replied"];

function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export function FarmerRequestsPage() {
  const { user } = useAuth();
  const client = useQueryClient();
  const toast = useToast();
  const now = useNow(60_000);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const list = useListParams(listSchema, { memoryKey: "farmer-requests", keepOnClear: ["sort", "request"] });
  const { params } = list;
  const status: "" | InquiryStatus = params.status ?? "";
  const barangay = params.barangay ?? "";
  const search = params.q;
  useEffect(() => { document.title = "CaneGuard | Farmer requests"; }, []);

  // A link whose id is not even a UUID is as unavailable as one that is missing.
  const requestInvalid = list.invalidKeys.includes("request");
  const { setParams } = list;
  useEffect(() => {
    if (!requestInvalid) return;
    toast.show({ message: UNAVAILABLE });
    setParams({ request: null }, { replace: true });
  }, [requestInvalid, setParams, toast]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "/" || params.request) return;
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      event.preventDefault();
      searchRef.current?.focus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [params.request]);

  const filters = { page: params.page, status, barangay, sort: params.sort, search };
  const query = useQuery({
    queryKey: ["farmer-inquiries", user?.uuid, filters],
    queryFn: ({ signal }) => listFarmerInquiries(filters, signal),
    retry: false,
    gcTime: 0,
    placeholderData: keepPreviousData,
  });
  const result = query.data;
  const paused = query.isError && isFarmerRequestsPaused(query.error);
  const counts = result?.meta.counts;
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: ["farmer-inquiries"] }),
    client.invalidateQueries({ queryKey: ["farmer-inquiry", user?.uuid, params.request] }),
  ]);
  const refreshList = async () => {
    const fresh = await query.refetch({ throwOnError: true });
    return fresh.data?.data ?? [];
  };
  const openRequest = (uuid: string) => list.setParams({ request: uuid, page: params.page });
  const closeRequest = () => list.setParams({ request: null, page: params.page }, { replace: true });

  const chips: AppliedFilterChip[] = [
    ...(status ? [{ key: "status", label: `Status: ${inquiryStatuses[status]}` }] : []),
    ...(barangay ? [{ key: "barangay", label: `Barangay: ${barangay}` }] : []),
    ...(search ? [{ key: "q", label: `Search: ${search}` }] : []),
  ];
  const hasFilters = chips.length > 0;
  const [exporting, setExporting] = useState(false);
  const exportCsv = async () => {
    setExporting(true);
    try {
      const { blob, filename } = await exportFarmerInquiries({ status, barangay, sort: params.sort, search });
      if (typeof URL.createObjectURL === "function") {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 0);
      }
      toast.show({ message: hasFilters ? "Farmer requests CSV downloaded for the current filters." : "Farmer requests CSV downloaded." });
    } catch (failure) {
      toast.show({ message: isFarmerRequestsPaused(failure) ? FARMER_REQUESTS_PAUSED : failure instanceof ApiError && failure.status === 429 ? "Too many exports. Wait a minute and try again." : "The CSV could not be downloaded. Try again." });
    } finally {
      setExporting(false);
    }
  };
  const updating = query.isFetching && !query.isPending;

  function onRowKeyDown(event: ReactKeyboardEvent<HTMLTableRowElement>, uuid: string) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openRequest(uuid);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "j") {
      event.preventDefault();
      (event.currentTarget.nextElementSibling as HTMLElement | null)?.focus();
      return;
    }
    if (event.key === "ArrowUp" || event.key === "k") {
      event.preventDefault();
      (event.currentTarget.previousElementSibling as HTMLElement | null)?.focus();
    }
  }

  return <PageContent className="farmer-requests-page">
    <header className="farmer-requests-header">
      <div className="farmer-requests-header__title-row">
        <h1>Farmer requests</h1>
        {result ? <p className="farmer-requests-header__meta">{result.meta.waiting} waiting for a reply. Not part of cases, maps or reports.</p> : null}
      </div>
      <div className="farmer-requests-header__actions">
        <WorkspaceFreshness
          updatedAt={query.dataUpdatedAt || undefined}
          fetching={updating}
          refreshFailed={query.isError && !!result && !paused}
          onRetry={() => void refresh()}
        />
        <Button type="button" variant="secondary" disabled={updating} onClick={() => void refresh()}>Refresh</Button>
        <ExportMenu actions={[{ key: "csv", label: exporting ? "Preparing CSV" : "Export CSV", disabled: exporting || paused, onSelect: () => void exportCsv() }]} />
      </div>
    </header>

    <div className="farmer-requests-surface">
      <div className="farmer-requests-command-bar" role="region" aria-label="Farmer requests filters">
        <div className="farmer-requests-tabs" role="group" aria-label="Filter requests by status">
          {pillStatuses.map(value => {
            const name = value ? inquiryStatuses[value] : "All";
            const count = counts ? (value ? counts[value] : counts.new + counts.reviewing + counts.replied) : undefined;
            return <button key={value || "all"} type="button" className="farmer-requests-tab" aria-pressed={status === value} aria-label={count === undefined ? undefined : `${name}, ${count}`} onClick={() => list.setParams({ status: value || null })}>
              <span>{name}</span>{count === undefined ? null : <span className="farmer-requests-tab__count">{count}</span>}
            </button>;
          })}
        </div>

        <div className="farmer-requests-controls">
          <label className="sr-only" htmlFor="farmer-requests-search">Search farmer or landmark</label>
          <input
            ref={searchRef}
            id="farmer-requests-search"
            type="search"
            className="farmer-requests-search"
            value={list.search}
            onChange={event => list.setSearch(event.target.value)}
            placeholder="Search farmer or landmark (/)"
            aria-label="Search farmer or landmark"
          />
          <SelectFilter label="Barangay" value={barangay} onChange={event => list.setParams({ barangay: event.target.value || null })}>
            <option value="">All barangays</option>
            {knownBarangays.map(name => <option key={name} value={name}>{name}</option>)}
          </SelectFilter>
          <SelectFilter label="Sort by" value={params.sort} onChange={event => list.setParams({ sort: event.target.value as "waiting" | "-created_at" })}>
            <option value="waiting">Waiting longest</option>
            <option value="-created_at">Newest first</option>
          </SelectFilter>
        </div>
      </div>

      {hasFilters ? <div style={{ padding: "8px 16px 0" }}>
        <AppliedFilterChips label="Farmer request filters" chips={chips} onRemove={key => list.setParams({ [key]: null })} onClear={list.clearFilters} />
      </div> : null}

      {paused ? <p className="queue-refresh-warning" role="alert" style={{ margin: "8px 16px" }}>{FARMER_REQUESTS_PAUSED}</p> : null}
      {query.isError && result && !paused ? <p className="queue-refresh-warning" role="alert" style={{ margin: "8px 16px" }}>The latest refresh failed. Showing the most recently loaded requests.</p> : null}

      <div aria-busy={updating}>
        <ListState
          isLoading={query.isPending}
          isError={query.isError && !result && !paused}
          isEmpty={result?.data.length === 0}
          hasActiveFilters={hasFilters}
          onClear={list.clearFilters}
          onRetry={() => void query.refetch()}
          columns={7}
          loadingMessage="Loading farmer requests…"
          errorMessage="Farmer requests could not be loaded."
          emptyTitle="No farmer requests."
          emptyMessage="Requests sent by farmers will appear here."
          noResultsTitle="No farmer requests match these filters"
          noResultsMessage="Try another status or barangay, or clear the filters."
        />
        {result && result.data.length > 0 ? <div className="farmer-requests-table-wrap">
          <table className="report-table farmer-requests-table">
            <caption className="sr-only">Farmer requests</caption>
            <thead>
              <tr>
                <th scope="col" className="farmer-requests-table__col-farmer">Farmer</th>
                <th scope="col" className="farmer-requests-table__col-barangay">Barangay</th>
                <th scope="col" className="farmer-requests-table__col-hint">AI hint (unverified)</th>
                <th scope="col" className="farmer-requests-table__col-received">Received</th>
                <th scope="col" className="farmer-requests-table__col-waiting">Waiting</th>
                <th scope="col" className="farmer-requests-table__col-status">Status</th>
                <th scope="col" className="farmer-requests-table__col-action">Action</th>
              </tr>
            </thead>
            <tbody>{result.data.map(item => {
              const waiting = item.status === "replied" ? null : requestWaiting(item.created_at, now);
              const concernText = item.concern ? (concernLabels[item.concern] ?? item.concern) : null;
              const photoCountText = `${item.photos.length} ${item.photos.length === 1 ? "photo" : "photos"}`;
              return <tr
                key={item.uuid}
                tabIndex={0}
                className={`request-row${waiting?.overdue ? " request-row--overdue" : ""}`}
                onClick={() => openRequest(item.uuid)}
                onKeyDown={event => onRowKeyDown(event, item.uuid)}
              >
                <td data-label="Farmer">
                  <span className="request-row__primary">{highlightMatch(item.farmer.name, search)}</span>
                  <span className="request-row__sub">{concernText ? `${concernText} · ${photoCountText}` : photoCountText}</span>
                </td>
                <td data-label="Barangay">
                  {highlightMatch(item.barangay, search)}
                  {item.landmark ? <small className="request-row__landmark">{highlightMatch(item.landmark, search)}</small> : null}
                </td>
                <td data-label="AI hint (unverified)">{item.ai_hint ? <span className="badge disease-badge">AI · {hintLabels[item.ai_hint.label] ?? item.ai_hint.label}</span> : "None"}</td>
                <td data-label="Received">{item.created_at ? formatDateTime(item.created_at) : ""}</td>
                <td data-label="Waiting">{item.status === "replied"
                  ? (item.replied_at ? `Replied ${formatDateTime(item.replied_at)}` : "Replied")
                  : waiting ? <>{waiting.label}{waiting.overdue ? <> <span className="badge request-overdue-badge">Overdue</span></> : null}</> : ""}</td>
                <td data-label="Status">
                  <span className={`request-status-pill request-status-pill--${item.status}`}>{item.status !== "replied" && (item.followup_state ?? item.followups?.at(-1)?.state) === "waiting" ? "Waiting for farmer" : item.status !== "replied" && (item.followup_state ?? item.followups?.at(-1)?.state) === "answered" ? "Farmer responded" : inquiryStatuses[item.status]}</span>
                  {item.status === "reviewing" && item.reviewed_by ? <span className="request-row__sub">{item.reviewed_by}</span> : null}
                </td>
                <td data-label="Action"><Button variant="secondary" aria-label={`Open request from ${item.farmer.name}`} onClick={event => { event.stopPropagation(); openRequest(item.uuid); }}>Open</Button></td>
              </tr>;
            })}</tbody>
          </table>
        </div> : null}
      </div>
    </div>

    {result ? <Pagination currentPage={result.meta.page} pageCount={Math.max(1, Math.ceil(result.meta.total / result.meta.per_page))} itemCount={result.meta.total} itemLabel="farmer requests" onPageChange={list.setPage} /> : null}
    {params.request ? <RequestDialogHost
      key={params.request}
      uuid={params.request}
      items={result?.data ?? []}
      listed={result?.data.find(item => item.uuid === params.request)}
      onSelectRequest={openRequest}
      onClose={closeRequest}
      onChanged={refreshList}
    /> : null}
  </PageContent>;
}

/**
 * Opens the request named in `?request=`. A request already on the page opens
 * at once; any other is loaded by id, so a shared link works from any page of
 * the list. An unavailable request closes; a transient load failure can be retried.
 */
function RequestDialogHost({
  uuid,
  items,
  listed,
  onSelectRequest,
  onClose,
  onChanged,
}: {
  uuid: string;
  items: FarmerInquiry[];
  listed: FarmerInquiry | undefined;
  onSelectRequest: (uuid: string) => void;
  onClose: () => void;
  onChanged: () => Promise<FarmerInquiry[]>;
}) {
  const { user } = useAuth();
  const toast = useToast();
  const fetched = useQuery({ queryKey: ["farmer-inquiry", user?.uuid, uuid], queryFn: () => getFarmerInquiry(uuid), retry: false, gcTime: 0 });
  const unavailable = fetched.isError && !fetched.data && fetched.error instanceof ApiError && [403, 404].includes(fetched.error.status ?? 0);
  const handled = useRef(false);
  useEffect(() => {
    if (!unavailable || handled.current) return;
    handled.current = true;
    toast.show({ message: UNAVAILABLE });
    onClose();
  }, [unavailable, toast, onClose]);
  const item = fetched.data ?? (listed?.followups ? listed : undefined);
  if (item) return <RequestDialog initialItem={item} items={items} onSelectRequest={onSelectRequest} onClose={onClose} onChanged={onChanged} />;
  if (fetched.isError && !unavailable) return <Modal id="farmer-request-retry" title="Request could not be loaded" open onClose={onClose} footer={<Button type="button" onClick={() => void fetched.refetch()}>Retry</Button>}><p>The request could not be loaded. Try again.</p></Modal>;
  return null;
}

const photoUrl = (photo: FarmerInquiry["photos"][number]) => `${env.apiBaseUrl.replace(/\/$/, "")}${photo.url}`;

const photoLabel = (index: number, total: number) => total === 2 ? (index === 0 ? "Initial scan" : "Check Again") : `Photo ${index + 1}`;

function PhotoImage({ photo, actual = false }: { photo: FarmerInquiry["photos"][number]; actual?: boolean }) {
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  return <div className={`farmer-image${actual ? " farmer-image--actual" : ""}`} tabIndex={actual ? 0 : undefined} role={actual ? "region" : undefined} aria-label={actual ? "Photo at actual size. Scroll to inspect." : undefined}>
    {state === "loading" ? <span className="farmer-image__state" role="status">Loading photo…</span> : null}
    {state === "failed" ? <div className="farmer-image__state" role="alert">Photo {photo.position} could not be loaded.
      <Button type="button" variant="secondary" onClick={() => { setState("loading"); setAttempt(value => value + 1); }}>Retry photo</Button>
      <a href={photoUrl(photo)} target="_blank" rel="noreferrer">Open in new tab</a>
    </div> : null}
    {state !== "failed" ? <img key={attempt} src={photoUrl(photo)} alt={`Farmer photo ${photo.position}`} onLoad={() => setState("loaded")} onError={() => setState("failed")} /> : null}
  </div>;
}

function RequestDialog({
  initialItem,
  items,
  onSelectRequest,
  onClose,
  onChanged,
}: {
  initialItem: FarmerInquiry;
  items: FarmerInquiry[];
  onSelectRequest: (uuid: string) => void;
  onClose: () => void;
  onChanged: () => Promise<FarmerInquiry[]>;
}) {
  const toast = useToast();
  const [item, setItem] = useState(initialItem);
  const [receivedItem, setReceivedItem] = useState(initialItem);
  function publishItem(latest: FarmerInquiry) {
    setItem(current => latest.lock_version >= current.lock_version ? latest : current);
  }
  if (initialItem !== receivedItem) {
    setReceivedItem(initialItem);
    publishItem(initialItem);
  }
  const [advisoryUuid, setAdvisoryUuid] = useState("");
  const [body, setBody] = useState("");
  const [askPrompt, setAskPrompt] = useState("");
  const [askType, setAskType] = useState<"information" | "photo" | "both">("information");
  const [uncertainAsk, setUncertainAsk] = useState<{ key: string; prompt: string; requested: typeof askType; version: number } | null>(null);
  const askTypeRef = useRef(askType);
  const [comparisonId, setComparisonId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [compare, setCompare] = useState(false);
  const [actual, setActual] = useState(false);
  const photoOpener = useRef<HTMLButtonElement | null>(null);
  const singleModeButton = useRef<HTMLButtonElement | null>(null);
  const previousPhotoButton = useRef<HTMLButtonElement | null>(null);
  const nextPhotoButton = useRef<HTMLButtonElement | null>(null);
  const restorePhotoFocus = useRef(false);
  useEffect(() => { if (!viewing && restorePhotoFocus.current) { photoOpener.current?.focus(); restorePhotoFocus.current = false; } }, [viewing]);
  const [activePhotoId, setActivePhotoId] = useState("");
  const [advisoryExpanded, setAdvisoryExpanded] = useState(false);
  const keepEditing = useRef<HTMLButtonElement | null>(null);
  const advisories = useQuery({ queryKey: ["farmer-inquiries", "advisories"], queryFn: ({ signal }) => listValidatedAdvisories(signal), retry: false, enabled: item.status !== "replied" });
  const replied = item.status === "replied";
  // Only unsent work counts: a typed note or a chosen advisory. Back, links and
  // reload are caught by the shared guard; Cancel, Escape and the backdrop by
  // the dialog below.
  const selectedAdvisory = (advisories.data ?? []).find(advisory => advisory.uuid === advisoryUuid);
  const dirty = !replied && !leaving && (advisoryUuid !== "" || body.trim() !== "" || askPrompt.trim() !== "");
  useUnsavedWorkGuard(dirty);
  // Leave one render later so the guard has released the draft first.
  useEffect(() => { if (leaving) onClose(); }, [leaving, onClose]);

  const currentIndex = items.findIndex(entry => entry.uuid === item.uuid);
  const prevItem = currentIndex > 0 ? items[currentIndex - 1] : null;
  const nextItem = currentIndex >= 0 && currentIndex < items.length - 1 ? items[currentIndex + 1] : null;
  const activeAsk = item.followups?.find(round => round.state === "waiting");

  function stepTo(targetUuid: string) {
    if (pending) return;
    if (!confirmDiscardUnsavedChanges(dirty)) return;
    onSelectRequest(targetUuid);
  }

  function requestClose() {
    if (pending) return;
    if (dirty) setConfirming(true);
    else setLeaving(true);
  }
  async function reloadRequest(changed = false) {
    try {
      const latest = await getFarmerInquiry(item.uuid);
      publishItem(latest);
      setNeedsRefresh(false);
      setError(latest.status === "replied" ? "The office already sent a reply to this request." : changed ? "This request changed. Review the latest details before sending." : "");
    } catch {
      setError("This request changed and could not be reloaded. Your draft is still here.");
    }
  }
  async function retryReload() {
    setPending(true);
    await reloadRequest();
    await onChanged().catch(() => setError("The request list could not be refreshed. Try again."));
    setPending(false);
  }
  async function run(action: () => Promise<FarmerInquiry>, done: string, afterReply?: "next-waiting" | "close") {
    if (pending || needsRefresh) return;
    setPending(true);
    setError("");
    try {
      publishItem(await action());
      toast.show({ message: done });
      let fresh: FarmerInquiry[] | null = null;
      try {
        fresh = await onChanged();
      } catch {
        if (afterReply) setError("Reply sent, but the request list could not be refreshed. Refresh before navigating.");
      }
      if (afterReply === "next-waiting" && fresh) {
        const next = fresh.find(entry => entry.uuid !== item.uuid && entry.status !== "replied" && (entry.followup_state ?? entry.followups?.at(-1)?.state) !== "waiting");
        if (next) onSelectRequest(next.uuid);
        else setLeaving(true);
      } else if (afterReply === "close") {
        setLeaving(true);
      }
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) {
        setNeedsRefresh(true);
        await reloadRequest(true);
        await onChanged().catch(() => undefined);
      } else if (isFarmerRequestsPaused(failure)) {
        setError(FARMER_REQUESTS_PAUSED);
      } else if (failure instanceof ApiError && failure.status === 422) {
        setError(failure.errors ? Object.values(failure.errors).flat().join(" ") : failure.message);
      } else {
        setError("Not confirmed. Reload the list and check the request before trying again.");
      }
    } finally {
      setPending(false);
    }
  }
  async function sendAsk(retry: boolean) {
    if (pending || needsRefresh) return;
    const attempt = retry ? uncertainAsk : { key: crypto.randomUUID(), prompt: askPrompt.trim(), requested: askType, version: item.lock_version };
    if (!attempt || !attempt.prompt) return;
    setPending(true);
    setError("");
    try {
      const latest = await askForMore(item.uuid, { expected_lock_version: attempt.version, client_uuid: attempt.key, requested: attempt.requested, prompt: attempt.prompt });
      publishItem(latest);
      setUncertainAsk(null);
      if (!retry) setAskPrompt(current => current.trim() === attempt.prompt && askTypeRef.current === attempt.requested ? "" : current);
      toast.show({ message: retry ? "Previous ask confirmed. Review your draft before sending another." : "Ask sent." });
      await onChanged().catch(() => setError("The request list could not be refreshed. Try again."));
    } catch (failure) {
      if (failure instanceof ApiError && [409, 422].includes(failure.status ?? 0)) {
        setUncertainAsk(null);
        if (failure.status === 409) {
          setNeedsRefresh(true);
          await reloadRequest(true);
          await onChanged().catch(() => setError("The request list could not be refreshed. Try again."));
        } else setError(failure.errors ? Object.values(failure.errors).flat().join(" ") : failure.message);
      } else if (failure instanceof ApiError && ["FOLLOWUPS_PAUSED", "FEATURE_PAUSED"].includes(failure.code ?? "")) {
        setUncertainAsk(null);
        setError(failure.code === "FOLLOWUPS_PAUSED" ? "New follow-ups are paused. Existing requests remain available." : FARMER_REQUESTS_PAUSED);
      } else {
        setUncertainAsk(attempt);
        setError("The previous ask was not confirmed. Retry the original ask before sending another.");
      }
    } finally {
      setPending(false);
    }
  }
  function submitReply(afterReply: "close" | "next-waiting") {
    void run(
      () => replyToInquiry(item.uuid, {
        expected_lock_version: item.lock_version,
        ...(advisoryUuid ? { advisory_uuid: advisoryUuid } : {}),
        ...(body.trim() ? { body: body.trim() } : {}),
      }),
      "Reply sent.",
      afterReply,
    );
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    submitReply("close");
  }

  const photos = [...item.photos.map(photo => ({ ...photo, id: `original:${photo.position}` })), ...(item.followups ?? []).filter(round => round.photo !== null).map(round => ({ ...round.photo!, id: `followup:${round.uuid}`, position: item.photos.length + round.round }))];
  const labelForPhoto = (index: number) => index < item.photos.length ? photoLabel(index, item.photos.length) : `Follow-up photo · round ${(item.followups ?? []).filter(round => round.photo !== null)[index - item.photos.length]?.round}`;
  const activePhotoIndex = Math.max(0, photos.findIndex(photo => photo.id === activePhotoId));
  const activePhoto = photos[activePhotoIndex] ?? null;
  const comparisonIndex = Math.max(0, photos.findIndex(photo => photo.id === comparisonId));
  function selectPhoto(index: number) { setActivePhotoId(photos[index]?.id ?? ""); setActual(false); }
  function closeViewer() { restorePhotoFocus.current = true; setViewing(false); }
  const canSubmit = !pending && !needsRefresh && !activeAsk && Boolean(advisoryUuid || body.trim());

  return <>
  <Modal
    id="discard-reply"
    title="Discard your reply?"
    description={`Your reply to ${item.farmer.name} has not been sent. Discarding it cannot be undone.`}
    open={confirming}
    onClose={() => setConfirming(false)}
    initialFocusRef={keepEditing}
    footer={<>
      <Button ref={keepEditing} type="button" onClick={() => setConfirming(false)}>Keep editing</Button>
      <Button type="button" variant="secondary" onClick={() => { setConfirming(false); setLeaving(true); }}>Discard reply</Button>
    </>}
  ><p>The note or advisory you chose for this request will be lost.</p></Modal>
  <Modal
    id="farmer-photo"
    className="farmer-photo-viewer"
    title="Farmer photos"
    open={viewing && !confirming}
    onClose={closeViewer}
    footer={<>
      {!compare && photos.length > 1 ? <>
        <Button type="button" variant="secondary" ref={previousPhotoButton} disabled={activePhotoIndex <= 0} onClick={() => { if (activePhotoIndex === 1) nextPhotoButton.current?.focus(); selectPhoto(activePhotoIndex - 1); }}>Previous photo</Button>
        <Button type="button" variant="secondary" ref={nextPhotoButton} disabled={activePhotoIndex >= photos.length - 1} onClick={() => { if (activePhotoIndex === photos.length - 2) previousPhotoButton.current?.focus(); selectPhoto(activePhotoIndex + 1); }}>Next photo</Button>
      </> : null}
      <Button type="button" onClick={closeViewer}>Back to request</Button>
    </>}
  >
    <div className="farmer-viewer-tools">
      <span aria-live="polite">{compare ? "Comparing 2 photos" : `${activePhotoIndex + 1} of ${photos.length} · ${labelForPhoto(activePhotoIndex)}`}</span>
      {photos.length > 1 ? <div className="farmer-viewer-buttons" role="group" aria-label="Viewer mode">
        <Button ref={singleModeButton} type="button" variant="secondary" aria-pressed={!compare} onClick={() => { setCompare(false); setActual(false); }}>Single photo</Button>
        <Button type="button" variant="secondary" aria-pressed={compare} onClick={() => { setComparisonId(photos[activePhotoIndex === 0 ? 1 : 0]?.id ?? ""); setCompare(true); setActual(false); }}>Compare both</Button>
      </div> : null}
      {compare ? <label>Compare with <select aria-label="Compare with" value={comparisonIndex} onChange={event => setComparisonId(photos[Number(event.target.value)]?.id ?? "")}>{photos.map((photo, index) => <option key={photo.id} value={index} disabled={index === activePhotoIndex}>{labelForPhoto(index)}</option>)}</select></label> : null}
      {!compare ? <div className="farmer-viewer-buttons" role="group" aria-label="Photo size">
        <Button type="button" variant="secondary" aria-pressed={!actual} onClick={() => setActual(false)}>Fit</Button>
        <Button type="button" variant="secondary" aria-pressed={actual} onClick={() => setActual(true)}>Actual size</Button>
      </div> : null}
    </div>
    <div className={`farmer-viewer-grid${compare ? " farmer-viewer-grid--compare" : ""}`}>
      {photos.map((photo, index) => index === activePhotoIndex || (compare && index === comparisonIndex) ? <section className="farmer-viewer-cell" key={photo.id}>
        <PhotoImage photo={photo} actual={actual && !compare} />
        <div className="farmer-viewer-caption"><strong>{index + 1} · {labelForPhoto(index)}</strong>{compare ? <Button type="button" variant="secondary" aria-label={`View ${labelForPhoto(index)} alone`} onClick={() => { singleModeButton.current?.focus(); selectPhoto(index); setCompare(false); }}>View alone</Button> : null}</div>
      </section> : null)}
    </div>
  </Modal>
  <Modal
    id="farmer-request"
    className="farmer-request-drawer"
    title={`Request from ${item.farmer.name}`}
    open={!confirming && !viewing}
    onClose={requestClose}
    disabled={pending}
    footer={replied
      ? <Button type="button" variant="secondary" onClick={requestClose}>Close</Button>
      : <>
        <Button type="button" variant="secondary" disabled={pending} onClick={requestClose}>Cancel</Button>
        <div className="farmer-drawer-subheader__actions">
          <Button type="submit" form="farmer-reply-form" disabled={!canSubmit}>{pending ? "Sending…" : "Send reply"}</Button>
          <Button type="button" variant="secondary" disabled={!canSubmit} onClick={() => submitReply("next-waiting")}>Send &amp; next waiting</Button>
        </div>
      </>}
  >
    <div className="farmer-drawer-subheader">
      <div className="farmer-drawer-subheader__meta">
        <span>{item.barangay}{item.landmark ? ` · ${item.landmark}` : ""}</span>
        {item.created_at ? <span>· {formatDateTime(item.created_at)}</span> : null}
        <span className={`request-status-pill request-status-pill--${item.status}`}>{inquiryStatuses[item.status]}</span>
      </div>
      <div className="farmer-drawer-subheader__actions">
        <Button type="button" variant="secondary" disabled={pending} onClick={() => void retryReload()}>Refresh request</Button>
        {!replied && item.status === "new" ? <Button type="button" variant="secondary" disabled={pending || needsRefresh} onClick={() => void run(() => startInquiryReview(item.uuid, item.lock_version), "Marked as reviewing.")}>Start reviewing</Button> : null}
        {!replied && item.status === "reviewing" ? <span>Reviewing{item.reviewed_by ? `: ${item.reviewed_by}` : ""}</span> : null}
        <Button type="button" variant="secondary" disabled={pending || !prevItem} onClick={() => prevItem && stepTo(prevItem.uuid)}>Prev</Button>
        <Button type="button" variant="secondary" disabled={pending || !nextItem} onClick={() => nextItem && stepTo(nextItem.uuid)}>Next</Button>
      </div>
    </div>

    <div className="farmer-drawer-grid">
      <div className="farmer-drawer-pane farmer-drawer-pane--evidence">
        <section className="farmer-photo-stage" aria-label="Farmer photos">
          <div className="farmer-photo-heading"><h3>Farmer photos</h3><div><span aria-live="polite">{photos.length ? `${activePhotoIndex + 1} of ${photos.length}` : "0 photos"}</span>{activePhoto ? <Button ref={photoOpener} type="button" variant="secondary" onClick={() => { setCompare(false); setActual(false); setViewing(true); }}>Open viewer</Button> : null}</div></div>
          {activePhoto ? <div className="farmer-photo-frame"><PhotoImage key={activePhoto.id} photo={activePhoto} /></div> : <p className="farmer-photo-empty">No photos available</p>}
          {photos.length > 1 ? <div className="farmer-photo-tabs" role="group" aria-label="Photo selection">
            {photos.map((photo, index) => <button key={photo.id} type="button" aria-pressed={index === activePhotoIndex} className="farmer-photo-tab" onClick={() => selectPhoto(index)}>
              <img src={photoUrl(photo)} alt="" />{index + 1} · {labelForPhoto(index)}
            </button>)}
          </div> : null}
        </section>

        {(item.followups ?? []).map(round => <section key={round.uuid} className="farmer-reply-card">
          <p className="farmer-reply-card__meta"><strong>Follow-up {round.round}</strong> · {round.state === "waiting" ? "Waiting for farmer" : round.state === "answered" ? "Farmer responded" : "Withdrawn"}{round.created_at ? ` · ${formatDateTime(round.created_at)}` : ""}</p>
          <p>{round.prompt}</p>
          {round.answer ? <p>{round.answer}</p> : null}
          {round.answered_at ? <p>{formatDateTime(round.answered_at)}</p> : null}
          {round.missing_information ? <p>Information not provided</p> : null}
          {round.missing_photo ? <p>Photo not provided</p> : null}
        </section>)}
        {item.replies.map(reply => <div key={reply.uuid} className="farmer-reply-card">
          <p className="farmer-reply-card__meta">
            <strong>{reply.advisory_title ?? "Office note"}</strong> · {reply.author_name ?? "Office"}
            {reply.created_at ? ` · ${formatDateTime(reply.created_at)}` : ""}
          </p>
          {reply.advisory_content_snapshot != null || reply.officer_note != null
            ? <>
              {reply.advisory_content_snapshot ? <p>{reply.advisory_content_snapshot}</p> : null}
              {reply.officer_note ? <p><em>Officer note:</em> {reply.officer_note}</p> : null}
            </>
            : <p>{reply.body}</p>}
        </div>)}
      </div>

      <div className="farmer-drawer-pane">
        <div className="farmer-request-context">
          {item.concern ? <h3>{concernLabels[item.concern] ?? item.concern}</h3> : null}
          {item.note ? <p>{item.note}</p> : null}
          {item.ai_hint ? <span className="badge disease-badge">AI hint · {hintLabels[item.ai_hint.label] ?? item.ai_hint.label}{item.ai_hint.confidence_percent === null ? "" : ` · ${item.ai_hint.confidence_percent}%`} · Unverified</span> : null}
        </div>
        {!replied && activeAsk ? <p>Withdraw the active ask before sending a final reply. <Button type="button" variant="secondary" disabled={pending || needsRefresh} onClick={() => void run(() => withdrawFollowup(item.uuid, activeAsk.uuid, item.lock_version), "Ask withdrawn.")}>Withdraw ask</Button></p> : null}
        {uncertainAsk ? <section aria-label="Original ask awaiting retry">
          <p>Retrying can send this original ask if it was not received.</p>
          <p>Request: {uncertainAsk.requested === "both" ? "Both" : uncertainAsk.requested === "photo" ? "Photo" : "Information"}</p>
          <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{uncertainAsk.prompt}</p>
          <Button type="button" variant="secondary" disabled={pending || needsRefresh} onClick={() => void sendAsk(true)}>Retry original ask</Button>
        </section> : null}
        {!replied && item.status === "reviewing" && !activeAsk && item.followups_enabled ? <section aria-label="Ask for more">
          <h3>Ask for more</h3>
          <label className="settings-field"><span>Request</span><select value={askType} onChange={event => { const value = event.target.value as typeof askType; askTypeRef.current = value; setAskType(value); }}><option value="information">Information</option><option value="photo">Photo</option><option value="both">Both</option></select></label>
          <label className="settings-field"><span>Prompt</span><textarea maxLength={1000} value={askPrompt} onChange={event => setAskPrompt(event.target.value)} /></label>
          <Button type="button" disabled={pending || needsRefresh || !!uncertainAsk || !askPrompt.trim()} onClick={() => void sendAsk(false)}>Send ask</Button>
        </section> : null}
        {!replied ? <h3>Reply to farmer</h3> : null}
        {error ? <p role="alert">{error}</p> : null}
        {needsRefresh ? <Button type="button" variant="secondary" disabled={pending} onClick={() => void retryReload()}>Reload request</Button> : null}
        {replied ? <p className="farmer-requests-header__meta">This request has been replied to.</p> : <form id="farmer-reply-form" className="settings-form" onSubmit={submit}>
          <label className="settings-field"><span>Validated advisory</span>
            <select value={advisoryUuid} disabled={pending || advisories.isPending} onChange={event => { setAdvisoryUuid(event.target.value); setAdvisoryExpanded(false); }}>
              <option value="">{advisories.isPending ? "Loading advisories…" : "None"}</option>
              {(advisories.data ?? []).map(advisory => <option key={advisory.uuid} value={advisory.uuid}>{advisory.code} · {advisory.title}</option>)}
            </select>
          </label>
          {advisories.isError ? <div role="alert" className="farmer-drawer-subheader__actions">
            <span>Advisories could not be loaded.</span>
            <Button type="button" variant="secondary" onClick={() => void advisories.refetch()}>Retry</Button>
          </div> : null}
          {selectedAdvisory ? <div className="farmer-advisory-preview" data-testid="advisory-preview">
            <span className="farmer-reply-card__meta">Advisory text the farmer will receive</span>
            <p className={`farmer-advisory-preview__text${advisoryExpanded ? "" : " farmer-advisory-preview__text--clamped"}`}>{selectedAdvisory.content}</p>
            <div>
              <button type="button" className="table-action" onClick={() => setAdvisoryExpanded(prev => !prev)}>
                {advisoryExpanded ? "Collapse" : "Show full"}
              </button>
            </div>
          </div> : null}
          <label className="settings-field"><span>Note to the farmer</span>
            <textarea value={body} maxLength={1000} rows={4} disabled={pending} onChange={event => setBody(event.target.value)} />
          </label>
          <div className="farmer-note-counter">
            <span>Optional</span>
            <span>{body.length}/1,000</span>
          </div>
        </form>}
      </div>
    </div>
  </Modal>
  </>;
}
