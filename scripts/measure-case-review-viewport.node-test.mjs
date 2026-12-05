import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_MATRIX,
  DEFAULT_MOCK_REPORT_ID,
  THEME_STORAGE_KEY,
  THEME_STORAGE_VERSION,
  assertCapturePreconditions,
  buildThemeBootstrapScript,
  evaluateMeasurement,
  formatSummaryTable,
  parseCliArgs,
  parseViewportSpec,
  resolveBrowserExecutable,
  resolveEffectiveViewport,
} from "./measure-case-review-viewport.mjs";

// Intent: reproducible viewport, zoom, overflow, and clipping checks for the case-review acceptance matrix.

test("resolveEffectiveViewport models browser zoom by dividing CSS viewport and scaling DPR", () => {
  const desktop = resolveEffectiveViewport({ width: 1366, height: 768, zoom: 1 });
  assert.deepEqual(desktop, {
    requestedWidth: 1366,
    requestedHeight: 768,
    zoom: 1,
    zoomPercent: 100,
    cssWidth: 1366,
    cssHeight: 768,
    deviceScaleFactor: 1,
    expectZeroScroll: true,
  });

  const zoomed = resolveEffectiveViewport({ width: 1440, height: 900, zoom: 2 });
  assert.deepEqual(zoomed, {
    requestedWidth: 1440,
    requestedHeight: 900,
    zoom: 2,
    zoomPercent: 200,
    cssWidth: 720,
    cssHeight: 450,
    deviceScaleFactor: 2,
    expectZeroScroll: false,
  });

  // Boundary values for the @media (min-width: 1180px) and (min-height: 700px) lock rule.
  assert.equal(resolveEffectiveViewport({ width: 1180, height: 700, zoom: 1 }).expectZeroScroll, true);
  assert.equal(resolveEffectiveViewport({ width: 1179, height: 700, zoom: 1 }).expectZeroScroll, false);
  assert.equal(resolveEffectiveViewport({ width: 1180, height: 699, zoom: 1 }).expectZeroScroll, false);
});

test("parseViewportSpec parses pixel dimensions with optional percentage or factor zoom and rejects invalid inputs", () => {
  assert.deepEqual(parseViewportSpec("1440x900"), {
    width: 1440,
    height: 900,
    zoom: 1,
    cssWidth: 1440,
    cssHeight: 900,
    expectZeroScroll: true,
  });
  assert.deepEqual(parseViewportSpec("1440x900@200%"), {
    width: 1440,
    height: 900,
    zoom: 2,
    cssWidth: 720,
    cssHeight: 450,
    expectZeroScroll: false,
  });
  assert.deepEqual(parseViewportSpec("1920x1080@1.25"), {
    width: 1920,
    height: 1080,
    zoom: 1.25,
    cssWidth: 1536,
    cssHeight: 864,
    expectZeroScroll: true,
  });

  assert.throws(() => parseViewportSpec("1440"), /Invalid viewport spec/);
  assert.throws(() => parseViewportSpec("0x900"), /Invalid viewport width/);
  assert.throws(() => parseViewportSpec("1440x900@900%"), /Invalid zoom factor/);
});

test("DEFAULT_MATRIX covers the full approved desktop and responsive case-review acceptance matrix", () => {
  const summary = DEFAULT_MATRIX.map((item) => `${item.width}x${item.height}@${item.zoom * 100}%:${item.theme}:${item.expectZeroScroll ? "lock" : "unlock"}`);
  assert.deepEqual(summary, [
    "1366x768@100%:paper:lock",
    "1366x768@100%:dark:lock",
    "1440x900@100%:paper:lock",
    "1440x900@100%:dark:lock",
    "1024x768@100%:paper:unlock",
    "1280x640@100%:paper:unlock",
    "1440x900@200%:paper:unlock",
  ]);
});

test("parseCliArgs constructs custom viewport/theme matrices, applies filters, and rejects invalid arguments", () => {
  const defaults = parseCliArgs([]);
  assert.equal(defaults.reportId, DEFAULT_MOCK_REPORT_ID);
  assert.equal(defaults.matrix.length, DEFAULT_MATRIX.length);
  assert.equal(defaults.assertMatrix, false);

  const custom = parseCliArgs([
    "--viewport", "1366x768,1440x900@200%",
    "--themes", "paper,dark",
    "--skip-steps",
    "--assert-matrix",
    "--forbid-nested-scroll",
    "--screenshot-dir", "/tmp/shots",
    "--timeout-ms", "15000",
  ]);
  assert.equal(custom.matrix.length, 4);
  assert.equal(custom.matrix[0].expectZeroScroll, true);
  assert.equal(custom.matrix[0].checkTabs, true);
  assert.equal(custom.matrix[0].checkSteps, false);
  assert.equal(custom.matrix[2].expectZeroScroll, false);
  assert.equal(custom.matrix[2].zoom, 2);
  assert.equal(custom.assertMatrix, true);
  assert.equal(custom.forbidNestedScroll, true);
  assert.equal(custom.screenshotDir, "/tmp/shots");
  assert.equal(custom.timeoutMs, 15_000);

  const filtered = parseCliArgs(["--only", "zoom-200"]);
  assert.deepEqual(filtered.matrix.map((item) => item.id), ["zoom-200-1440x900-paper"]);

  assert.throws(() => parseCliArgs(["--unknown-flag"]), /Unknown option/);
  assert.throws(() => parseCliArgs(["--viewport"]), /requires a value/);
  assert.throws(() => parseCliArgs(["--themes", "sepia"]), /Unsupported theme/);
  assert.throws(() => parseCliArgs(["--timeout-ms", "500"]), /Invalid --timeout-ms/);
  assert.throws(() => parseCliArgs(["--only", "nonexistent"]), /No matrix presets matched/);
});

