import { useRef, useState } from "react";
import { useFarmerSearch, useFarmerSuggestions, useLinkFarmer } from "../../hooks/useReports";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { knownBarangays } from "../../domain/locationScope";
import type { FarmerCandidate, FarmerLinkResult } from "../../domain/report.types";
import { Button } from "../ui/Button";
import { SelectFilter } from "../ui/FormControls";
import { Modal } from "../ui/Modal";
import {
  FARMER_SEARCH_MIN,
  barangayMismatchMessage,
  farmerAreaLine,
  farmerLinkErrorMessage,
} from "./farmerLink";

interface LinkFarmerDialogProps {
  open: boolean;
  onClose: () => void;
  onLinked: (result: FarmerLinkResult) => void;
  reportId: string;
  referenceCode: string;
  caseBarangay: string;
  typedFarmerName?: string | null;
}

function CandidateList({
  label,
  candidates,
  onPick,
}: {
  label: string;
  candidates: FarmerCandidate[];
  onPick: (candidate: FarmerCandidate) => void;
}) {
  return (
    <ul className="farmer-pick-list" aria-label={label}>
      {candidates.map((candidate) => (
        <li key={candidate.uuid}>
          <button
            type="button"
            className="farmer-pick"
            disabled={candidate.linked}
            onClick={() => onPick(candidate)}
          >
            <span className="farmer-pick__name">{candidate.name}</span>
            <span className="farmer-pick__meta">{farmerAreaLine(candidate)}</span>
            {candidate.linked ? (
              <span className="farmer-pick__tag">Already linked</span>
            ) : candidate.barangayMatch ? (
              <span className="farmer-pick__tag farmer-pick__tag--match">Same barangay</span>
            ) : null}
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Two steps: find a farmer, then confirm. Nothing is linked until the reviewer
 * confirms, and every suggestion is only a hint ranked from the typed name.
 */
export function LinkFarmerDialog({
  open,
  onClose,
  onLinked,
  reportId,
  referenceCode,
  caseBarangay,
  typedFarmerName,
}: LinkFarmerDialogProps) {
  const [query, setQuery] = useState("");
  const [barangay, setBarangay] = useState("");
  const [selected, setSelected] = useState<FarmerCandidate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const link = useLinkFarmer(reportId);

  const trimmed = query.trim();
  const debounced = useDebouncedValue(trimmed, 250);
  const searchable = debounced.length >= FARMER_SEARCH_MIN || (debounced.length === 0 && barangay !== "");
  const suggestions = useFarmerSuggestions(reportId, open && Boolean(typedFarmerName?.trim()));
  const search = useFarmerSearch(reportId, { query: debounced, barangay }, open && searchable);

  const reset = () => {
    setQuery("");
    setBarangay("");
    setSelected(null);
    setError(null);
  };
  const close = () => {
    if (link.isPending) return;
    reset();
    onClose();
  };
  const confirm = async () => {
    if (!selected) return;
    setError(null);
    try {
      const result = await link.mutateAsync(selected.uuid);
      reset();
      onLinked(result);
    } catch (failure) {
      setError(farmerLinkErrorMessage(failure, "The Farmer account could not be linked. Try again."));
    }
  };

  const suggestionList = (suggestions.data ?? []).filter(
    (candidate) => !search.data?.some((found) => found.uuid === candidate.uuid) || trimmed.length < FARMER_SEARCH_MIN,
  );

  if (selected) {
    return (
      <Modal
        id="link-farmer-confirm"
        open={open}
        onClose={close}
        title="Confirm link"
        disabled={link.isPending}
        initialFocusRef={confirmRef}
        footer={(
          <>
            <Button type="button" variant="secondary" disabled={link.isPending} onClick={() => { setSelected(null); setError(null); }}>
              Back
            </Button>
            <Button ref={confirmRef} type="button" disabled={link.isPending} onClick={() => void confirm()}>
              {link.isPending ? "Linking..." : "Link Farmer account"}
            </Button>
          </>
        )}
      >
        <p className="farmer-confirm__question">
          Link <strong>{selected.name}</strong> to <strong>{referenceCode}</strong>? They will receive advisory and review notifications for this case.
        </p>
        <p className="farmer-confirm__area">{farmerAreaLine(selected)}</p>
        {typedFarmerName ? (
          <p className="farmer-confirm__typed">Named in the field report: {typedFarmerName}</p>
        ) : null}
        {!selected.barangayMatch ? (
          <p className="farmer-warning" role="status">{barangayMismatchMessage(selected, caseBarangay)}</p>
        ) : null}
        <p className="farmer-confirm__note">The account holder can ask the office to remove the connection at any time.</p>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
      </Modal>
    );
  }

  return (
    <Modal
      id="link-farmer"
      open={open}
      onClose={close}
      title="Link a Farmer account"
      description={`Find the registered Farmer account for ${referenceCode}. Nothing is linked until you confirm.`}
      initialFocusRef={searchRef}
      footer={<Button type="button" variant="secondary" onClick={close}>Cancel</Button>}
    >
      <div className="farmer-search">
        <label className="farmer-search__field">
          <span>Search by name or exact email</span>
          <input
            ref={searchRef}
            type="search"
            value={query}
            maxLength={80}
            autoComplete="off"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <SelectFilter label="Home barangay" value={barangay} onChange={(event) => setBarangay(event.target.value)}>
          <option value="">Any barangay</option>
          {knownBarangays.map((name) => <option value={name} key={name}>{name}</option>)}
        </SelectFilter>
      </div>

      {suggestionList.length > 0 ? (
        <section aria-labelledby="farmer-suggest-heading" className="farmer-pick-section">
          <h3 id="farmer-suggest-heading">Possible matches for “{typedFarmerName}”</h3>
          <CandidateList label="Possible matches" candidates={suggestionList} onPick={setSelected} />
        </section>
      ) : null}

      <section aria-labelledby="farmer-results-heading" className="farmer-pick-section" aria-live="polite">
        <h3 id="farmer-results-heading">Search results</h3>
        {trimmed.length > 0 && trimmed.length < FARMER_SEARCH_MIN ? (
          <p className="farmer-hint">Type at least {FARMER_SEARCH_MIN} letters to search.</p>
        ) : !searchable ? (
          <p className="farmer-hint">Search by name, or choose a barangay to browse.</p>
        ) : search.isError ? (
          <p className="form-error" role="alert">{farmerLinkErrorMessage(search.error, "The search failed. Try again.")}</p>
        ) : search.isPending ? (
          <p className="farmer-hint">Searching…</p>
        ) : search.data.length === 0 ? (
          <p className="farmer-hint">No registered Farmer account matches. Accounts appear here once their email is verified.</p>
        ) : (
          <CandidateList label="Search results" candidates={search.data} onPick={setSelected} />
        )}
      </section>
    </Modal>
  );
}
