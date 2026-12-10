# Project Verification Commands

## Inner loop (during active edits)

Run only the narrowest check that covers the changed claim and stop at the first failure; reserve the full gates below for one pass after edits settle:

- pure frontend unit tier (Node, no DOM/MSW): `npm run test:unit`; DOM tier (happy-dom, jsdom per file where needed): `npm run test:ui`
- focused frontend test, fail-fast: `npm run test:fast -- <test-file>` (Vitest `--bail=1`; plain `npm test -- --run <test-file>` also works)
- pure backend unit suite (`api/tests/Unit`, PHPUnit `Unit` testsuite): `npm run api:test:unit`
- focused backend test, fail-fast: `cd api && php artisan test --stop-on-failure --filter=<TestName>`

## Fast checks

- lint (ESLint with a cache under `node_modules/.cache/eslint/`; ignores `.qa-staging/`, `graphify-out/`, `.lavish/`): `npm run lint`
- typecheck/static analysis (`tsc -b --noEmit` over the app and node projects): `npm run typecheck`
- frontend full Vitest suite (unit + ui projects, slow-test threshold 300 ms): `npm test`; fail-fast variant: `npm run test:fast`
- auth/RBAC documentation consistency: `npm run test:auth-doc-consistency`
- agent-facing fast gate: `npm run verify:fast`

`verify:fast` delegates to `npm run check:web`, which runs cached ESLint, `tsc -b --noEmit`, Vitest with React Testing Library and MSW coverage, the Vite source-safety and design-spine tests, the security dependency checks, and the production bundle (`vite build`; type checking is already done by the preceding `typecheck` step, so `tsc -b` is not repeated). `npm run build` still runs `tsc -b && vite build` for standalone use. Vitest skips the Tailwind Vite plugin; the production build and dev server still use it. It is the deterministic gate; live browser verification is a separate required step under the live browser verification section below.

Iteration loop: run the focused test for the changed claim while iterating; warm-up runs are not evidence requirements. Run `npm run verify:fast` once after edits settle rather than on every intermediate edit.

## Backend/API checks

- Laravel PHPUnit suite (Unit + Feature, SQLite in-memory, run in parallel with ParaTest via `php artisan test --parallel`; `npm run api:test:serial` and `cd api && php artisan test --filter=<Test>` stay serial for targeted runs and the consumer-contract scripts) and parallel Pint formatting check (`pint --test --parallel`): `npm run check:api`
- `api/phpunit.xml` forces a deterministic environment (SQLite `:memory:`, bcrypt cost 4, array mail, fixed `APP_URL`/`FRONTEND_URL`/`CORS_ALLOWED_ORIGINS`, empty pilot district) and a slim dashboard seeder volume (one month, one report per barangay and condition) so local `api/.env` values cannot change results. Tests that need the full volume set `caneguard.seeders.dashboard.*` via `config()`; the `seeder-volume` group (`cd api && php artisan test --group=seeder-volume`) selects the dedicated volume test. `api/tests/bootstrap.php` (the bootstrap of `phpunit.xml` only) mirrors every `force="true"` entry of `phpunit.xml` into `$_SERVER` and `$_ENV`, because PHPUnit forces only `getenv()`/`$_ENV` while Laravel's `env()` reads `$_SERVER` first; exported shell values such as `DB_CONNECTION` or `MAIL_MAILER` therefore cannot override a pinned value, under both `npm run api:test` and direct `vendor/bin/phpunit`. Variables that `phpunit.xml` does not pin (for example `DB_HOST`) are still inherited from the shell, and `phpunit.mysql.xml` keeps its own bootstrap and deliberate overrides.
- Windows: `npm run check:api:wsl` runs `check:api` inside WSL (default distribution, PHP 8.3, Composer and Node on its login `PATH`).
  The Laravel suite assumes Linux like CI: it creates symlinks, checks POSIX file modes and reads LF files, so native Windows runs fail on those tests.
  The script copies the working tree, including uncommitted and untracked files, with LF endings into `~/.cache/caneguard-check-api/` in WSL, installs locked dependencies there and runs the gate.
- MySQL integration suite: `npm run api:test:mysql`
- agent-facing backend gate: `npm run verify:backend`

`verify:backend` composes `npm run check:api` and `npm run api:test:mysql`. The MySQL suite requires a disposable, migrated `firstmate_` database without application seed data; its tests create their own fixtures. The local PHPUnit default is `firstmate_cg_test`; the pull-request workflow provisions an isolated `firstmate_ci_mysql` service and migrates it before running the suite.

## Contract checks

- consumer-only artifact, helper, and Laravel boundary gate: `npm run verify:contract:consumer`
- full local and cross-repository producer gate: `npm run verify:contract`

`verify:contract:consumer` validates Web-owned artifacts, gate configuration, helper tests, and Laravel consumers. It does not check out Mobile or use a private token, so it is safe in pull-request workflows.

`verify:contract` delegates to `contract:gate` and also runs Mobile producer suites. It requires a clean checkout of the exact pinned Mobile revision through `MOBILE_REPO_DIR` and the matching `MOBILE_REF`; the private checkout and token are reserved for the trusted main-branch workflow. See [the contract gate guide](docs/testing/mobile-report-upload-contract-gate.md).

## Adaptive validation tiers

Record the selected tier in exactly one line in the report and task status, such as `Tier: T1-fast` or `Tier: T3-high-stakes`.

