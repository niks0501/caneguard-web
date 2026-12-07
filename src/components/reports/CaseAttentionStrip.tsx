import { useState, type ReactNode } from "react";
import { Modal } from "../ui/Modal";

export interface CaseAttentionItem {
  id: string;
  chip: string;
  summary?: string;
  content: ReactNode;
  onClick?: () => void;
  inline?: boolean;
}

export function CaseAttentionStrip({ items }: { items: CaseAttentionItem[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lead] = items;
  if (!lead) return null;
  const selected = items.find((item) => item.id === selectedId);
  const inlineItems = items.filter((item) => item.inline || ["lock", "refresh-error", "open-error"].includes(item.id));
  const chips = items.filter((item) => !inlineItems.includes(item));

  return (
    <section className="case-attention" aria-label="Case cautions">
      {inlineItems.map((item) => <div key={item.id} className="case-attention__item">{item.content}</div>)}
      {!inlineItems.includes(lead) && lead.summary ? <p className="review-caution-line" role="status" title={lead.summary}>{lead.summary}</p> : null}
      <ul className="case-attention__chips" aria-label="Case alerts">
        {chips.map((item) => <li key={item.id}>
          <button type="button" className="case-attention__chip" aria-haspopup="dialog" onClick={() => item.onClick ? item.onClick() : setSelectedId(item.id)}>{item.chip}</button>
        </li>)}
      </ul>
      <Modal title={selected?.chip ?? "Case alert"} open={Boolean(selected)} onClose={() => setSelectedId(null)}>
        {selected?.content}
      </Modal>
    </section>
  );
}
