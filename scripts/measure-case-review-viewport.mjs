import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve, win32 } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DEFAULT_MOCK_REPORT_ID = "00000000-0000-4000-8000-000000000001";
export const DESKTOP_LOCK_MIN_WIDTH = 1180;
export const DESKTOP_LOCK_MIN_HEIGHT = 700;
export const THEME_STORAGE_KEY = "caneguard.appearance.preferences";
export const THEME_STORAGE_VERSION = 1;
export const SUPPORTED_THEMES = ["paper", "dark"];

/**
 * Approved case-review acceptance matrix:
 * - Desktop locked targets (>= 1180x700 CSS px): zero page scroll across tabs and Steps 1-3 in Paper and Dark.
 * - Responsive unlocked targets (< 1180w, < 700h, or 200% zoom): automatic unlock with zero horizontal overflow or clipping.
 */
export const DEFAULT_MATRIX = [
  { id: "desktop-1366x768-paper", width: 1366, height: 768, zoom: 1, theme: "paper", expectZeroScroll: true, checkTabs: true, checkSteps: true },
  { id: "desktop-1366x768-dark", width: 1366, height: 768, zoom: 1, theme: "dark", expectZeroScroll: true, checkTabs: true, checkSteps: true },
  { id: "desktop-1440x900-paper", width: 1440, height: 900, zoom: 1, theme: "paper", expectZeroScroll: true, checkTabs: true, checkSteps: true },
  { id: "desktop-1440x900-dark", width: 1440, height: 900, zoom: 1, theme: "dark", expectZeroScroll: true, checkTabs: true, checkSteps: true },
  { id: "narrow-1024x768-paper", width: 1024, height: 768, zoom: 1, theme: "paper", expectZeroScroll: false, checkTabs: false, checkSteps: false },
  { id: "short-1280x640-paper", width: 1280, height: 640, zoom: 1, theme: "paper", expectZeroScroll: false, checkTabs: false, checkSteps: false },
  { id: "zoom-200-1440x900-paper", width: 1440, height: 900, zoom: 2, theme: "paper", expectZeroScroll: false, checkTabs: false, checkSteps: false },
];

export function isDesktopZeroScrollViewport(cssWidth, cssHeight) {
  return cssWidth >= DESKTOP_LOCK_MIN_WIDTH && cssHeight >= DESKTOP_LOCK_MIN_HEIGHT;
}

/**
 * Chromium desktop browser zoom divides the CSS layout viewport by the zoom factor
 * while multiplying devicePixelRatio, which triggers CSS media queries and 100dvh
 * identically to Ctrl++ zoom rather than CSS transform scaling.
 */
export function resolveEffectiveViewport({ width, height, zoom = 1 }) {
  if (!Number.isFinite(width) || width <= 0 || !Number.isInteger(width)) {
    throw new Error(`Invalid viewport width: ${width}. Expected a positive integer.`);
  }
  if (!Number.isFinite(height) || height <= 0 || !Number.isInteger(height)) {
    throw new Error(`Invalid viewport height: ${height}. Expected a positive integer.`);
  }
  if (!Number.isFinite(zoom) || zoom < 0.25 || zoom > 5) {
    throw new Error(`Invalid zoom factor: ${zoom}. Expected a number between 0.25 and 5 (or 25% to 500%).`);
  }

  const cssWidth = Math.max(1, Math.round(width / zoom));
  const cssHeight = Math.max(1, Math.round(height / zoom));
  return {
    requestedWidth: width,
    requestedHeight: height,
    zoom,
    zoomPercent: Math.round(zoom * 100),
    cssWidth,
    cssHeight,
    deviceScaleFactor: zoom,
    expectZeroScroll: isDesktopZeroScrollViewport(cssWidth, cssHeight),
  };
}

export function parseViewportSpec(rawSpec) {
  const spec = String(rawSpec ?? "").trim();
  const match = /^(\d+)x(\d+)(?:@(\d+(?:\.\d+)?)(%?))?$/i.exec(spec);
  if (!match) {
    throw new Error(
      `Invalid viewport spec "${spec}". Expected WIDTHxHEIGHT or WIDTHxHEIGHT@ZOOM% (for example 1366x768 or 1440x900@200%).`,
    );
  }

  const width = Number.parseInt(match[1], 10);
  const height = Number.parseInt(match[2], 10);
  let zoom = 1;
  if (match[3] !== undefined) {
    const rawZoom = Number.parseFloat(match[3]);
    const isPercent = match[4] === "%" || rawZoom >= 25;
    zoom = isPercent ? rawZoom / 100 : rawZoom;
  }

  const resolved = resolveEffectiveViewport({ width, height, zoom });
  return {
    width: resolved.requestedWidth,
    height: resolved.requestedHeight,
    zoom: resolved.zoom,
    cssWidth: resolved.cssWidth,
    cssHeight: resolved.cssHeight,
    expectZeroScroll: resolved.expectZeroScroll,
  };
}

export function slugifyLabel(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "state";
}

export function buildThemeBootstrapScript(theme) {
  if (!SUPPORTED_THEMES.includes(theme)) {
    throw new Error(`Unsupported theme "${theme}". Expected one of: ${SUPPORTED_THEMES.join(", ")}.`);
  }
  const payload = JSON.stringify({ version: THEME_STORAGE_VERSION, theme });
  return `(() => {
    try {
      window.localStorage.setItem(${JSON.stringify(THEME_STORAGE_KEY)}, ${JSON.stringify(payload)});
    } catch {}
    if (document.documentElement) {
      document.documentElement.dataset.theme = ${JSON.stringify(theme)};
    }
  })();`;
}

function defaultCommandLookup(command, platform) {
  try {
    const locator = platform === "win32" ? "where" : "which";
    const output = execFileSync(locator, [command], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    });
    const first = output.split(/\r?\n/).map((line) => line.trim()).find(Boolean);
    return first ?? null;
  } catch {
    return null;
  }
}

