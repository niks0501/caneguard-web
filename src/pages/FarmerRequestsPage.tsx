import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError } from "../api/ApiError";
import { useAuth } from "../auth/useAuth";
import { ExportMenu } from "../components/reports/ExportMenu";
import { Button } from "../components/ui/Button";
import { AppliedFilterChips } from "../components/ui/AppliedFilterChips";
import type { AppliedFilterChip } from "../components/ui/AppliedFilterChips";
import { SelectFilter } from "../components/ui/FormControls";
import { highlightMatch } from "../components/ui/highlightMatch";
import { ListState } from "../components/ui/ListState";
import { ListToolbar } from "../components/ui/ListToolbar";
import { Modal } from "../components/ui/Modal";
import { Pagination } from "../components/ui/Pagination";
import { useToast } from "../components/ui/toastContext";
import { useUnsavedWorkGuard } from "../components/ui/unsavedWorkContext";
import { PageContent, PageHeader } from "../components/layout/Page";
import { env } from "../config/env";
import { knownBarangays } from "../domain/locationScope";
import { useListParams } from "../hooks/useListParams";
import { formatDateTime } from "../lib/formatters";
import { requestWaiting } from "../lib/farmerRequestWaiting";
import { concernLabels, exportFarmerInquiries, FARMER_REQUESTS_PAUSED, getFarmerInquiry, isFarmerRequestsPaused, hintLabels, inquiryStatuses, listFarmerInquiries, listValidatedAdvisories, replyToInquiry, startInquiryReview } from "../services/farmerInquiries.api";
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
  const list = useListParams(listSchema, { memoryKey: "farmer-requests", keepOnClear: ["sort", "request"] });
  const { params } = list;
  const status: "" | InquiryStatus = params.status ?? "";
  const barangay = params.barangay ?? "";
  const search = params.q;
  useEffect(() => { document.title = "Farmer requests | CaneGuard"; }, []);
  // A link whose id is not even a UUID is as unavailable as one that is missing.
  const requestInvalid = list.invalidKeys.includes("request");
  const { setParams } = list;
  useEffect(() => {
    if (!requestInvalid) return;
    toast.show({ message: UNAVAILABLE });
    setParams({ request: null }, { replace: true });
  }, [requestInvalid, setParams, toast]);

  const filters = { page: params.page, status, barangay, sort: params.sort, search };
  const query = useQuery({
    queryKey: ["farmer-inquiries", user?.uuid, filters],
    queryFn: ({ signal }) => listFarmerInquiries(filters, signal),
    retry: false,
    gcTime: 0,
    placeholderData: keepPreviousData,
  });
  const result = query.data;
  const pageCount = result ? Math.max(1, Math.ceil(result.meta.total / result.meta.per_page)) : 1;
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

  return <PageContent className="farmer-requests-page">
    <PageHeader title="Farmer requests" description={result ? `${result.meta.waiting} waiting for a reply. Not part of cases, maps or reports.` : undefined} />
    <ListToolbar
      label="Farmer requests"
      actions={<ExportMenu actions={[{ key: "csv", label: exporting ? "Preparing CSV" : "Export CSV", disabled: exporting || paused, onSelect: () => void exportCsv() }]} />}
      search={{ value: list.search, onChange: list.setSearch, label: "Search farmer or landmark", placeholder: "Search farmer or landmark" }}
      sort={<SelectFilter label="Sort by" value={params.sort} onChange={event => list.setParams({ sort: event.target.value as "waiting" | "-created_at" })}>
        <option value="waiting">Waiting longest</option>
        <option value="-created_at">Newest first</option>
      </SelectFilter>}
      filters={<>
        <div className="broadcast-filter-pills" role="group" aria-label="Filter requests by status">
          {pillStatuses.map(value => {
            const name = value ? inquiryStatuses[value] : "All";
            const count = counts ? (value ? counts[value] : counts.new + counts.reviewing + counts.replied) : undefined;
            return <button key={value || "all"} type="button" className="broadcast-filter-pill" aria-pressed={status === value} aria-label={count === undefined ? undefined : `${name}, ${count}`} onClick={() => list.setParams({ status: value || null })}>
              <span>{name}</span>{count === undefined ? null : <span className="broadcast-filter-pill__count">{count}</span>}
            </button>;
          })}
        </div>
        <SelectFilter label="Barangay" value={barangay} onChange={event => list.setParams({ barangay: event.target.value || null })}>
          <option value="">All barangays</option>
          {knownBarangays.map(name => <option key={name} value={name}>{name}</option>)}
        </SelectFilter>
      </>}
    />
    {hasFilters ? <AppliedFilterChips label="Farmer request filters" chips={chips} onRemove={key => list.setParams({ [key]: null })} onClear={list.clearFilters} /> : null}
    {updating ? <p className="queue-refresh-status" role="status">Updating…</p> : null}
    {paused ? <p className="queue-refresh-warning" role="alert">{FARMER_REQUESTS_PAUSED}</p> : null}
    {query.isError && result && !paused ? <p className="queue-refresh-warning" role="alert">The latest refresh failed. Showing the most recently loaded requests.</p> : null}
    <div className="farmer-requests-page__panel" aria-busy={updating}>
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
      {result && result.data.length > 0 ? <table className="report-table accounts-table">
        <caption className="sr-only">Farmer requests</caption>
        <thead><tr><th scope="col">Farmer</th><th scope="col">Barangay</th><th scope="col">AI hint (unverified)</th><th scope="col">Received</th><th scope="col">Waiting</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
        <tbody>{result.data.map(item => {
          const waiting = item.status === "replied" ? null : requestWaiting(item.created_at, now);
          return <tr key={item.uuid} className="request-row" onClick={() => openRequest(item.uuid)}>
            <td data-label="Farmer">{highlightMatch(item.farmer.name, search)}</td>
            <td data-label="Barangay">{highlightMatch(item.barangay, search)}{item.landmark ? <small className="request-row__landmark">{highlightMatch(item.landmark, search)}</small> : null}</td>
            <td data-label="AI hint (unverified)">{item.ai_hint ? hintLabels[item.ai_hint.label] ?? item.ai_hint.label : "None"}</td>
            <td data-label="Received">{item.created_at ? formatDateTime(item.created_at) : ""}</td>
            <td data-label="Waiting">{item.status === "replied"
              ? (item.replied_at ? `Replied ${formatDateTime(item.replied_at)}` : "Replied")
              : waiting ? <>{waiting.label}{waiting.overdue ? <> <span className="badge request-overdue-badge">Overdue</span></> : null}</> : ""}</td>
            <td data-label="Status">{inquiryStatuses[item.status]}</td>
            <td data-label="Action"><Button variant="secondary" aria-label={`Open request from ${item.farmer.name}`} onClick={event => { event.stopPropagation(); openRequest(item.uuid); }}>Open</Button></td>
          </tr>;
        })}</tbody>
      </table> : null}
      {result ? <Pagination currentPage={result.meta.page} pageCount={pageCount} itemCount={result.meta.total} itemLabel="farmer requests" onPageChange={list.setPage} /> : null}
    </div>
    {params.request ? <RequestDialogHost key={params.request} uuid={params.request} listed={result?.data.find(item => item.uuid === params.request)} onClose={closeRequest} onChanged={refresh} /> : null}
  </PageContent>;
}

