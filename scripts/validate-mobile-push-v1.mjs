import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => readFileSync(path.join(root, relative), 'utf8');

const CATEGORIES = ['action_needed', 'advisory', 'update', 'reminder'];

export function readArtifact() {
  return JSON.parse(read('docs/contracts/mobile-push-v1.json'));
}

/** Checks the artifact's shape, then that each declaration still matches the PHP that owns it. */
export function validateMobilePushArtifact(contract, sources = {
  taxonomy: read('api/app/Notifications/NotificationTaxonomy.php'),
  access: read('api/app/Security/DistrictAccess.php'),
  preferences: read('api/app/Notifications/NotificationPreferences.php'),
  routes: read('api/routes/api.php'),
}) {
  const issues = [];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  if (contract.artifact_format !== 'caneguard-json-contract') issues.push('artifact_format');
  if (contract.contract !== 'mobile-push-v1' || contract.version !== 1) issues.push('contract/version');
  if (contract.ability !== 'device:write') issues.push('ability must be device:write');
  if (!sources.access.includes(`DEVICE_WRITE = '${contract.ability}'`)) issues.push('ability is not declared by DistrictAccess');
  if (!sources.routes.includes(`abilities:${contract.ability}`)) issues.push('routes do not require the ability');

  const put = contract.devices?.put;
  const del = contract.devices?.delete;
  if (put?.method !== 'PUT' || del?.method !== 'DELETE' || put?.path !== del?.path) issues.push('device endpoints');
  if (put?.idempotent !== true || del?.idempotent !== true) issues.push('device endpoints must be idempotent');
  if (put?.response?.echoes_token !== false) issues.push('the token must never be echoed');
  if (del?.response?.status !== 204) issues.push('DELETE must answer 204');
  if (!same(put?.request?.platform?.enum, ['ios', 'android'])) issues.push('platform enum');
  if (JSON.stringify(put?.response?.data_keys ?? []).includes('token')) issues.push('response keys must not include the token');

  const prefs = contract.preferences;
  if (!same(prefs?.categories, CATEGORIES)) issues.push('preference categories');
  for (const category of CATEGORIES) {
    if (!sources.taxonomy.includes(`'${category}'`)) issues.push(`taxonomy does not know ${category}`);
  }
  if (!same(contract.push?.android_channel_ids, CATEGORIES)) issues.push('android channel ids must equal the categories');
  for (const event of contract.push?.push_events ?? []) {
    if (!sources.taxonomy.includes(`'${event}' => [`)) issues.push(`unknown push event ${event}`);
  }
  const quiet = prefs?.defaults?.quiet_hours;
  for (const [needle, label] of [
    [`DEFAULT_TIMEZONE = '${quiet?.timezone}'`, 'quiet-hours timezone'],
    [`DEFAULT_QUIET_START = '${quiet?.start}'`, 'quiet-hours start'],
    [`DEFAULT_QUIET_END = '${quiet?.end}'`, 'quiet-hours end'],
  ]) {
    if (!sources.preferences.includes(needle)) issues.push(`${label} differs from NotificationPreferences`);
  }
  if (quiet?.enabled !== true) issues.push('quiet hours must default on');
  for (const group of ['field_reporter', 'farmer']) {
    if (!same(prefs?.defaults?.[group], { action_needed: true, advisory: true, update: false, reminder: false })) {
      issues.push(`${group} defaults`);
    }
  }
  if (Object.values(prefs?.defaults?.office ?? { x: true }).some(Boolean)) issues.push('office defaults must be all off');

  const data = contract.push?.data;
  for (const [kind, keys] of Object.entries(data?.keys ?? {})) {
    if (!data.kinds.includes(kind)) issues.push(`undeclared kind ${kind}`);
    if (keys.some((key) => /name|location|note|text|token/i.test(key))) issues.push(`private key in ${kind}`);
  }
  if (!same(data?.kinds, ['single', 'group', 'summary'])) issues.push('data kinds');

  if (issues.length > 0) {
    throw new Error(`mobile-push-v1 is invalid: ${issues.join('; ')}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  validateMobilePushArtifact(readArtifact());
  console.log('mobile-push-v1 artifact is valid.');
}
