// Run with CHROMIUM_PATH pointing to a Chromium browser executable.
// node --test scripts/queue-responsive.browser-test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

test("report queues fit the stacked viewport up to 899px and use desktop tables from 900px", () => {
  assert.ok(process.env.CHROMIUM_PATH, "Set CHROMIUM_PATH to the Chrome or Chromium executable");

  const styles = [
    "../src/index.css",
    "../src/pages/MonitoringWorkspacePage.css",
    "../src/pages/SubmittedReportsPage.css",
    "../src/components/layout/ServerStatus.css",
  ].map((path) => `<link rel="stylesheet" href="${new URL(path, import.meta.url).href}">`).join("");
  const table = `<div class="table-scroll"><table class="report-table report-table--queue">
    <thead><tr><th>Report</th><th>Location</th><th>Condition</th><th>Area</th><th>Status</th><th>Review</th></tr></thead>
    <tbody><tr><td data-label="Report">CG-2026-0718</td><td>Sample farm</td><td>Healthy</td><td>1 ha</td><td>Pending</td><td>Open</td></tr></tbody>
  </table></div>`;
  const content = `${styles}<body style="margin:0">
    <span class="server-status server-status--degraded" role="status" aria-label="Connectivity: Network Available; CaneGuard server Some updates may be late">
      <svg aria-hidden="true"></svg><span class="server-status__summary">Some updates may be late</span>
      <span class="server-status__details" aria-hidden="true"><span><small>Network</small><strong>Available</strong></span>
      <span><small>CaneGuard server</small><strong>Some updates may be late</strong></span></span>
    </span>
    <section class="recent-cases-workspace">${table}</section>
    <section class="field-visits-page">${table}</section>`;
  const frames = [680, 681, 899, 900].map((width) => (
    `<iframe width="${width}" height="700" srcdoc="${content.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"></iframe>`
  )).join("");

  const directory = mkdtempSync(join(tmpdir(), "caneguard-queue-test-"));
  try {
    const fixture = join(directory, "queue.html");
    writeFileSync(fixture, `<!doctype html><body>${frames}<pre id="result"></pre><script>
      window.addEventListener("load", () => {
        const results = Array.from(document.querySelectorAll("iframe"), (frame) => {
          const win = frame.contentWindow;
          const doc = frame.contentDocument;
          const status = doc.querySelector(".server-status");
          return {
            viewport: win.innerWidth,
            status: {
              height: status.getBoundingClientRect().height,
              icon: status.querySelector("svg").getBoundingClientRect().width,
              details: win.getComputedStyle(status.querySelector(".server-status__details")).display,
            },
            queues: Array.from(doc.querySelectorAll(".report-table"), (queue) => ({
              display: win.getComputedStyle(queue).display,
              minWidth: win.getComputedStyle(queue).minWidth,
              overflow: queue.parentElement.scrollWidth > queue.parentElement.clientWidth,
            })),
          };
        });
        document.querySelector("#result").textContent = JSON.stringify(results);
      });
    </script></body>`);
    const html = execFileSync(process.env.CHROMIUM_PATH, [
      "--headless", "--disable-gpu", "--disable-background-networking", "--no-first-run",
      `--user-data-dir=${join(directory, "profile")}`, "--dump-dom", pathToFileURL(fixture).href,
    ], { encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    const result = html.match(/<pre id="result">(.+?)<\/pre>/)?.[1];
    assert.ok(result, "Chromium did not report the computed styles");
    const actual = JSON.parse(result);
    assert.deepEqual(actual.map(({ viewport }) => viewport), [680, 681, 899, 900]);
    for (const { viewport, queues } of actual) {
      for (const queue of queues) {
        if (viewport < 900) {
          assert.deepEqual(queue, { display: "block", minWidth: "0px", overflow: false }, `Stacked queue at ${viewport}px`);
        } else {
          assert.equal(queue.display, "table", "Queue returns to table layout at 900px");
        }
      }
    }
    for (const { viewport, status } of actual) {
      assert.deepEqual(status, viewport <= 680
        ? { height: 34, icon: 15, details: "none" }
        : { height: 32, icon: 15, details: "grid" });
    }
  } finally {
    rmSync(directory, { recursive: true, force: true, maxRetries: 3 });
  }
});
