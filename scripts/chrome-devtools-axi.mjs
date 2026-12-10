#!/usr/bin/env node
// Runs the pinned chrome-devtools-axi release for live browser verification
// without a global install. When no browser target is configured, it points the
// CLI at the Chrome, Chromium, or Microsoft Edge build this machine has, so a
// computer without Google Chrome can still verify through Edge.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { resolveBrowserExecutable } from "./measure-case-review-viewport.mjs";

export const CHROME_DEVTOOLS_AXI_PACKAGE = "chrome-devtools-axi@0.1.46";

// Any of these means the caller already chose the browser the CLI drives.
const BROWSER_TARGET_VARIABLES = [
  "CHROME_DEVTOOLS_AXI_EXECUTABLE_PATH",
  "CHROME_DEVTOOLS_AXI_BROWSER_URL",
  "CHROME_DEVTOOLS_AXI_AUTO_CONNECT",
  "CHROME_DEVTOOLS_AXI_CHANNEL",
  "CHROME_DEVTOOLS_AXI_MCP_SERVER_URL",
];

export function buildAxiEnvironment(env = process.env, resolveBrowser = resolveBrowserExecutable) {
  if (BROWSER_TARGET_VARIABLES.some((name) => env[name]?.trim())) return { ...env };

  try {
    return { ...env, CHROME_DEVTOOLS_AXI_EXECUTABLE_PATH: resolveBrowser({ env }) };
  } catch {
    // No known browser: leave the CLI's own default and error message in place.
    return { ...env };
  }
}

export function buildNpmExecArguments(args) {
  return ["exec", "--yes", `--package=${CHROME_DEVTOOLS_AXI_PACKAGE}`, "--", "chrome-devtools-axi", ...args];
}

function main(args) {
  const npmCli = process.env.npm_execpath;
  if (!npmCli) {
    console.error("Run this through npm: npm run chrome-devtools-axi -- <command>");
    return 1;
  }

  const result = spawnSync(process.execPath, [npmCli, ...buildNpmExecArguments(args)], {
    env: buildAxiEnvironment(),
    stdio: "inherit",
  });
  if (result.error) {
    console.error(result.error.message);
    return 1;
  }
  return result.status ?? 1;
}

const isDirectExecution = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isDirectExecution) {
  process.exitCode = main(process.argv.slice(2));
}
