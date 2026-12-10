#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Graphify keeps recursive-call self-loops (`a -> a`) on purpose: its extractor
 * preserves recursion in every language, and its clustering step ignores those
 * edges when it groups nodes.
 *
 * This repository's artifact contract is stricter. `graphify-out/graph.json` is
 * a directed=false, multigraph=false simple graph, and
 * `scripts/validate-graphify-artifacts.mjs` treats any `source === target` link
 * as a malformed relationship. Graphify can also keep the previous Git stamp
 * when an update verifies that no graph inputs changed (for example after an
 * unrelated rebase). `cluster-only` preserves that stamp.
 *
 * Run only after a successful `graphify update .` and before reclustering.
 * Drop self-loops and record the checkout whose inputs the update checked.
 */
const graphPath = join(process.cwd(), "graphify-out", "graph.json");
const graph = JSON.parse(readFileSync(graphPath, "utf8"));

if (!graph || !Array.isArray(graph.links)) {
  console.error("graphify-out/graph.json has no links array; nothing to normalize.");
  process.exit(1);
}

const links = graph.links.filter(
  (link) => !link || link.source !== link.target,
);
const removed = graph.links.length - links.length;

const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const needsStamp = graph.built_at_commit !== head;

if (removed > 0 || needsStamp) {
  graph.links = links;
  graph.built_at_commit = head;
  writeFileSync(graphPath, asciiJson(graph), "utf8");
}
console.log(`Removed ${removed} self-loop link(s) from graphify-out/graph.json.`);
if (needsStamp) console.log("Recorded current Git revision in graphify-out/graph.json.");

/** Mirror Python's `json.dump(..., indent=2, ensure_ascii=True)`. */
function asciiJson(value) {
  return JSON.stringify(value, null, 2).replace(
    /[\u007f-\uffff]/g,
    (character) =>
      `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}
