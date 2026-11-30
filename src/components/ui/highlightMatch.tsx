import { Fragment, type ReactNode } from "react";

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Wrap each occurrence of `query` in `<mark>`. Returns React nodes, never an
 * HTML string, so a name or email can never inject markup. Matching ignores
 * case only; it does not fold accents ("jose" does not match "José").
 */
export function highlightMatch(text: string, query: string): ReactNode {
  const needle = query.trim();
  if (!needle || !text) return text;
  const pattern = new RegExp(escapeRegExp(needle), "gi");
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index;
    if (start > last) nodes.push(text.slice(last, start));
    nodes.push(<mark key={start}>{match[0]}</mark>);
    last = start + match[0].length;
  }
  if (nodes.length === 0) return text;
  if (last < text.length) nodes.push(text.slice(last));
  return nodes.map((node, index) =>
    typeof node === "string" ? <Fragment key={`t${index}`}>{node}</Fragment> : node,
  );
}