export function resolveBrowserExecutable({
  explicitPath,
  env = process.env,
  platform = process.platform,
  pathExists = existsSync,
  commandLookup = defaultCommandLookup,
} = {}) {
  const directCandidates = [
    { label: "--browser", value: explicitPath },
    { label: "CHROMIUM_PATH", value: env?.CHROMIUM_PATH },
    { label: "CHROME_BIN", value: env?.CHROME_BIN },
  ];

  for (const candidate of directCandidates) {
    if (!candidate.value) continue;
    if (pathExists(candidate.value)) return candidate.value;
    const resolvedCommand = commandLookup(candidate.value, platform);
    if (resolvedCommand && pathExists(resolvedCommand)) return resolvedCommand;
    throw new Error(`Configured browser path from ${candidate.label} does not exist: ${candidate.value}`);
  }

  const fileCandidates = platform === "win32"
    ? [
        win32.join(env?.["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Microsoft", "Edge", "Application", "msedge.exe"),
        win32.join(env?.ProgramFiles || "C:\\Program Files", "Microsoft", "Edge", "Application", "msedge.exe"),
        win32.join(env?.ProgramFiles || "C:\\Program Files", "Google", "Chrome", "Application", "chrome.exe"),
        win32.join(env?.["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Google", "Chrome", "Application", "chrome.exe"),
        env?.LocalAppData ? win32.join(env.LocalAppData, "Google", "Chrome", "Application", "chrome.exe") : "",
      ]
    : platform === "darwin"
      ? [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
          "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ]
      : [
          "/usr/bin/chromium",
          "/usr/bin/chromium-browser",
          "/usr/bin/google-chrome",
          "/usr/bin/google-chrome-stable",
          "/usr/bin/microsoft-edge",
        ];

  for (const candidate of fileCandidates) {
    if (candidate && pathExists(candidate)) return candidate;
  }

  const commandCandidates = platform === "win32"
    ? ["msedge.exe", "chrome.exe"]
    : ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "microsoft-edge"];

  for (const command of commandCandidates) {
    const found = commandLookup(command, platform);
    if (found && pathExists(found)) return found;
  }

  throw new Error(
    "No Chromium-based browser executable was found. Install Chrome, Chromium, or Microsoft Edge, or pass --browser / CHROMIUM_PATH.",
  );
}

export function assertCapturePreconditions({
  state,
  expectedStep = null,
  allowDialog = false,
  activeDecisionStep = null,
  openDialogs = [],
}) {
  const issues = [];
  if (!allowDialog && openDialogs.length > 0) {
    const names = openDialogs
      .map((dialog) => dialog.title || dialog.ariaLabel || dialog.selector)
      .join(", ");
    issues.push(`Unexpected open dialog(s) obscuring "${state}": ${names}.`);
  }
  if (expectedStep && activeDecisionStep !== expectedStep) {
    issues.push(
      `Expected decision step "${expectedStep}" for "${state}" but active step was "${activeDecisionStep ?? "none"}".`,
    );
  }
  if (issues.length > 0) {
    throw new Error(issues.join(" "));
  }
}

export function evaluateMeasurement(entry, options = {}) {
  const violations = [];
  const expectZeroScroll = Boolean(entry.expectZeroScroll);
  const forbidNestedScroll = Boolean(options.forbidNestedScroll);
  const allowDialog = Boolean(entry.allowDialog);
  const openDialogs = Array.isArray(entry.openDialogs) ? entry.openDialogs : [];

  if (!allowDialog && openDialogs.length > 0) {
    const names = openDialogs
      .map((dialog) => dialog.title || dialog.ariaLabel || dialog.selector)
      .join(", ");
    violations.push(`Unexpected open dialog(s) obscuring "${entry.state}": ${names}.`);
  }

  if (entry.expectedStep && entry.activeDecisionStep !== entry.expectedStep) {
    violations.push(
      `Expected decision step "${entry.expectedStep}" for "${entry.state}" but active step was "${entry.activeDecisionStep ?? "none"}".`,
    );
  }

  if (entry.theme && entry.appliedTheme && entry.appliedTheme !== entry.theme) {
    violations.push(`Expected theme "${entry.theme}" but document applied "${entry.appliedTheme}".`);
  }

  if (entry.page.horizontalOverflowPx > 0) {
    violations.push(
      `Horizontal overflow of ${entry.page.horizontalOverflowPx}px (scrollWidth ${entry.page.scrollWidth} > innerWidth ${entry.page.innerWidth}).`,
    );
  }

  if (expectZeroScroll && entry.page.verticalOverflowPx > 0) {
    violations.push(
      `Vertical page scroll of ${entry.page.verticalOverflowPx}px (scrollHeight ${entry.page.scrollHeight} > innerHeight ${entry.page.innerHeight}).`,
    );
  }

  if (entry.clippedControls.length > 0) {
    const sample = entry.clippedControls
      .slice(0, 3)
      .map((item) => `${item.label || item.selector} (${item.reason})`)
      .join(", ");
    violations.push(`${entry.clippedControls.length} clipped interactive control(s): ${sample}.`);
  }

  if (entry.clippedContainers.length > 0) {
    const sample = entry.clippedContainers
      .slice(0, 3)
      .map((item) => `${item.selector} (+${item.overflowY}y/+${item.overflowX}x)`)
      .join(", ");
    violations.push(`${entry.clippedContainers.length} clipped content container(s): ${sample}.`);
  }

  if (expectZeroScroll && forbidNestedScroll && entry.nestedScrollContainers.length > 0) {
    const sample = entry.nestedScrollContainers
      .slice(0, 3)
      .map((item) => `${item.selector} (+${item.overflowY}y/+${item.overflowX}x)`)
      .join(", ");
    violations.push(`${entry.nestedScrollContainers.length} nested scroll container(s): ${sample}.`);
  }

  return {
    passed: violations.length === 0,
    violations,
  };
}

export function parseCliArgs(argv) {
  const options = {
    help: false,
    url: null,
    reportId: DEFAULT_MOCK_REPORT_ID,
    viewports: [],
    themes: null,
    only: [],
    skipTabs: false,
    skipSteps: false,
    includeGuide: false,
    assertMatrix: false,
    forbidNestedScroll: false,
    screenshotDir: null,
    fullPageScreenshots: false,
    json: false,
    jsonOut: null,
    browser: null,
    timeoutMs: 25_000,
  };

  function requireValue(flag, index) {
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`Option ${flag} requires a value.`);
    }
    return value;
  }

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case "--help":
      case "-h":
        options.help = true;
        break;
      case "--url":
        options.url = requireValue(arg, index);
        index += 1;
        break;
      case "--report-id":
        options.reportId = requireValue(arg, index);
        index += 1;
        break;
      case "--viewport": {
        const value = requireValue(arg, index);
        index += 1;
        for (const piece of value.split(",").map((part) => part.trim()).filter(Boolean)) {
          options.viewports.push(parseViewportSpec(piece));
        }
        break;
      }
      case "--themes": {
        const value = requireValue(arg, index);
        index += 1;
        const parsedThemes = value.split(",").map((part) => part.trim().toLowerCase()).filter(Boolean);
        if (parsedThemes.length === 0) {
          throw new Error("--themes requires at least one theme (paper, dark).");
        }
        for (const theme of parsedThemes) {
          if (!SUPPORTED_THEMES.includes(theme)) {
            throw new Error(`Unsupported theme "${theme}". Expected one of: ${SUPPORTED_THEMES.join(", ")}.`);
          }
        }
        options.themes = [...new Set(parsedThemes)];
        break;
      }
      case "--only": {
        const value = requireValue(arg, index);
        index += 1;
        options.only.push(...value.split(",").map((part) => part.trim().toLowerCase()).filter(Boolean));
        break;
      }
      case "--skip-tabs":
        options.skipTabs = true;
        break;
      case "--skip-steps":
        options.skipSteps = true;
        break;
      case "--include-guide":
        options.includeGuide = true;
        break;
      case "--assert-matrix":
        options.assertMatrix = true;
        break;
      case "--forbid-nested-scroll":
        options.forbidNestedScroll = true;
        break;
      case "--screenshot-dir":
        options.screenshotDir = requireValue(arg, index);
        index += 1;
        break;
      case "--full-page-screenshots":
        options.fullPageScreenshots = true;
        break;
      case "--json":
        options.json = true;
        break;
      case "--json-out":
        options.jsonOut = requireValue(arg, index);
        index += 1;
        break;
      case "--browser":
        options.browser = requireValue(arg, index);
        index += 1;
        break;
      case "--timeout-ms": {
        const raw = requireValue(arg, index);
        index += 1;
        const parsed = Number.parseInt(raw, 10);
        if (!Number.isInteger(parsed) || parsed < 1000) {
          throw new Error(`Invalid --timeout-ms value "${raw}". Expected an integer >= 1000.`);
        }
        options.timeoutMs = parsed;
        break;
      }
      default:
        throw new Error(`Unknown option: ${arg}. Run with --help to see supported options.`);
    }
  }

  let matrix;
  if (options.viewports.length > 0) {
    const themes = options.themes ?? ["paper"];
    matrix = [];
    for (const vp of options.viewports) {
      for (const theme of themes) {
        const zoomTag = vp.zoom === 1 ? "" : `-z${Math.round(vp.zoom * 100)}`;
        matrix.push({
          id: `${vp.expectZeroScroll ? "desktop" : "responsive"}-${vp.width}x${vp.height}${zoomTag}-${theme}`,
          width: vp.width,
          height: vp.height,
          zoom: vp.zoom,
          theme,
          expectZeroScroll: vp.expectZeroScroll,
          checkTabs: vp.expectZeroScroll,
          checkSteps: vp.expectZeroScroll,
        });
      }
    }
  } else {
    matrix = DEFAULT_MATRIX.map((item) => ({ ...item }));
    if (options.themes) {
      matrix = matrix.filter((item) => options.themes.includes(item.theme));
    }
  }

  if (options.only.length > 0) {
    matrix = matrix.filter((item) => options.only.some((token) => item.id.toLowerCase().includes(token)));
  }

  if (options.skipTabs) {
    matrix = matrix.map((item) => ({ ...item, checkTabs: false }));
  }
  if (options.skipSteps) {
    matrix = matrix.map((item) => ({ ...item, checkSteps: false }));
  }

  if (!options.help && matrix.length === 0) {
    throw new Error("No matrix presets matched the selected filters.");
  }

  return { ...options, matrix };
}

