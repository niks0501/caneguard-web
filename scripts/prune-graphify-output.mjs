#!/usr/bin/env node
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

/**
 * `graphify cluster-only` copies the curated graph into a dated directory
 * (`graphify-out/YYYY-MM-DD/`) before every overwrite, and renders a
 * `graph.html` viewer. Neither is read by `graphify query|path|explain` or by
 * `scripts/validate-graphify-artifacts.mjs`, and each dated copy is the size of
 * the whole graph, so they accumulate per worktree. The build-state fast-path
 * cache also records an absolute scan root. Drop it after reclustering to keep
 * the graph artifacts portable; the per-file extraction cache is unaffected.
 *
 * Run by `npm run graphify:refresh` after clustering; safe to run any time.
 */
const outputRoot = join(process.cwd(), "graphify-out");
if (!existsSync(outputRoot)) process.exit(0);

let removed = 0;
for (const entry of readdirSync(outputRoot, { withFileTypes: true })) {
  const dated = entry.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(entry.name);
  const transient = entry.isFile() && ["graph.html", ".graphify_build_state.json"].includes(entry.name);
  if (dated || transient) {
    rmSync(join(outputRoot, entry.name), { recursive: true, force: true });
    removed += 1;
  }
}
console.log(`Pruned ${removed} transient graph entr${removed === 1 ? "y" : "ies"} from graphify-out/.`);
