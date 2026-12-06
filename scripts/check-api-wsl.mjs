// Runs `npm run check:api` for a Windows checkout inside WSL.
//
// The Laravel suite assumes Linux, as CI does: it creates symlinks, checks
// POSIX file modes and reads files with LF line endings. This script snapshots
// the working tree (committed, staged, unstaged and untracked files, honouring
// .gitignore) with LF endings, unpacks it in the WSL Linux filesystem, installs
// Composer dependencies there from the lockfile, and runs the gate.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

if (process.platform !== 'win32') {
  console.error('[check:api:wsl] this route is for Windows; run `npm run check:api` directly.');
  process.exit(1);
}

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const git = (args, env) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...env } }).trim();

// Snapshot the working tree through a throwaway index so the real index is untouched.
const scratch = mkdtempSync(path.join(tmpdir(), 'check-api-wsl-'));
let tree;
try {
  const index = path.join(scratch, 'index');
  const realIndex = path.resolve(root, git(['rev-parse', '--git-path', 'index']));
  if (existsSync(realIndex)) copyFileSync(realIndex, index);
  git(['add', '--all'], { GIT_INDEX_FILE: index });
  tree = git(['write-tree'], { GIT_INDEX_FILE: index });
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

// One Linux copy per checkout, so parallel worktrees do not share files.
const key = createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 12);
const linuxDir = `"$HOME/.cache/caneguard-check-api/${key}"`;

// Replace the previous copy but keep its installed dependencies and test .env.
const unpack = `set -euo pipefail
mkdir -p ${linuxDir} && cd ${linuxDir}
find . -mindepth 1 -maxdepth 1 ! -name api ! -name node_modules -exec rm -rf {} +
if [ -d api ]; then find api -mindepth 1 -maxdepth 1 ! -name vendor ! -name .env -exec rm -rf {} +; fi
tar -xf -`;

const archive = spawn('git', ['-c', 'core.autocrlf=false', 'archive', '--format=tar', tree], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'inherit'],
});
const extract = spawn('wsl.exe', ['-e', 'bash', '-c', unpack], { stdio: ['pipe', 'inherit', 'inherit'] });
archive.stdout.pipe(extract.stdin);

const exitOf = (child) => new Promise((resolve) => child.on('close', resolve));
const [archiveCode, extractCode] = await Promise.all([exitOf(archive), exitOf(extract)]);
if (archiveCode !== 0 || extractCode !== 0) {
  console.error('[check:api:wsl] could not copy the working tree into WSL.');
  process.exit(1);
}

// Mirror the CI job: lockfile installs, a fresh .env from the example, then the gate.
// Some Laravel tests run Node scripts, so Web dependencies are needed too; npm ci
// reruns only when package-lock.json changes.
const run = `set -euo pipefail
cd ${linuxDir}
echo "[check:api:wsl] running in $PWD ($(php -r 'echo PHP_VERSION;'))"
lock="$(sha256sum package-lock.json | cut -d' ' -f1)"
if [ "$(cat node_modules/.check-api-wsl-lock 2>/dev/null)" != "$lock" ]; then
  npm ci --no-audit --no-fund
  echo "$lock" > node_modules/.check-api-wsl-lock
fi
composer install --working-dir=api --no-interaction --no-progress --prefer-dist
if [ ! -f api/.env ]; then
  cp api/.env.example api/.env
  php api/artisan key:generate --force --no-interaction
fi
npm run check:api`;

// A login shell puts version-managed node and npm on PATH.
const result = spawnSync('wsl.exe', ['-e', 'bash', '-lc', run], { stdio: 'inherit' });
process.exit(result.status ?? 1);