export function formatUsage() {
  return [
    "Measure CaneGuard Web case-review viewport, zoom, overflow, and clipping via Chromium/Edge CDP.",
    "",
    "Usage:",
    "  node scripts/measure-case-review-viewport.mjs [options]",
    "  npm run measure:case-review-viewport -- [options]",
    "",
    "Options:",
    `  --url <url>                Target an already-running page URL (default: auto-starts Vite mock server on /reports/${DEFAULT_MOCK_REPORT_ID})`,
    `  --report-id <uuid>         Mock report UUID when auto-starting Vite (default: ${DEFAULT_MOCK_REPORT_ID})`,
    "  --viewport <WxH[@zoom%]>   Custom viewport(s), repeatable or comma-separated (e.g. 1366x768,1440x900@200%)",
    "  --themes <paper,dark>      Filter or select themes (default matrix tests Paper + Dark on desktop, Paper on responsive)",
    "  --only <substr,...>        Filter default matrix presets by id substring",
    "  --skip-tabs                Skip clicking through left evidence tabs",
    "  --skip-steps               Skip stepping through Decision Steps 1-3",
    "  --include-guide            Also open and measure the ? Guide walkthrough dialog when present",
    "  --assert-matrix            Exit with code 1 if any measured state violates zero-scroll or no-clipping rules",
    "  --forbid-nested-scroll     Fail --assert-matrix when locked desktop states contain nested scrollable containers",
    "  --screenshot-dir <dir>     Save PNG screenshots for every measured state into <dir> (keep outside the repo)",
    "  --full-page-screenshots    Capture full scrollable height instead of viewport-clipped PNGs",
    "  --json                     Print full JSON report to stdout",
    "  --json-out <file>          Write full JSON report to <file>",
    "  --browser <path>           Chromium, Chrome, or Microsoft Edge executable path (also reads CHROMIUM_PATH / CHROME_BIN)",
    "  --timeout-ms <ms>          Per-step timeout in milliseconds (default: 25000)",
    "  -h, --help                 Show this help message",
  ].join("\n");
}

export function formatSummaryTable(report) {
  const rows = [
    ["Preset", "CSS Viewport", "Zoom", "Theme", "State", "scrollH/innerH", "vOver", "hOver", "ClipCtrl", "ClipBox", "Nested", "Check"],
  ];

  for (const item of report.measurements) {
    const vp = item.viewport;
    rows.push([
      item.presetId,
      `${vp.cssWidth}x${vp.cssHeight}`,
      `${vp.zoomPercent}%`,
      item.appliedTheme || item.theme,
      item.state,
      `${item.page.scrollHeight}/${item.page.innerHeight}`,
      `${item.page.verticalOverflowPx}px`,
      `${item.page.horizontalOverflowPx}px`,
      String(item.clippedControls.length),
      String(item.clippedContainers.length),
      String(item.nestedScrollContainers.length),
      item.evaluation.passed ? "PASS" : "FAIL",
    ]);
  }

  const widths = rows[0].map((_, col) => Math.max(...rows.map((row) => row[col].length)));
  const formatRow = (row) => row.map((cell, col) => cell.padEnd(widths[col])).join("  ");
  const lines = [
    `Case-review viewport measurement (${report.browser.product})`,
    `Target: ${report.targetUrl}`,
    "",
    formatRow(rows[0]),
    widths.map((w) => "-".repeat(w)).join("  "),
    ...rows.slice(1).map(formatRow),
  ];

  const failures = report.measurements.filter((item) => !item.evaluation.passed);
  if (failures.length > 0) {
    lines.push("", "Violations:");
    for (const item of failures) {
      for (const violation of item.evaluation.violations) {
        lines.push(`- [${item.presetId} / ${item.state}] ${violation}`);
      }
    }
  }
  return lines.join("\n");
}

/**
 * In-page layout, overflow, and clipping probe evaluated via CDP Runtime.evaluate.
 * Intentionally excludes visually-hidden SR-only nodes, single-line ellipsis cells,
 * line-clamped excerpts, and inactive/hidden panels so reported clips reflect real UI defects.
 */
