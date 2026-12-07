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
  const refresh = () => client.invalidateQueries({ queryKey: ["farmer-inquiries"] });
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
                  <span className={`request-status-pill request-status-pill--${item.status}`}>{inquiryStatuses[item.status]}</span>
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
      onChanged={refresh}
    /> : null}
  </PageContent>;
}

/**
 * Opens the request named in `?request=`. A request already on the page opens
 * at once; any other is loaded by id, so a shared link works from any page of
 * the list. One that cannot be loaded shows a toast and drops the parameter.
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
  onChanged: () => Promise<void>;
}) {
  const { user } = useAuth();
  const toast = useToast();
  const [initial] = useState(listed);
  const fetched = useQuery({ queryKey: ["farmer-inquiry", user?.uuid, uuid], queryFn: () => getFarmerInquiry(uuid), enabled: !initial, retry: false, gcTime: 0 });
  const unavailable = fetched.isError && !fetched.data;
  const handled = useRef(false);
  useEffect(() => {
    if (!unavailable || handled.current) return;
    handled.current = true;
    toast.show({ message: UNAVAILABLE });
    onClose();
  }, [unavailable, toast, onClose]);
  const item = initial ?? fetched.data;
  return item ? <RequestDialog initialItem={item} items={items} onSelectRequest={onSelectRequest} onClose={onClose} onChanged={onChanged} /> : null;
}

const photoUrl = (photo: FarmerInquiry["photos"][number]) => `${env.apiBaseUrl.replace(/\/$/, "")}${photo.url}`;

/** A thumbnail that opens larger; a photo that will not load says so and keeps a link to it. */
function FarmerPhoto({ photo, onOpen }: { photo: FarmerInquiry["photos"][number]; onOpen: () => void }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <a className="table-action" href={photoUrl(photo)} target="_blank" rel="noreferrer">Photo {photo.position} could not be shown. Open it</a>;
  return <button type="button" className="farmer-photo-button" aria-label={`View farmer photo ${photo.position} larger`} onClick={onOpen}>
    <img src={photoUrl(photo)} alt={`Farmer photo ${photo.position}`} loading="lazy" onError={() => setFailed(true)} />
  </button>;
}

