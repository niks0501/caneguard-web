import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { promisify } from "node:util";

const dist = resolve("dist");
const nonce = "csp-browser-test";
// Generate the policy with the production middleware, without booting Laravel
// or reading the developer's application configuration.
const policy = execFileSync("php", ["-r", String.raw`
    require 'api/vendor/autoload.php';
    Illuminate\Container\Container::getInstance()->instance('config', new Illuminate\Config\Repository());
    $request = Illuminate\Http\Request::create('/login');
    $request->attributes->set('spa_shell', true);
    $request->attributes->set('csp_nonce', $argv[1]);
    $response = new Symfony\Component\HttpFoundation\Response('', 200, ['Content-Type' => 'text/html']);
    echo App\Http\Middleware\SecurityHeaders::apply($request, $response)->headers->get('Content-Security-Policy');
`, nonce], { encoding: "utf8" });
assert.equal(
  policy.split(";").map((directive) => directive.trim()).find((directive) => directive.startsWith("script-src ")),
  `script-src 'self' 'nonce-${nonce}'`,
);

const shell = (await readFile(join(dist, "index.html"), "utf8"))
  .replaceAll("__CSP_NONCE__", nonce)
  .replace("<head>", `<head><script nonce="${nonce}">
    document.documentElement.dataset.scriptCsp = 'clear';
    document.addEventListener('securitypolicyviolation', (event) => {
      if (event.effectiveDirective.startsWith('script-src')) {
        document.documentElement.dataset.scriptCsp = 'blocked';
      }
    });
  </script>`);

const types = new Map([
  [".css", "text/css"],
  [".js", "text/javascript"],
  [".svg", "image/svg+xml"],
  [".woff2", "font/woff2"],
]);
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url, "http://localhost");
  if (pathname === "/login") {
    response.writeHead(200, {
      "Content-Security-Policy": policy,
      "Content-Type": "text/html; charset=utf-8",
    }).end(shell);
    return;
  }

  const asset = resolve(dist, `.${pathname}`);
  if (asset.startsWith(`${dist}${sep}`)) {
    const bytes = await readFile(asset).catch(() => null);
    if (bytes) {
      response.writeHead(200, { "Content-Type": types.get(extname(asset)) ?? "application/octet-stream" }).end(bytes);
      return;
    }
  }
  response.writeHead(404).end();
});

const profile = await mkdtemp(join(tmpdir(), "caneguard-csp-"));
try {
  await new Promise((ready, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", ready);
  });
  const { port } = server.address();
  const { stdout } = await promisify(execFile)(process.env.CHROME_BIN ?? "google-chrome", [
    "--headless",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--dump-dom",
    "--virtual-time-budget=5000",
    `http://127.0.0.1:${port}/login`,
  ], { timeout: 30_000 });
  assert.ok(stdout.includes('id="login-heading"'), "The production sign-in page did not render.");
  assert.ok(stdout.includes('data-script-csp="clear"'), "The production sign-in page emitted a script CSP violation or the listener did not run.");
  console.log("Production sign-in renders without script CSP violations under Laravel's policy.");
} finally {
  await new Promise((closed) => server.close(closed));
  await rm(profile, { recursive: true, force: true });
}
