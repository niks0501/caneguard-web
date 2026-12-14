import { Button } from "../../components/ui/Button";
import type { LocalEvidence } from "../../domain/yieldReference";

const plain = (n: number) => n.toLocaleString("en-PH", { maximumFractionDigits: 1 });
const median = (group: { n: number; median_t_per_ha: number | null }) =>
  group.median_t_per_ha === null ? "none yet" : `${plain(group.median_t_per_ha)} t/ha`;
const harvests = (n: number) => `${n} harvest${n === 1 ? "" : "s"}`;

/**
 * Yield seen in this district's own recorded harvests. Only weighed harvests (weight tickets and
 * mill records) can suggest a reference yield; a planter's figure is listed apart and never counts.
 * Nothing changes until an admin applies the suggestion with their password.
 */
export function LocalEvidencePanel({
  evidence,
  canManage,
  onUseSuggestion,
}: {
  evidence: LocalEvidence;
  canManage: boolean;
  onUseSuggestion: () => void;
}) {
  const { weighed, farmer_stated: farmer, suggestion } = evidence;
  const none = weighed.unaffected.n + weighed.affected.n + weighed.unclassified + farmer.harvests.n + farmer.survey_truckloads.n === 0;

  return (
    <section className="yield-ref__evidence" aria-labelledby="yield-ref-evidence-heading">
      <h3 id="yield-ref-evidence-heading" className="yield-ref__history-title">Local evidence</h3>
      {none ? (
        <p className="yield-ref__sub">No harvests recorded yet. Record a harvest on a case&rsquo;s Field measurement card to build this up.</p>
      ) : (
        <>
          <p className="yield-ref__sub">Median yield per hectare from weighed harvests only (weight tickets and mill records).</p>
          <ul className="yield-ref__list" aria-label="Weighed harvests">
            <li className="yield-ref__row">
              <div className="yield-ref__main">
                <div className="yield-ref__label"><span>No affected area found</span></div>
                <div className="yield-ref__value">{median(weighed.unaffected)}</div>
                <div className="yield-ref__sub">{harvests(weighed.unaffected.n)}</div>
              </div>
            </li>
            <li className="yield-ref__row">
              <div className="yield-ref__main">
                <div className="yield-ref__label"><span>Affected area</span></div>
                <div className="yield-ref__value">{median(weighed.affected)}</div>
                <div className="yield-ref__sub">
                  {harvests(weighed.affected.n)}
                  {weighed.unclassified > 0 ? ` · ${harvests(weighed.unclassified)} left out: affected area not measured` : ""}
                </div>
              </div>
            </li>
          </ul>
          <p className="yield-ref__sub">
            Planter-stated harvests, not weighed: {median(farmer.harvests)} from {harvests(farmer.harvests.n)}.
            {" "}Told to inspectors in the field, not weighed: {median(farmer.survey_truckloads)} from {farmer.survey_truckloads.n} plot{farmer.survey_truckloads.n === 1 ? "" : "s"}.
            {" "}These never count toward a suggested reference yield.
          </p>
        </>
      )}
      {suggestion.available && suggestion.yield_t_per_ha !== undefined ? (
        <div className="yield-ref__suggestion" role="status">
          <p>
            {suggestion.n} weighed harvests from fields with no affected area found give a median of{" "}
            <strong>{plain(suggestion.yield_t_per_ha)} t/ha</strong>.
          </p>
          {canManage ? (
            <Button type="button" variant="secondary" onClick={onUseSuggestion}>Use as reference yield</Button>
          ) : null}
        </div>
      ) : (
        <p className="yield-ref__sub">
          {suggestion.n} of {suggestion.minimum} weighed harvests from fields with no affected area found. A reference yield is suggested at {suggestion.minimum}.
        </p>
      )}
    </section>
  );
}
