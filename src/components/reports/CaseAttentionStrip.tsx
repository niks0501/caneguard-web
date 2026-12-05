import { useState, type ReactNode } from "react";
import { Modal } from "../ui/Modal";

export interface CaseAttentionItem {
  id: string;
  chip: string;
  summary?: string;
  content: ReactNode;
}

export function CaseAttentionStrip({ items }: { items: CaseAttentionItem[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lead, ...rest] = items;
  if (!lead) return null;
  const selected = items.find((item) => item.id === selectedId);
  const inlineLead = lead.id === "lock" || lead.id === "refresh-error" || lead.id === "open-error";

  return (
    <section className="case-attention" aria-label="Case cautions">
      {inlineLead ? <div className="case-attention__item">{lead.content}</div> : lead.summary ? <p className="review-caution-line" role="status" title={lead.summary}>{lead.summary}</p> : null}
      <ul className="case-attention__chips" aria-label="Case alerts">
        {(inlineLead ? rest : items).map((item) => <li key={item.id}>
          <button type="button" className="case-attention__chip" aria-haspopup="dialog" onClick={() => setSelectedId(item.id)}>{item.chip}</button>
        </li>)}
      </ul>
      <Modal title={selected?.chip ?? "Case alert"} open={Boolean(selected)} onClose={() => setSelectedId(null)}>
        {selected?.content}
      </Modal>
    </section>
  );
}