function PhotoLarge({ photo }: { photo: FarmerInquiry["photos"][number] }) {
  const [failed, setFailed] = useState(false);
  return failed
    ? <p role="alert">This photo could not be loaded. <a href={photoUrl(photo)} target="_blank" rel="noreferrer">Open it in a new tab</a></p>
    : <img src={photoUrl(photo)} alt={`Farmer photo ${photo.position}, enlarged`} onError={() => setFailed(true)} style={{ maxWidth: "100%", maxHeight: "70vh", display: "block", margin: "0 auto" }} />;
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
  onChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const [item, setItem] = useState(initialItem);
  const [advisoryUuid, setAdvisoryUuid] = useState("");
  const [body, setBody] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [advisoryExpanded, setAdvisoryExpanded] = useState(false);
  const keepEditing = useRef<HTMLButtonElement | null>(null);
  const advisories = useQuery({ queryKey: ["farmer-inquiries", "advisories"], queryFn: ({ signal }) => listValidatedAdvisories(signal), retry: false, enabled: item.status !== "replied" });
  const replied = item.status === "replied";
  // Only unsent work counts: a typed note or a chosen advisory. Back, links and
  // reload are caught by the shared guard; Cancel, Escape and the backdrop by
  // the dialog below.
  const selectedAdvisory = (advisories.data ?? []).find(advisory => advisory.uuid === advisoryUuid);
  const dirty = !replied && !leaving && (advisoryUuid !== "" || body.trim() !== "");
  useUnsavedWorkGuard(dirty);
  // Leave one render later so the guard has released the draft first.
  useEffect(() => { if (leaving) onClose(); }, [leaving, onClose]);

  const currentIndex = items.findIndex(entry => entry.uuid === item.uuid);
  const prevItem = currentIndex > 0 ? items[currentIndex - 1] : null;
  const nextItem = currentIndex >= 0 && currentIndex < items.length - 1 ? items[currentIndex + 1] : null;
  const nextWaitingItem = items.find(entry => entry.uuid !== item.uuid && (entry.status === "new" || entry.status === "reviewing")) ?? null;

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
  async function reloadRequest() {
    try {
      const latest = await getFarmerInquiry(item.uuid);
      setItem(latest);
      setNeedsRefresh(false);
      setError(latest.status === "replied" ? "The office already sent a reply to this request." : "This request changed. Review the latest details before sending.");
    } catch {
      setError("This request changed and could not be reloaded. Your draft is still here.");
    }
  }
  async function retryReload() {
    setPending(true);
    await reloadRequest();
    setPending(false);
  }
  async function run(action: () => Promise<FarmerInquiry>, done: string, afterReply?: "next-waiting" | "close") {
    if (pending || needsRefresh) return;
    setPending(true);
    setError("");
    try {
      setItem(await action());
      toast.show({ message: done });
      await onChanged();
      if (afterReply === "next-waiting" && nextWaitingItem) {
        onSelectRequest(nextWaitingItem.uuid);
      } else if (afterReply) {
        setLeaving(true);
      }
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) {
        setNeedsRefresh(true);
        await reloadRequest();
        await onChanged();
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

  const photos = item.photos;
  const activePhoto = photos[activePhotoIndex] ?? photos[0] ?? null;
  const viewingIndex = viewing !== null ? photos.findIndex(photo => photo.position === viewing) : -1;
  const canSubmit = !pending && !needsRefresh && Boolean(advisoryUuid || body.trim());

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
    title={`Farmer photo ${viewing ?? ""}`}
    open={viewing !== null && !confirming}
    onClose={() => setViewing(null)}
    footer={<>
      {photos.length > 1 ? <>
        <Button type="button" variant="secondary" disabled={viewingIndex <= 0} onClick={() => setViewing(photos[viewingIndex - 1].position)}>Previous photo</Button>
        <Button type="button" variant="secondary" disabled={viewingIndex < 0 || viewingIndex >= photos.length - 1} onClick={() => setViewing(photos[viewingIndex + 1].position)}>Next photo</Button>
      </> : null}
      <Button type="button" onClick={() => setViewing(null)}>Back to request</Button>
    </>}
  >
    {photos.filter(photo => photo.position === viewing).map(photo => <PhotoLarge key={photo.position} photo={photo} />)}
  </Modal>
  <Modal
    id="farmer-request"
    className="farmer-request-drawer"
    title={`Request from ${item.farmer.name}`}
    open={!confirming && viewing === null}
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
        {item.ai_hint ? <span className="badge disease-badge">AI · {hintLabels[item.ai_hint.label] ?? item.ai_hint.label}{item.ai_hint.confidence_percent === null ? "" : ` · ${item.ai_hint.confidence_percent}%`}</span> : <span>· AI hint: None</span>}
      </div>
      <div className="farmer-drawer-subheader__actions">
        {!replied && item.status === "new" ? <Button type="button" variant="secondary" disabled={pending || needsRefresh} onClick={() => void run(() => startInquiryReview(item.uuid, item.lock_version), "Marked as reviewing.")}>Start reviewing</Button> : null}
        {!replied && item.status === "reviewing" ? <span>Reviewing{item.reviewed_by ? `: ${item.reviewed_by}` : ""}</span> : null}
        <Button type="button" variant="secondary" disabled={pending || !prevItem} onClick={() => prevItem && stepTo(prevItem.uuid)}>Prev</Button>
        <Button type="button" variant="secondary" disabled={pending || !nextItem} onClick={() => nextItem && stepTo(nextItem.uuid)}>Next</Button>
      </div>
    </div>

    <div className="farmer-drawer-grid">
      <div className="farmer-drawer-pane farmer-drawer-pane--evidence">
        {item.concern || item.note ? <dl className="accounts-summary">
          {item.concern ? <><dt>Concern</dt><dd>{concernLabels[item.concern] ?? item.concern}</dd></> : null}
          {item.note ? <><dt>Note</dt><dd>{item.note}</dd></> : null}
        </dl> : null}

        {photos.length > 0 ? <div className="farmer-photo-stage">
          {photos.length > 1 ? <div className="farmer-photo-tabs" role="tablist" aria-label="Farmer photos">
            {photos.map((photo, index) => <button
              key={photo.position}
              type="button"
              role="tab"
              aria-selected={index === activePhotoIndex}
              className="farmer-photo-tab"
              onClick={() => setActivePhotoIndex(index)}
            >
              {photos.length === 2 ? (index === 0 ? "1 · Initial scan" : "2 · Check Again") : `Photo ${photo.position}`}
            </button>)}
          </div> : null}
          {activePhoto ? <div className="farmer-photo-frame">
            <FarmerPhoto key={activePhoto.position} photo={activePhoto} onOpen={() => setViewing(activePhoto.position)} />
          </div> : null}
        </div> : null}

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