test("resolveBrowserExecutable respects explicit flag, env variables, and platform fallbacks", () => {
  const existing = new Set([
    "/custom/chrome",
    "/env/chromium",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
  ]);
  const pathExists = (candidate) => existing.has(candidate);
  const noCommand = () => null;

  assert.equal(
    resolveBrowserExecutable({
      explicitPath: "/custom/chrome",
      env: { CHROMIUM_PATH: "/env/chromium" },
      platform: "linux",
      pathExists,
      commandLookup: noCommand,
    }),
    "/custom/chrome",
  );

  assert.equal(
    resolveBrowserExecutable({
      env: { CHROMIUM_PATH: "/env/chromium" },
      platform: "linux",
      pathExists,
      commandLookup: noCommand,
    }),
    "/env/chromium",
  );

  assert.equal(
    resolveBrowserExecutable({
      env: { "ProgramFiles(x86)": "C:\\Program Files (x86)" },
      platform: "win32",
      pathExists,
      commandLookup: noCommand,
    }),
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  );

  assert.equal(
    resolveBrowserExecutable({
      env: {},
      platform: "linux",
      pathExists,
      commandLookup: noCommand,
    }),
    "/usr/bin/google-chrome",
  );

  assert.throws(
    () => resolveBrowserExecutable({
      explicitPath: "/missing/browser",
      env: {},
      platform: "linux",
      pathExists: () => false,
      commandLookup: noCommand,
    }),
    /does not exist/,
  );

  assert.throws(
    () => resolveBrowserExecutable({
      env: {},
      platform: "linux",
      pathExists: () => false,
      commandLookup: noCommand,
    }),
    /No Chromium-based browser executable was found/,
  );
});

test("evaluateMeasurement enforces zero-scroll on locked desktop and zero-clipping on all viewports", () => {
  const baseEntry = {
    presetId: "desktop-1366x768-paper",
    theme: "paper",
    appliedTheme: "paper",
    state: "initial",
    expectZeroScroll: true,
    viewport: { cssWidth: 1366, cssHeight: 768, zoomPercent: 100 },
    page: {
      scrollWidth: 1366,
      innerWidth: 1366,
      horizontalOverflowPx: 0,
      scrollHeight: 768,
      innerHeight: 768,
      verticalOverflowPx: 0,
    },
    clippedControls: [],
    clippedContainers: [],
    nestedScrollContainers: [],
  };

  assert.deepEqual(evaluateMeasurement(baseEntry), { passed: true, violations: [] });

  // Vertical overflow fails locked desktop but is allowed on unlocked responsive viewports.
  const scrollingEntry = {
    ...baseEntry,
    page: { ...baseEntry.page, scrollHeight: 1120, verticalOverflowPx: 352 },
  };
  const lockedResult = evaluateMeasurement(scrollingEntry);
  assert.equal(lockedResult.passed, false);
  assert.match(lockedResult.violations[0], /Vertical page scroll of 352px/);

  const unlockedResult = evaluateMeasurement({ ...scrollingEntry, expectZeroScroll: false });
  assert.deepEqual(unlockedResult, { passed: true, violations: [] });

  // Horizontal overflow, clipped controls, clipped containers, and theme mismatches fail everywhere.
  const brokenResponsive = {
    ...baseEntry,
    expectZeroScroll: false,
    theme: "dark",
    appliedTheme: "paper",
    page: { ...baseEntry.page, scrollWidth: 1410, horizontalOverflowPx: 44 },
    clippedControls: [{ selector: "button.save", label: "Save", reason: "clipped by .pane" }],
    clippedContainers: [{ selector: "div.card", overflowX: 0, overflowY: 28 }],
  };
  const brokenResult = evaluateMeasurement(brokenResponsive);
  assert.equal(brokenResult.passed, false);
  assert.equal(brokenResult.violations.length, 4);
  assert.match(brokenResult.violations.join("\n"), /Expected theme "dark"/);
  assert.match(brokenResult.violations.join("\n"), /Horizontal overflow of 44px/);
  assert.match(brokenResult.violations.join("\n"), /clipped interactive control/);
  assert.match(brokenResult.violations.join("\n"), /clipped content container/);

  // Nested scroll containers fail only when explicitly forbidden on locked desktop viewports.
  const nestedEntry = {
    ...baseEntry,
    nestedScrollContainers: [{ selector: "div.history-list", overflowX: 0, overflowY: 140 }],
  };
  assert.equal(evaluateMeasurement(nestedEntry, { forbidNestedScroll: false }).passed, true);
  const strictNested = evaluateMeasurement(nestedEntry, { forbidNestedScroll: true });
  assert.equal(strictNested.passed, false);
  assert.match(strictNested.violations[0], /nested scroll container/);

  // Obscuring dialogs and wrong active steps fail evaluation even when page dimensions fit.
  const obscuredStep = evaluateMeasurement({
    ...baseEntry,
    state: "step-2-details",
    expectedStep: "details",
    activeDecisionStep: "choose",
    openDialogs: [{ selector: "div.modal-panel", title: "Advisory library", ariaLabel: "", isModal: true }],
  });
  assert.equal(obscuredStep.passed, false);
  assert.equal(obscuredStep.violations.length, 2);
  assert.match(obscuredStep.violations[0], /Unexpected open dialog\(s\) obscuring "step-2-details": Advisory library/);
  assert.match(obscuredStep.violations[1], /Expected decision step "details" for "step-2-details" but active step was "choose"/);
});

