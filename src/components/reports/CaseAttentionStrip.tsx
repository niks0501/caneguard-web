import { useState, type ReactNode } from "react";

export interface CaseAttentionItem {
  id: string;
  /** Short label for the counted chip shown when this item is not the lead. */
  chip: string;
  content: ReactNode;
}

/**
 * The one place a case shows things that need a look before the evidence. The
 * first item (callers pass them most urgent first) is shown in full; the rest
 * are counted chips that expand in place. Renders nothing when empty.
 */
export function CaseAttentionStrip({ items }: { items: CaseAttentionItem[] }) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [lead, ...rest] = items;
  if (!lead) return null;

  const toggle = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <section className="case-attention" aria-label="Case cautions">
      <div className="case-attention__item">{lead.content}</div>
      {rest.length > 0 ? (
        <>
          <ul className="case-attention__chips" aria-label={`${rest.length} more to check`}>
            {rest.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="case-attention__chip"
                  aria-expanded={expanded.has(item.id)}
                  aria-controls={expanded.has(item.id) ? `case-attention-${item.id}` : undefined}
                  onClick={() => toggle(item.id)}
                >
                  {item.chip}
                </button>
              </li>
            ))}
          </ul>
          {rest.filter((item) => expanded.has(item.id)).map((item) => (
            <div key={item.id} id={`case-attention-${item.id}`} className="case-attention__item">
              {item.content}
            </div>
          ))}
        </>
      ) : null}
    </section>
  );
}