export const DOM_MEASURE_EXPRESSION = `(() => {
  const docEl = document.documentElement;
  const body = document.body;
  const innerWidth = window.innerWidth;
  const innerHeight = window.innerHeight;
  const scrollWidth = Math.max(docEl.scrollWidth, body ? body.scrollWidth : 0);
  const scrollHeight = Math.max(docEl.scrollHeight, body ? body.scrollHeight : 0);
  const clientWidth = docEl.clientWidth;
  const clientHeight = docEl.clientHeight;
  const verticalOverflowPx = Math.max(0, Math.round(scrollHeight - innerHeight));
  const horizontalOverflowPx = Math.max(0, Math.round(scrollWidth - innerWidth));

  const selectorFor = (el) => {
    const tag = el.tagName.toLowerCase();
    if (el.id) return tag + "#" + el.id;
    const cls = typeof el.className === "string"
      ? el.className.trim().split(/\\s+/).filter(Boolean).slice(0, 2).join(".")
      : "";
    return cls ? tag + "." + cls : tag;
  };

  const labelFor = (el) => {
    const aria = el.getAttribute("aria-label");
    if (aria && aria.trim()) return aria.trim().slice(0, 60);
    const text = (el.innerText || el.textContent || "").replace(/\\s+/g, " ").trim();
    return text.slice(0, 60);
  };

  const isVisuallyHidden = (el, style) => {
    if (style.display === "none" || style.visibility === "hidden" || Number.parseFloat(style.opacity) === 0) {
      return true;
    }
    if (el.closest("[hidden], [inert], [aria-hidden='true'], .tsqd-parent-container")) return true;
    if (el.classList.contains("sr-only") || el.classList.contains("visually-hidden") || el.classList.contains("kpi-card__support-tip")) {
      return true;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width <= 1.5 && rect.height <= 1.5) return true;
    if (style.clip === "rect(0px, 0px, 0px, 0px)" || style.clipPath === "inset(50%)") return true;
    return false;
  };

  const clippedControls = [];
  const controlSelector = [
    "button",
    "a[href]",
    "input:not([type='hidden'])",
    "select",
    "textarea",
    "summary",
    "[role='tab']",
    "[role='button']",
    "[role='radio']",
    "[role='checkbox']",
  ].join(",");

  for (const el of document.querySelectorAll(controlSelector)) {
    const style = window.getComputedStyle(el);
    if (isVisuallyHidden(el, style)) continue;
    if (el.classList.contains("skip-link") && document.activeElement !== el) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;

    if (rect.right > innerWidth + 2 || rect.left < -2) {
      clippedControls.push({
        selector: selectorFor(el),
        label: labelFor(el),
        reason: "horizontal viewport overflow (" + Math.round(rect.left) + ".." + Math.round(rect.right) + " vs 0.." + innerWidth + ")",
      });
      continue;
    }

    let parent = el.parentElement;
    while (parent && parent !== docEl && parent !== body) {
      const pStyle = window.getComputedStyle(parent);
      const clipsX = pStyle.overflowX === "hidden" || pStyle.overflowX === "clip";
      const clipsY = pStyle.overflowY === "hidden" || pStyle.overflowY === "clip";
      if (clipsX || clipsY) {
        const pRect = parent.getBoundingClientRect();
        const overRight = clipsX ? Math.round(rect.right - pRect.right) : 0;
        const overLeft = clipsX ? Math.round(pRect.left - rect.left) : 0;
        const overBottom = clipsY ? Math.round(rect.bottom - pRect.bottom) : 0;
        const overTop = clipsY ? Math.round(pRect.top - rect.top) : 0;
        if (overRight > 2 || overLeft > 2 || overBottom > 2 || overTop > 2) {
          clippedControls.push({
            selector: selectorFor(el),
            label: labelFor(el),
            ancestor: selectorFor(parent),
            reason: "clipped by " + selectorFor(parent) + " (t:" + overTop + " r:" + overRight + " b:" + overBottom + " l:" + overLeft + ")",
          });
          break;
        }
      }
      parent = parent.parentElement;
    }
  }

  const clippedContainers = [];
  const nestedScrollContainers = [];
  const ignoredContainerTags = new Set(["HTML", "BODY", "SVG", "IMG", "VIDEO", "CANVAS", "IFRAME", "INPUT", "TEXTAREA", "SELECT", "BUTTON", "OPTION"]);

  for (const el of document.querySelectorAll("*")) {
    if (ignoredContainerTags.has(el.tagName)) continue;
    const style = window.getComputedStyle(el);
    if (isVisuallyHidden(el, style)) continue;
    if (el.clientWidth <= 2 || el.clientHeight <= 2) continue;

    const overflowX = Math.max(0, Math.round(el.scrollWidth - el.clientWidth));
    const overflowY = Math.max(0, Math.round(el.scrollHeight - el.clientHeight));
    if (overflowX <= 2 && overflowY <= 2) continue;

    const isEllipsis = style.textOverflow === "ellipsis" && style.whiteSpace === "nowrap";
    const isLineClamped = style.webkitLineClamp && style.webkitLineClamp !== "none";

    const clipsX = (style.overflowX === "hidden" || style.overflowX === "clip") && overflowX > 2 && !isEllipsis;
    const clipsY = (style.overflowY === "hidden" || style.overflowY === "clip") && overflowY > 2 && !isLineClamped;
    if (clipsX || clipsY) {
      clippedContainers.push({
        selector: selectorFor(el),
        overflowX: clipsX ? overflowX : 0,
        overflowY: clipsY ? overflowY : 0,
        clientWidth: Math.round(el.clientWidth),
        clientHeight: Math.round(el.clientHeight),
      });
    }

    const scrollsX = (style.overflowX === "auto" || style.overflowX === "scroll") && overflowX > 2;
    const scrollsY = (style.overflowY === "auto" || style.overflowY === "scroll") && overflowY > 2;
    if ((scrollsX || scrollsY) && !el.closest("[role='dialog']")) {
      nestedScrollContainers.push({
        selector: selectorFor(el),
        overflowX: scrollsX ? overflowX : 0,
        overflowY: scrollsY ? overflowY : 0,
        clientWidth: Math.round(el.clientWidth),
        clientHeight: Math.round(el.clientHeight),
      });
    }
  }

  const detectActiveDecisionStep = () => {
    const form = document.querySelector("#review-decision");
    if (!form || form.hasAttribute("inert") || form.dataset.locked === "true") {
      return null;
    }
    const currentStepEl = form.querySelector("[aria-current='step']");
    const stepText = currentStepEl ? (currentStepEl.textContent || "").toLowerCase() : "";
    if (form.querySelector("#review-summary-heading, .decision-summary")
      || Array.from(form.querySelectorAll("button")).some((btn) => /confirm decision/i.test(btn.textContent || ""))
      || /\\bconfirm\\b/.test(stepText)) {
      return "confirm";
    }
    if (form.querySelector("#action-details-heading, .review-finding, input[name='support-type']")
      || /\\bdetails\\b/.test(stepText)) {
      return "details";
    }
    if (form.querySelector("#choose-action-heading, input[name='next-action']")
      || /\\bchoose\\b/.test(stepText)) {
      return "choose";
    }
    return null;
  };

  const detectOpenDialogs = () => {
    const dialogs = [];
    for (const dialog of document.querySelectorAll("[role='dialog']")) {
      const style = window.getComputedStyle(dialog);
      if (style.display === "none" || style.visibility === "hidden" || Number.parseFloat(style.opacity) === 0) {
        continue;
      }
      if (dialog.closest("[hidden], [inert], [aria-hidden='true'], .tsqd-parent-container")) continue;
      const rect = dialog.getBoundingClientRect();
      if (rect.width <= 1.5 || rect.height <= 1.5) continue;
      const labelledBy = dialog.getAttribute("aria-labelledby");
      const labelEl = labelledBy ? document.getElementById(labelledBy) : null;
      const headingEl = dialog.querySelector("h1, h2, h3, .modal-title");
      const title = ((labelEl?.textContent || headingEl?.textContent || "").replace(/\\s+/g, " ").trim()).slice(0, 80);
      const ariaLabel = (dialog.getAttribute("aria-label") || "").trim().slice(0, 80);
      dialogs.push({
        selector: selectorFor(dialog),
        title,
        ariaLabel,
        isModal: dialog.getAttribute("aria-modal") === "true",
      });
    }
    return dialogs;
  };

  return {
    url: window.location.href,
    title: document.title,
    appliedTheme: docEl.dataset.theme || "paper",
    activeDecisionStep: detectActiveDecisionStep(),
    openDialogs: detectOpenDialogs(),
    viewport: {
      innerWidth,
      innerHeight,
      visualViewportWidth: window.visualViewport ? Math.round(window.visualViewport.width) : innerWidth,
      visualViewportHeight: window.visualViewport ? Math.round(window.visualViewport.height) : innerHeight,
      visualViewportScale: window.visualViewport ? window.visualViewport.scale : 1,
      devicePixelRatio: window.devicePixelRatio,
    },
    page: {
      scrollWidth: Math.round(scrollWidth),
      clientWidth: Math.round(clientWidth),
      innerWidth,
      horizontalOverflowPx,
      scrollHeight: Math.round(scrollHeight),
      clientHeight: Math.round(clientHeight),
      innerHeight,
      verticalOverflowPx,
      scrollX: Math.round(window.scrollX),
      scrollY: Math.round(window.scrollY),
      fitsViewportVertically: verticalOverflowPx === 0,
      fitsViewportHorizontally: horizontalOverflowPx === 0,
    },
    clippedControls,
    clippedContainers,
    nestedScrollContainers,
  };
})()`;

