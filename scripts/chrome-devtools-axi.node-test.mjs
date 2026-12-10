import assert from "node:assert/strict";
import test from "node:test";
import {
  CHROME_DEVTOOLS_AXI_PACKAGE,
  buildAxiEnvironment,
  buildNpmExecArguments,
} from "./chrome-devtools-axi.mjs";

test("pins an exact chrome-devtools-axi release", () => {
  assert.match(CHROME_DEVTOOLS_AXI_PACKAGE, /^chrome-devtools-axi@\d+\.\d+\.\d+$/);
  assert.deepEqual(buildNpmExecArguments(["open", "http://localhost:5173"]), [
    "exec",
    "--yes",
    `--package=${CHROME_DEVTOOLS_AXI_PACKAGE}`,
    "--",
    "chrome-devtools-axi",
    "open",
    "http://localhost:5173",
  ]);
});

test("points the CLI at the browser this machine has", () => {
  const env = buildAxiEnvironment({ PATH: "/bin" }, () => "C:\\Edge\\msedge.exe");
  assert.equal(env.CHROME_DEVTOOLS_AXI_EXECUTABLE_PATH, "C:\\Edge\\msedge.exe");
  assert.equal(env.PATH, "/bin");
});

test("keeps a browser target the caller already chose", () => {
  const unexpected = () => assert.fail("browser lookup should not run");
  for (const name of [
    "CHROME_DEVTOOLS_AXI_EXECUTABLE_PATH",
    "CHROME_DEVTOOLS_AXI_BROWSER_URL",
    "CHROME_DEVTOOLS_AXI_AUTO_CONNECT",
    "CHROME_DEVTOOLS_AXI_CHANNEL",
    "CHROME_DEVTOOLS_AXI_MCP_SERVER_URL",
  ]) {
    const env = buildAxiEnvironment({ [name]: "configured" }, unexpected);
    assert.deepEqual(env, { [name]: "configured" });
  }
});

test("falls back to the CLI default when no browser is found", () => {
  const env = buildAxiEnvironment({}, () => {
    throw new Error("No Chromium-based browser executable was found.");
  });
  assert.equal(env.CHROME_DEVTOOLS_AXI_EXECUTABLE_PATH, undefined);
});