- **T0 — Docs-only:** Markdown (`*.md`), `docs/**`, or documentation comments only. Confirm the documentation owner and run `git diff --check`; no Markdown linter is configured. No test suite or browser check is needed because no runtime behavior changed (~10s).
- **T1 — Fast lane:** Copy, non-critical configuration, styling, or dead-code changes. Run `npm run lint && npm run typecheck && npm test -- --run <test-file>`. No live browser check unless the change is user-visible (~45s).
- **T2 — Feature:** Standard non-critical behavior. Run `npm run verify:fast`; run the live browser verification below when user-visible UI or a live HTTP contract changed (~2–4m).
- **T3 — High-stakes:** Authentication, authorization, database migrations, critical API contracts, or other protected paths. Run `npm run verify:fast && npm run verify:backend && npm run verify:contract:consumer`, then conduct isolated adversarial review. Human-owned tests remain the sole proof for T3 generally. For API, migration, and contract-gate suites, secondmate-blessed tests are also sole proof; worker-written tests remain supplemental until secondmate blessing is recorded. Frozen golden suites are immutable: do not edit, weaken, delete, skip, or rebaseline them without explicit captain sign-off. The [frozen Phase 1 test-authority matrix](https://github.com/niks0501/caneguard-web/pull/286) records the golden claims. No private Mobile checkout is used in pull requests; producer checks run only in the trusted main-branch workflow (~8–15m).

The pull-request quality gate runs `npm run check:web`, `npm run check:api`, `npm run api:test:mysql` against an isolated migrated MySQL service with no demo seed data, and `npm run verify:contract:consumer`.

## Broader checks

- local Web, SQLite API, formatting, and Graphify gate: `npm run check:all` (does not include MySQL or contract checks)
  - Before running it, generate local Graphify artifacts with `npm run graphify:refresh`; `graphify-out/` is ignored and stays local.
- Live browser verification: see the section below; the repository defines no scripted E2E suite, so `chrome-devtools-axi` is the browser tooling (see [Browser CLI setup](#browser-cli-setup)).

## Graphify setup

The graph commands require [uv](https://docs.astral.sh/uv/getting-started/installation/) on `PATH` and an installed Python version from 3.11.5 through 3.14 that uv can find.
The first run downloads the pinned `graphifyy` package and its dependencies from PyPI into uv's isolated tool cache; no global Graphify install or hooks are needed.
Run these commands from the repository root:

```bash
npm run graphify:refresh
npm run graphify:validate
```

Refresh scans and clusters locally without an external analysis service and leaves its output in the ignored `graphify-out/` directory.
Validation checks the resulting graph and its Git freshness.
Use `npm run graphify -- query "<question>"` to query it, or pass `path` or `explain` through the same command.

## Browser CLI setup

`npm run chrome-devtools-axi -- <command>` runs a pinned `chrome-devtools-axi` release through `npm exec`, so no global install is needed; a copy already on `PATH` works the same way.
The first run downloads the package into the npm cache, and the CLI fetches its `chrome-devtools-mcp` server through `npx` when it starts a browser session.
It needs Node 20 or newer and a Chromium-based browser.
Unless a `CHROME_DEVTOOLS_AXI_*` variable already chooses the browser (executable path, channel, browser URL, auto-connect or MCP server URL), the script points the CLI at the Chrome, Chromium or Microsoft Edge build that `npm run measure:case-review-viewport` would find, so a Windows computer with only Edge works.
Use `npm run -s` to drop the npm script banner, set `CHROME_DEVTOOLS_AXI_SESSION` to isolate concurrent sessions, and finish with `npm run -s chrome-devtools-axi -- stop`.
Do not run its `setup hooks` command; it edits agent settings outside the repository.

## Live browser verification

Run this during validation, after the deterministic gate passes, whenever user-visible UI or a live HTTP contract changed.

1. Start the API per `README.md` with isolated `firstmate_` data, and serve the Web app with `npm run dev -- --host localhost --port <free-port> --strictPort`; keep one `localhost` origin for cookies and CSRF.
2. Drive the changed flow with `npm run -s chrome-devtools-axi -- <command>` (`open`, `snapshot`, `screenshot`, `console`, `network`; check `--help` for the installed version).
3. For Case Review viewport, zoom, overflow, clipping, and screenshot matrix checks (`1366x768` and `1440x900` in Paper and Dark across tabs and Steps 1-3, plus responsive unlock at `1024x768`, `1280x640`, and `1440x900@200%`), run `npm run measure:case-review-viewport -- --assert-matrix` (auto-starts a local `VITE_DATA_SOURCE=mock` server on an ephemeral port using Chrome, Chromium, or Microsoft Edge via CDP, or pass `--url <url>` to measure an already-running instance and `--screenshot-dir <dir>` to capture PNGs outside the repository; run `--help` for all flags). Its pure unit tests run in `npm run test:case-review-viewport` and `npm run check:web`.
4. Record revision, commands, and actual evidence; unavailable required evidence is inconclusive and a defect is a no-go.

Browser evidence cannot prove Mobile native behavior; backend-only changes need no browser. Full-system workflow checks follow the P0F acceptance documentation after fast, backend, and contract checks pass.

## Database checks

- schema/integration validation: `npm run api:test:mysql`
- migration dry-run or safe check: no repository command is defined
- database test strategy: run Laravel Feature tests against in-memory SQLite; run the MySQL suite only against a disposable, migrated, unseeded database with a `firstmate_` prefix

## Rules

- Use the strict verification ladder in `.agents/skills/verification/SKILL.md`.
- Local gate: run `npm run verify:fast` without re-running the focused test beforehand; then run affected backend or consumer-contract checks. The pull-request quality gate also runs the full MySQL suite and consumer-only contract gate listed above.
- `npm run verify:fast` stays the deterministic gate; run live browser verification alongside it, not instead of it.
- Run only commands that exist in `package.json` or repository scripts.
- Do not run destructive migrations against shared or production data.