test("assertCapturePreconditions blocks mislabeled steps and open advisory dialogs before capture", () => {
  assert.doesNotThrow(() => assertCapturePreconditions({
    state: "step-2-details",
    expectedStep: "details",
    allowDialog: false,
    activeDecisionStep: "details",
    openDialogs: [],
  }));

  assert.doesNotThrow(() => assertCapturePreconditions({
    state: "guide-open",
    expectedStep: null,
    allowDialog: true,
    activeDecisionStep: "choose",
    openDialogs: [{ selector: "div.case-tour__card", title: "Start with the photo and symptoms", ariaLabel: "", isModal: true }],
  }));

  assert.throws(
    () => assertCapturePreconditions({
      state: "step-2-details",
      expectedStep: "details",
      allowDialog: false,
      activeDecisionStep: "details",
      openDialogs: [{ selector: "div.modal-panel", title: "Advisory library", ariaLabel: "", isModal: true }],
    }),
    /Unexpected open dialog\(s\) obscuring "step-2-details": Advisory library/,
  );

  assert.throws(
    () => assertCapturePreconditions({
      state: "step-3-confirm",
      expectedStep: "confirm",
      allowDialog: false,
      activeDecisionStep: "details",
      openDialogs: [],
    }),
    /Expected decision step "confirm" for "step-3-confirm" but active step was "details"/,
  );
});

test("buildThemeBootstrapScript persists the versioned CaneGuard appearance preference", () => {
  const script = buildThemeBootstrapScript("dark");
  const stored = new Map();
  const fakeWindow = {
    localStorage: {
      setItem: (key, value) => stored.set(key, value),
    },
  };
  const fakeDocument = { documentElement: { dataset: {} } };
  new Function("window", "document", script)(fakeWindow, fakeDocument);

  assert.deepEqual(
    JSON.parse(stored.get(THEME_STORAGE_KEY)),
    { version: THEME_STORAGE_VERSION, theme: "dark" },
  );
  assert.equal(fakeDocument.documentElement.dataset.theme, "dark");
  assert.throws(() => buildThemeBootstrapScript("high-contrast"), /Unsupported theme/);
});

test("formatSummaryTable prints viewport dimensions, overflow counts, and failing violations", () => {
  const measurement = {
    presetId: "desktop-1366x768-dark",
    theme: "dark",
    appliedTheme: "dark",
    state: "step-2-details",
    expectZeroScroll: true,
    viewport: { cssWidth: 1366, cssHeight: 768, zoomPercent: 100 },
    page: { scrollHeight: 920, innerHeight: 768, verticalOverflowPx: 152, scrollWidth: 1366, innerWidth: 1366, horizontalOverflowPx: 0 },
    clippedControls: [],
    clippedContainers: [],
    nestedScrollContainers: [],
  };
  measurement.evaluation = evaluateMeasurement(measurement);

  const output = formatSummaryTable({
    targetUrl: "http://127.0.0.1:5173/reports/00000000-0000-4000-8000-000000000001",
    browser: { product: "Edg/158.0" },
    measurements: [measurement],
  });

  assert.match(output, /desktop-1366x768-dark/);
  assert.match(output, /1366x768/);
  assert.match(output, /920\/768/);
  assert.match(output, /152px/);
  assert.match(output, /FAIL/);
  assert.match(output, /Violations:/);
});