function sleep(ms) {
  return new Promise((resolvePromise) => {
    const timer = setTimeout(resolvePromise, ms);
    timer.unref?.();
  });
}

async function getFreePort() {
  return new Promise((resolvePromise, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((closeError) => {
        if (closeError) reject(closeError);
        else resolvePromise(port);
      });
    });
  });
}

async function startLocalMockServer(repoRoot, timeoutMs) {
  const viteBin = join(repoRoot, "node_modules", "vite", "bin", "vite.js");
  if (!existsSync(viteBin)) {
    throw new Error("Local Vite binary not found under node_modules. Run `npm ci` first or pass --url.");
  }

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const outputLines = [];
  const child = spawn(process.execPath, [viteBin, "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
    cwd: repoRoot,
    env: {
      ...process.env,
      VITE_DATA_SOURCE: "mock",
      VITE_REALTIME_ENABLED: "false",
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  const capture = (chunk) => {
    outputLines.push(chunk.toString("utf8"));
    if (outputLines.length > 30) outputLines.shift();
  };
  child.stdout.on("data", capture);
  child.stderr.on("data", capture);

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Vite mock server exited early (${child.exitCode}):\n${outputLines.join("")}`);
    }
    try {
      const response = await fetch(baseUrl, { signal: AbortSignal.timeout(1000) });
      if (response.ok) {
        return {
          baseUrl,
          stop: async () => {
            if (child.exitCode === null) {
              child.kill();
              await Promise.race([
                new Promise((done) => child.once("exit", done)),
                sleep(3000),
              ]);
            }
          },
        };
      }
    } catch {
      // Server still booting.
    }
    await sleep(150);
  }

  child.kill();
  throw new Error(`Timed out waiting for Vite mock server at ${baseUrl}:\n${outputLines.join("")}`);
}

class CdpClient {
  constructor(wsUrl, timeoutMs) {
    this.wsUrl = wsUrl;
    this.timeoutMs = timeoutMs;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ws = null;
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out connecting to CDP WebSocket ${this.wsUrl}`)), this.timeoutMs);
      timer.unref?.();
      this.ws.addEventListener("open", () => {
        clearTimeout(timer);
        resolvePromise();
      }, { once: true });
      this.ws.addEventListener("error", (event) => {
        clearTimeout(timer);
        reject(new Error(`CDP WebSocket error: ${event.message || "connection failed"}`));
      }, { once: true });
    });

    this.ws.addEventListener("message", (event) => {
      const payload = JSON.parse(String(event.data));
      if (payload.id !== undefined) {
        const entry = this.pending.get(payload.id);
        if (!entry) return;
        this.pending.delete(payload.id);
        clearTimeout(entry.timer);
        if (payload.error) {
          entry.reject(new Error(`CDP ${entry.method} failed: ${payload.error.message}`));
        } else {
          entry.resolve(payload.result ?? {});
        }
        return;
      }
      if (payload.method) {
        const handlers = this.listeners.get(payload.method);
        if (handlers) {
          for (const handler of [...handlers]) handler(payload.params ?? {});
        }
      }
    });

    this.ws.addEventListener("close", () => {
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(`CDP socket closed while waiting for ${entry.method}`));
      }
      this.pending.clear();
    });
  }

  send(method, params = {}) {
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP ${method} timed out after ${this.timeoutMs}ms`));
      }, this.timeoutMs);
      timer.unref?.();
      this.pending.set(id, { resolve: resolvePromise, reject, timer, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  waitForEvent(method, timeoutMs = this.timeoutMs) {
    return new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => {
        this.off(method, onEvent);
        reject(new Error(`Timed out waiting for CDP event ${method}`));
      }, timeoutMs);
      timer.unref?.();
      const onEvent = (params) => {
        clearTimeout(timer);
        this.off(method, onEvent);
        resolvePromise(params);
      };
      this.on(method, onEvent);
    });
  }

  on(method, handler) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(handler);
  }

  off(method, handler) {
    this.listeners.get(method)?.delete(handler);
  }

  async evaluate(expression) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      const description = result.exceptionDetails.exception?.description || result.exceptionDetails.text || "Evaluation failed";
      throw new Error(`Page evaluation error: ${description}`);
    }
    return result.result?.value;
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // Socket already closing.
    }
  }
}

async function launchChromiumCdp(browserPath, timeoutMs) {
  const profileDir = mkdtempSync(join(tmpdir(), "caneguard-viewport-"));
  const args = [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-extensions",
    "--disable-sync",
    "--metrics-recording-only",
    "--remote-debugging-port=0",
    `--user-data-dir=${profileDir}`,
  ];
  // Running headless Chromium as root inside Linux containers requires --no-sandbox.
  if (typeof process.getuid === "function" && process.getuid() === 0) {
    args.push("--no-sandbox");
  }
  args.push("about:blank");

  const proc = spawn(browserPath, args, {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  let stderr = "";
  const browserWsUrl = await new Promise((resolvePromise, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for Chromium DevTools endpoint.\n${stderr}`));
    }, timeoutMs);
    timer.unref?.();

    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolvePromise(match[1]);
      }
    });
    proc.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    proc.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Browser exited before DevTools started (code ${code}):\n${stderr}`));
    });
  });

  const debugOrigin = browserWsUrl.replace(/^ws:/, "http:").replace(/\/devtools\/browser\/.*$/, "");
  const versionResponse = await fetch(`${debugOrigin}/json/version`, { signal: AbortSignal.timeout(5000) });
  const versionInfo = await versionResponse.json();

  const browserClient = new CdpClient(browserWsUrl, timeoutMs);
  await browserClient.connect();

  async function openPage() {
    const { targetId } = await browserClient.send("Target.createTarget", { url: "about:blank" });
    const listResponse = await fetch(`${debugOrigin}/json/list`, { signal: AbortSignal.timeout(5000) });
    const targets = await listResponse.json();
    const target = targets.find((item) => item.id === targetId && item.webSocketDebuggerUrl);
    if (!target) {
      throw new Error(`Could not locate CDP WebSocket URL for target ${targetId}`);
    }
    const page = new CdpClient(target.webSocketDebuggerUrl, timeoutMs);
    await page.connect();
    await page.send("Page.enable");
    await page.send("Runtime.enable");
    return {
      page,
      close: async () => {
        page.close();
        try {
          await browserClient.send("Target.closeTarget", { targetId });
        } catch {
          // Target already closed.
        }
      },
    };
  }

  async function closeAll() {
    try {
      await browserClient.send("Browser.close");
    } catch {
      // Browser may already be shutting down.
    }
    browserClient.close();
    if (proc.exitCode === null) {
      await Promise.race([
        new Promise((done) => proc.once("exit", done)),
        sleep(2000),
      ]);
    }
    if (proc.exitCode === null) {
      proc.kill();
      await Promise.race([
        new Promise((done) => proc.once("exit", done)),
        sleep(2000),
      ]);
    }
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 5 });
  }

  return {
    browser: {
      executable: browserPath,
      product: versionInfo.Browser || "Chromium",
      protocolVersion: versionInfo["Protocol-Version"] || "",
    },
    openPage,
    closeAll,
  };
}

async function waitForLayoutSettle(page) {
  await page.evaluate(`(async () => {
    if (document.fonts && document.fonts.ready) {
      try { await document.fonts.ready; } catch {}
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  })()`);
}

async function waitForCaseReviewReady(page, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = await page.evaluate(`(() => {
      const hasBusy = Boolean(document.querySelector("[aria-busy='true'], .loading-state"));
      const hasCaseSurface = Boolean(
        document.querySelector("#review-decision, .case-bar, [role='tablist'], .review-evidence, .case-review-workspace")
      );
      const hasError = Boolean(document.querySelector(".error-state"));
      return { ready: !hasBusy && (hasCaseSurface || hasError), hasCaseSurface, hasError };
    })()`);
    if (state?.ready) {
      await waitForLayoutSettle(page);
      return state;
    }
    await sleep(120);
  }
  throw new Error("Timed out waiting for the Case Review page to finish rendering.");
}

const CAPTURE_STATE_EXPRESSION = `(() => {
  const selectorFor = (el) => {
    const tag = el.tagName.toLowerCase();
    if (el.id) return tag + "#" + el.id;
    const cls = typeof el.className === "string"
      ? el.className.trim().split(/\\s+/).filter(Boolean).slice(0, 2).join(".")
      : "";
    return cls ? tag + "." + cls : tag;
  };
  const form = document.querySelector("#review-decision");
  let activeDecisionStep = null;
  if (form && !form.hasAttribute("inert") && form.dataset.locked !== "true") {
    const currentStepEl = form.querySelector("[aria-current='step']");
    const stepText = currentStepEl ? (currentStepEl.textContent || "").toLowerCase() : "";
    if (form.querySelector("#review-summary-heading, .decision-summary")
      || Array.from(form.querySelectorAll("button")).some((btn) => /confirm decision/i.test(btn.textContent || ""))
      || /\\bconfirm\\b/.test(stepText)) {
      activeDecisionStep = "confirm";
    } else if (form.querySelector("#action-details-heading, .review-finding, input[name='support-type']")
      || /\\bdetails\\b/.test(stepText)) {
      activeDecisionStep = "details";
    } else if (form.querySelector("#choose-action-heading, input[name='next-action']")
      || /\\bchoose\\b/.test(stepText)) {
      activeDecisionStep = "choose";
    }
  }
  const openDialogs = [];
  for (const dialog of document.querySelectorAll("[role='dialog']")) {
    const style = window.getComputedStyle(dialog);
    if (style.display === "none" || style.visibility === "hidden" || Number.parseFloat(style.opacity) === 0) {
      continue;
    }
    if (dialog.closest("[hidden], [inert], [aria-hidden='true'], .tsqd-parent-container")) continue;
    const rect = dialog.getBoundingClientRect();
    if (rect.width <= 1.5 || rect.height <= 1.5) continue;
    const labelledBy = dialog.getAttribute("aria-labelledby");
    const labelEl = labelledBy ? document.getElementById(labelledBy) : null;
    const headingEl = dialog.querySelector("h1, h2, h3, .modal-title");
    const title = ((labelEl?.textContent || headingEl?.textContent || "").replace(/\\s+/g, " ").trim()).slice(0, 80);
    const ariaLabel = (dialog.getAttribute("aria-label") || "").trim().slice(0, 80);
    openDialogs.push({
      selector: selectorFor(dialog),
      title,
      ariaLabel,
      isModal: dialog.getAttribute("aria-modal") === "true",
    });
  }
  return { activeDecisionStep, openDialogs };
})()`;

async function readCaptureState(page) {
  return await page.evaluate(CAPTURE_STATE_EXPRESSION);
}

async function waitUntilCondition(checkFn, timeoutMs, errorMessage) {
  const deadline = Date.now() + timeoutMs;
  let lastValue = null;
  while (Date.now() < deadline) {
    lastValue = await checkFn();
    if (lastValue?.done) return lastValue.value;
    await sleep(80);
  }
  const detail = lastValue?.detail ? ` (${lastValue.detail})` : "";
  throw new Error(`${errorMessage}${detail}`);
}

async function closeTopDialogAndWait(page, timeoutMs) {
  const initialState = await readCaptureState(page);
  if (initialState.openDialogs.length === 0) return false;

  // Prefer accessible close controls (checking both aria-label and visible text),
  // because Modal.tsx renders an icon-only close button with aria-label="Close".
  await page.evaluate(`(() => {
    const dialogs = Array.from(document.querySelectorAll("[role='dialog']")).filter((el) => {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && rect.width > 1.5 && rect.height > 1.5;
    });
    const dialog = dialogs[dialogs.length - 1];
    if (!dialog) return;
    const closeMatcher = /^(close|close dialog|done|use advisory|select|skip|dismiss)$/i;
    const buttons = Array.from(dialog.querySelectorAll("button:not(:disabled)"));
    const closeBtn = buttons.find((btn) => {
      const aria = (btn.getAttribute("aria-label") || "").trim();
      const text = (btn.textContent || "").replace(/\\s+/g, " ").trim();
      return closeMatcher.test(aria) || closeMatcher.test(text);
    }) || dialog.querySelector(".modal-close-btn:not(:disabled)");
    if (closeBtn) {
      closeBtn.click();
      return;
    }
    const overlay = dialog.closest(".modal-overlay");
    const backdrop = overlay?.querySelector(".modal-backdrop:not(:disabled)");
    if (backdrop) {
      backdrop.click();
      return;
    }
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  })()`);

  const closedByClick = await waitUntilCondition(
    async () => {
      const current = await readCaptureState(page);
      return {
        done: current.openDialogs.length === 0,
        value: true,
        detail: current.openDialogs.map((d) => d.title || d.ariaLabel || d.selector).join(", "),
      };
    },
    Math.min(timeoutMs, 2500),
    "Dialog did not close after clicking its close control",
  ).catch(() => false);

  if (!closedByClick) {
    await page.evaluate(`(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    })()`);
    await waitUntilCondition(
      async () => {
        const current = await readCaptureState(page);
        return {
          done: current.openDialogs.length === 0,
          value: true,
          detail: current.openDialogs.map((d) => d.title || d.ariaLabel || d.selector).join(", "),
        };
      },
      Math.min(timeoutMs, 3000),
      "Open dialog did not close after close control and Escape",
    );
  }

  await waitForLayoutSettle(page);
  return true;
}

async function dismissAutoTourIfPresent(page, timeoutMs = 5000) {
  const isTourOpen = await page.evaluate(`(() => {
    const dialogs = Array.from(document.querySelectorAll("[role='dialog']"));
    return dialogs.some((dialog) => {
      const labelledBy = dialog.getAttribute("aria-labelledby");
      const titleText = labelledBy ? (document.getElementById(labelledBy)?.textContent || "") : "";
      const label = ((dialog.getAttribute("aria-label") || "") + " " + titleText + " " + (dialog.textContent || "")).toLowerCase();
      return /(guide|tour|walkthrough|step 1 of)/i.test(label);
    });
  })()`);
  if (!isTourOpen) return false;
  return await closeTopDialogAndWait(page, timeoutMs);
}

async function captureMeasurement(page, preset, effectiveViewport, stateName, options, expectation = {}) {
  const { expectedStep = null, allowDialog = false } = expectation;
  await waitForLayoutSettle(page);
  const preState = await readCaptureState(page);
  assertCapturePreconditions({
    state: stateName,
    expectedStep,
    allowDialog,
    activeDecisionStep: preState.activeDecisionStep,
    openDialogs: preState.openDialogs,
  });

  const raw = await page.evaluate(DOM_MEASURE_EXPRESSION);
  assertCapturePreconditions({
    state: stateName,
    expectedStep,
    allowDialog,
    activeDecisionStep: raw.activeDecisionStep,
    openDialogs: raw.openDialogs,
  });

  let screenshotPath = null;
  if (options.screenshotDir) {
    mkdirSync(options.screenshotDir, { recursive: true });
    const filename = `${slugifyLabel(preset.id)}__${slugifyLabel(stateName)}.png`;
    screenshotPath = join(options.screenshotDir, filename);
    const shot = await page.send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: Boolean(options.fullPageScreenshots),
      fromSurface: true,
    });
    writeFileSync(screenshotPath, Buffer.from(shot.data, "base64"));
  }

  const entry = {
    presetId: preset.id,
    theme: preset.theme,
    appliedTheme: raw.appliedTheme,
    state: stateName,
    expectedStep,
    activeDecisionStep: raw.activeDecisionStep,
    allowDialog,
    openDialogs: raw.openDialogs,
    expectZeroScroll: preset.expectZeroScroll,
    viewport: {
      ...effectiveViewport,
      ...raw.viewport,
    },
    page: raw.page,
    clippedControls: raw.clippedControls,
    clippedContainers: raw.clippedContainers,
    nestedScrollContainers: raw.nestedScrollContainers,
    screenshotPath,
  };
  entry.evaluation = evaluateMeasurement(entry, { forbidNestedScroll: options.forbidNestedScroll });
  return entry;
}

async function driveDecisionToStep2(page, timeoutMs) {
  const step1Result = await page.evaluate(`(() => {
    const form = document.querySelector("#review-decision");
    if (!form) return { ok: false, skipped: true, reason: "missing-form" };
    if (form.hasAttribute("inert") || form.dataset.locked === "true") {
      return { ok: false, skipped: true, reason: "locked" };
    }
    const supportRadio = form.querySelector("input[name='next-action'][value='support']")
      || form.querySelector("input[name='next-action']:not(:disabled)");
    if (!supportRadio) return { ok: false, skipped: false, reason: "no-action-radio" };
    supportRadio.click();
    return { ok: true };
  })()`);
  if (!step1Result?.ok) {
    if (step1Result?.skipped) return step1Result;
    throw new Error(`Could not select Step 1 action (${step1Result?.reason || "unknown"}).`);
  }
  await waitForLayoutSettle(page);

  const clickedNext = await page.evaluate(`(() => {
    const form = document.querySelector("#review-decision");
    if (!form) return false;
    const nextBtn = Array.from(form.querySelectorAll("button")).find((btn) =>
      /^next\\b/i.test((btn.textContent || "").trim()) && !btn.disabled
    );
    if (!nextBtn) return false;
    nextBtn.click();
    return true;
  })()`);
  if (!clickedNext) {
    throw new Error("Could not advance from Step 1 to Step 2: Next button not found or disabled.");
  }

  await waitUntilCondition(
    async () => {
      const current = await readCaptureState(page);
      return {
        done: current.activeDecisionStep === "details",
        value: current,
        detail: `active step=${current.activeDecisionStep ?? "none"}`,
      };
    },
    Math.min(timeoutMs, 5000),
    "Decision form did not activate Step 2 (details) after clicking Next",
  );
  await waitForLayoutSettle(page);

  // Pick an advisory so Step 2 exercises full content and can advance to Step 3 cleanly.
  const pickedInline = await page.evaluate(`(() => {
    const form = document.querySelector("#review-decision");
    if (!form) return false;
    const inlineRadio = form.querySelector("[role='radiogroup'] input[type='radio']:not(:disabled)");
    if (inlineRadio) {
      inlineRadio.click();
      return Boolean(inlineRadio.checked);
    }
    return false;
  })()`);

  if (!pickedInline) {
    const openedModal = await page.evaluate(`(() => {
      const form = document.querySelector("#review-decision");
      if (!form) return false;
      const trigger = Array.from(form.querySelectorAll("button")).find((btn) =>
        /(browse|choose advisory|select advisory|change advisory|advisory library)/i.test((btn.textContent || "").trim()) && !btn.disabled
      );
      if (!trigger) return false;
      trigger.click();
      return true;
    })()`);
    if (openedModal) {
      await waitUntilCondition(
        async () => {
          const ready = await page.evaluate(`(() => {
            const dialogs = Array.from(document.querySelectorAll("[role='dialog']"));
            const dialog = dialogs[dialogs.length - 1];
            if (!dialog) return { hasDialog: false, hasRadio: false };
            const radio = dialog.querySelector("[role='radiogroup'] input[type='radio']:not(:disabled)")
              || dialog.querySelector("input[type='radio']:not(:disabled)");
            return { hasDialog: true, hasRadio: Boolean(radio) };
          })()`);
          return {
            done: Boolean(ready?.hasDialog && ready?.hasRadio),
            value: true,
            detail: ready?.hasDialog ? "waiting for advisory options inside dialog" : "waiting for advisory dialog",
          };
        },
        Math.min(timeoutMs, 5000),
        "Advisory library dialog did not display selectable advisory options",
      );

      const selectedInDialog = await page.evaluate(`(() => {
        const dialogs = Array.from(document.querySelectorAll("[role='dialog']"));
        const dialog = dialogs[dialogs.length - 1];
        if (!dialog) return false;
        const radio = dialog.querySelector("[role='radiogroup'] input[type='radio']:not(:disabled)")
          || dialog.querySelector("input[type='radio']:not(:disabled)");
        if (!radio) return false;
        radio.click();
        return Boolean(radio.checked);
      })()`);
      if (!selectedInDialog) {
        throw new Error("Could not select an advisory inside the Advisory library dialog.");
      }
      await waitForLayoutSettle(page);
      await closeTopDialogAndWait(page, timeoutMs);
    }
  } else {
    await waitForLayoutSettle(page);
  }

  const afterStep2 = await readCaptureState(page);
  assertCapturePreconditions({
    state: "step-2-details",
    expectedStep: "details",
    allowDialog: false,
    activeDecisionStep: afterStep2.activeDecisionStep,
    openDialogs: afterStep2.openDialogs,
  });
  return { ok: true };
}

async function driveDecisionToStep3(page, timeoutMs) {
  const beforeStep3 = await readCaptureState(page);
  assertCapturePreconditions({
    state: "step-2-details",
    expectedStep: "details",
    allowDialog: false,
    activeDecisionStep: beforeStep3.activeDecisionStep,
    openDialogs: beforeStep3.openDialogs,
  });

  const clicked = await page.evaluate(`(() => {
    const form = document.querySelector("#review-decision");
    if (!form) return false;
    const nextBtn = Array.from(form.querySelectorAll("button")).find((btn) =>
      /^next\\b/i.test((btn.textContent || "").trim()) && !btn.disabled
    );
    if (!nextBtn) return false;
    nextBtn.click();
    return true;
  })()`);
  if (!clicked) {
    throw new Error("Could not advance from Step 2 to Step 3: Next button not found or disabled.");
  }

  await waitUntilCondition(
    async () => {
      const current = await readCaptureState(page);
      const errors = await page.evaluate(`(() => {
        const form = document.querySelector("#review-decision");
        if (!form) return "";
        return Array.from(form.querySelectorAll(".form-error, [role='alert']"))
          .map((el) => (el.textContent || "").trim())
          .filter(Boolean)
          .join("; ");
      })()`);
      return {
        done: current.activeDecisionStep === "confirm" && current.openDialogs.length === 0,
        value: current,
        detail: `active step=${current.activeDecisionStep ?? "none"}, dialogs=${current.openDialogs.length}${errors ? `, errors=${errors}` : ""}`,
      };
    },
    Math.min(timeoutMs, 5000),
    "Decision form did not reach unobstructed Step 3 (confirm) after clicking Next",
  );
  await waitForLayoutSettle(page);
  return { ok: true };
}

async function runPreset(chromium, targetUrl, preset, options) {
  const effectiveViewport = resolveEffectiveViewport(preset);
  const { page, close } = await chromium.openPage();
  const measurements = [];

  try {
    await page.send("Emulation.setDeviceMetricsOverride", {
      width: effectiveViewport.cssWidth,
      height: effectiveViewport.cssHeight,
      deviceScaleFactor: effectiveViewport.deviceScaleFactor,
      mobile: false,
    });
    await page.send("Page.addScriptToEvaluateOnNewDocument", {
      source: buildThemeBootstrapScript(preset.theme),
    });

    const loadFired = page.waitForEvent("Page.loadEventFired", options.timeoutMs);
    await page.send("Page.navigate", { url: targetUrl });
    await loadFired;
    await waitForCaseReviewReady(page, options.timeoutMs);
    await dismissAutoTourIfPresent(page, options.timeoutMs);

    measurements.push(
      await captureMeasurement(page, preset, effectiveViewport, "initial", options, { allowDialog: false }),
    );

    if (preset.checkTabs) {
      const tabs = await page.evaluate(`(() => {
        const list = document.querySelector("[role='tablist']");
        if (!list) return [];
        return Array.from(list.querySelectorAll("[role='tab']")).map((tab, index) => ({
          index,
          label: (tab.textContent || "").replace(/\\d+\\s*$/, "").trim() || ("tab-" + index),
          selected: tab.getAttribute("aria-selected") === "true",
          disabled: tab.hasAttribute("disabled"),
        }));
      })()`);

      for (const tab of tabs) {
        if (tab.disabled || tab.selected) continue;
        await page.evaluate(`(() => {
          const el = document.querySelectorAll("[role='tablist'] [role='tab']")[${tab.index}];
          if (el) el.click();
        })()`);
        measurements.push(
          await captureMeasurement(
            page,
            preset,
            effectiveViewport,
            `tab-${slugifyLabel(tab.label)}`,
            options,
            { allowDialog: false },
          ),
        );
      }

      if (tabs.length > 0) {
        const defaultTab = tabs.find((tab) => tab.selected) ?? tabs.find((tab) => !tab.disabled);
        if (defaultTab) {
          await page.evaluate(`(() => {
            const el = document.querySelectorAll("[role='tablist'] [role='tab']")[${defaultTab.index}];
            if (el) el.click();
          })()`);
          await waitForLayoutSettle(page);
        }
      }
    }

    if (preset.checkSteps) {
      const step2 = await driveDecisionToStep2(page, options.timeoutMs);
      if (step2?.ok) {
        measurements.push(
          await captureMeasurement(
            page,
            preset,
            effectiveViewport,
            "step-2-details",
            options,
            { expectedStep: "details", allowDialog: false },
          ),
        );
        const step3 = await driveDecisionToStep3(page, options.timeoutMs);
        if (step3?.ok) {
          measurements.push(
            await captureMeasurement(
              page,
              preset,
              effectiveViewport,
              "step-3-confirm",
              options,
              { expectedStep: "confirm", allowDialog: false },
            ),
          );
        }
      }
    }

    if (options.includeGuide) {
      const openedGuide = await page.evaluate(`(() => {
        const trigger = Array.from(document.querySelectorAll("button")).find((btn) => {
          const text = ((btn.getAttribute("aria-label") || "") + " " + (btn.textContent || "")).trim();
          return /(^\\?\\s*guide$|open case review guide|quick guide)/i.test(text) && !btn.disabled;
        });
        if (!trigger) return false;
        trigger.click();
        return true;
      })()`);
      if (openedGuide) {
        await waitUntilCondition(
          async () => {
            const current = await readCaptureState(page);
            return {
              done: current.openDialogs.length > 0,
              value: current,
              detail: "waiting for guide dialog to open",
            };
          },
          Math.min(options.timeoutMs, 3000),
          "Guide trigger did not open a dialog",
        );
        measurements.push(
          await captureMeasurement(page, preset, effectiveViewport, "guide-open", options, { allowDialog: true }),
        );
        await closeTopDialogAndWait(page, options.timeoutMs);
      }
    }
  } finally {
    await close();
  }

  return measurements;
}

export async function runMeasurementMatrix(argv = process.argv.slice(2)) {
  const options = parseCliArgs(argv);
  if (options.help) {
    console.log(formatUsage());
    return { exitCode: 0, report: null };
  }

  const browserPath = resolveBrowserExecutable({ explicitPath: options.browser });
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  let localServer = null;
  let chromium = null;

  try {
    let targetUrl = options.url;
    if (!targetUrl) {
      localServer = await startLocalMockServer(repoRoot, options.timeoutMs);
      targetUrl = `${localServer.baseUrl}/reports/${encodeURIComponent(options.reportId)}`;
    }

    chromium = await launchChromiumCdp(browserPath, options.timeoutMs);
    const measurements = [];
    for (const preset of options.matrix) {
      const presetRows = await runPreset(chromium, targetUrl, preset, options);
      measurements.push(...presetRows);
    }

    const failedCount = measurements.filter((item) => !item.evaluation.passed).length;
    const report = {
      schemaVersion: 1,
      measuredAt: new Date().toISOString(),
      targetUrl,
      browser: chromium.browser,
      summary: {
        total: measurements.length,
        passed: measurements.length - failedCount,
        failed: failedCount,
      },
      measurements,
    };

    if (options.jsonOut) {
      mkdirSync(dirname(resolve(options.jsonOut)), { recursive: true });
      writeFileSync(options.jsonOut, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    }

    if (options.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatSummaryTable(report));
    }

    const exitCode = options.assertMatrix && failedCount > 0 ? 1 : 0;
    return { exitCode, report };
  } finally {
    if (chromium) await chromium.closeAll();
    if (localServer) await localServer.stop();
  }
}

const isDirectExecution = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isDirectExecution) {
  runMeasurementMatrix()
    .then(({ exitCode }) => {
      process.exitCode = exitCode;
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
}