/**
 * Opens the request named in `?request=`. A request already on the page opens
 * at once; any other is loaded by id, so a shared link works from any page of
 * the list. One that cannot be loaded shows a toast and drops the parameter.
 */
function RequestDialogHost({ uuid, listed, onClose, onChanged }: { uuid: string; listed: FarmerInquiry | undefined; onClose: () => void; onChanged: () => Promise<void> }) {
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
  return item ? <RequestDialog initialItem={item} onClose={onClose} onChanged={onChanged} /> : null;
}

const photoUrl = (photo: FarmerInquiry["photos"][number]) => `${env.apiBaseUrl.replace(/\/$/, "")}${photo.url}`;

/** A thumbnail that opens larger; a photo that will not load says so and keeps a link to it. */
function FarmerPhoto({ photo, onOpen }: { photo: FarmerInquiry["photos"][number]; onOpen: () => void }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <a className="table-action" href={photoUrl(photo)} target="_blank" rel="noreferrer">Photo {photo.position} could not be shown. Open it</a>;
  return <button type="button" className="farmer-photo-button" style={{ background: "none", border: 0, padding: 0, cursor: "zoom-in" }} aria-label={`View farmer photo ${photo.position} larger`} onClick={onOpen}>
    <img src={photoUrl(photo)} alt={`Farmer photo ${photo.position}`} loading="lazy" onError={() => setFailed(true)} style={{ maxWidth: "100%", maxHeight: 240 }} />
  </button>;
}
function PhotoLarge({ photo }: { photo: FarmerInquiry["photos"][number] }) {
  const [failed, setFailed] = useState(false);
  return failed
    ? <p role="alert">This photo could not be loaded. <a href={photoUrl(photo)} target="_blank" rel="noreferrer">Open it in a new tab</a></p>
    : <img src={photoUrl(photo)} alt={`Farmer photo ${photo.position}, enlarged`} onError={() => setFailed(true)} style={{ maxWidth: "100%", maxHeight: "70vh", display: "block", margin: "0 auto" }} />;
}

