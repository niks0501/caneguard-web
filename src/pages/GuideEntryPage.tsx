import { useEffect } from "react";
import { Link, useParams } from "react-router";
import { routes } from "../app/routes";
import { GuideEntryView } from "../components/public/GuideEntryView";
import { findFieldGuideEntry } from "../features/field-guide/entries";

export function GuideEntryPage() {
  const { entryId } = useParams();
  const entry = findFieldGuideEntry(entryId);

  useEffect(() => {
    document.title = entry
      ? `${entry.shortName} | Field Guide | CaneGuard`
      : "Entry not found | Field Guide | CaneGuard";
  }, [entry]);

  // Public visitors have no workspace to return to: send them back to the guide, not to a sign-in wall.
  if (!entry) {
    return (
      <div className="pub-ambient">
        <div className="pub-section">
          <main className="not-found">
            <span>404</span>
            <h1>Guide entry not found</h1>
            <p>That page is not in the Field Guide.</p>
            <Link className="button button--primary" to={routes.guide}>Back to the Field Guide</Link>
          </main>
        </div>
      </div>
    );
  }
  return (
    <div className="pub-ambient">
      <div className="pub-section">
        <GuideEntryView key={entry.id} entry={entry} />
      </div>
    </div>
  );
}