function RequestDialog({ initialItem, onClose, onChanged }: { initialItem: FarmerInquiry; onClose: () => void; onChanged: () => Promise<void> }) {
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
  async function run(action: () => Promise<FarmerInquiry>, done: string) {
    if (pending || needsRefresh) return;
    setPending(true);
    setError("");
    try {
      setItem(await action());
      toast.show({ message: done });
      await onChanged();
      if (done === "Reply sent.") setLeaving(true);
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
  function submit(event: FormEvent) {
    event.preventDefault();
    void run(() => replyToInquiry(item.uuid, { expected_lock_version: item.lock_version, ...(advisoryUuid ? { advisory_uuid: advisoryUuid } : {}), ...(body.trim() ? { body: body.trim() } : {}) }), "Reply sent.");
  }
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
    footer={<Button type="button" onClick={() => setViewing(null)}>Back to request</Button>}
  >
    {item.photos.filter(photo => photo.position === viewing).map(photo => <PhotoLarge key={photo.position} photo={photo} />)}
  </Modal>
  <Modal id="farmer-request" title={`Request from ${item.farmer.name}`} open={!confirming && viewing === null} onClose={requestClose} disabled={pending}>
    <div className="settings-form">
      <dl className="accounts-summary">
        <dt>Barangay</dt><dd>{item.barangay}{item.landmark ? ` · ${item.landmark}` : ""}</dd>
        <dt>Received</dt><dd>{item.created_at ? formatDateTime(item.created_at) : ""}</dd>
        {item.concern ? <><dt>Concern</dt><dd>{concernLabels[item.concern] ?? item.concern}</dd></> : null}
        {item.note ? <><dt>Note</dt><dd>{item.note}</dd></> : null}
        <dt>AI hint (unverified)</dt><dd>{item.ai_hint ? `${hintLabels[item.ai_hint.label] ?? item.ai_hint.label}${item.ai_hint.confidence_percent === null ? "" : ` · ${item.ai_hint.confidence_percent}%`}` : "None"}</dd>
      </dl>
      <div className="accounts-actions">
        {item.photos.map(photo => <FarmerPhoto key={photo.position} photo={photo} onOpen={() => setViewing(photo.position)} />)}
      </div>
      {item.replies.map(reply => <div key={reply.uuid}>
        <p><strong>{reply.advisory_title ?? "Office note"}</strong> · {reply.author_name ?? "Office"}</p>
        {reply.advisory_content_snapshot != null || reply.officer_note != null
          ? <>
            {reply.advisory_content_snapshot ? <p>{reply.advisory_content_snapshot}</p> : null}
            {reply.officer_note ? <p><em>Officer note:</em> {reply.officer_note}</p> : null}
          </>
          : <p>{reply.body}</p>}
      </div>)}
      {error ? <p role="alert">{error}</p> : null}
      {needsRefresh ? <Button type="button" variant="secondary" disabled={pending} onClick={() => void retryReload()}>Reload request</Button> : null}
      {replied ? <div className="accounts-actions"><Button type="button" variant="secondary" onClick={requestClose}>Close</Button></div> : <form className="settings-form" onSubmit={submit}>
        {item.status === "new" ? <Button type="button" variant="secondary" disabled={pending || needsRefresh} onClick={() => void run(() => startInquiryReview(item.uuid, item.lock_version), "Marked as reviewing.")}>Start reviewing</Button> : <p>Reviewing{item.reviewed_by ? `: ${item.reviewed_by}` : ""}</p>}
        <label className="settings-field"><span>Validated advisory</span>
          <select value={advisoryUuid} disabled={pending} onChange={event => setAdvisoryUuid(event.target.value)}>
            <option value="">None</option>
            {(advisories.data ?? []).map(advisory => <option key={advisory.uuid} value={advisory.uuid}>{advisory.code} · {advisory.title}</option>)}
          </select>
        </label>
        {selectedAdvisory ? <div className="settings-field" data-testid="advisory-preview"><span>Advisory text the farmer will receive</span><p>{selectedAdvisory.content}</p></div> : null}
        <label className="settings-field"><span>Note to the farmer</span>
          <textarea value={body} maxLength={1000} rows={4} disabled={pending} onChange={event => setBody(event.target.value)} />
        </label>
        <div className="accounts-actions">
          <Button type="button" variant="secondary" disabled={pending} onClick={requestClose}>Cancel</Button>
          <Button type="submit" disabled={pending || needsRefresh || (!advisoryUuid && !body.trim())}>{pending ? "Sending…" : "Send reply"}</Button>
        </div>
      </form>}
    </div>
  </Modal>
  </>;
}
