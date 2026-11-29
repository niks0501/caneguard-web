import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => readFileSync(path.join(root, relative), 'utf8');

export function readArtifact() {
  return JSON.parse(read('docs/contracts/farmer-case-link-v1.json'));
}

/** Checks the artifact's shape, then that each declaration still matches the PHP that owns it. */
export function validateFarmerCaseLinkArtifact(contract, sources = {
  routes: read('api/routes/api.php'),
  access: read('api/app/Security/FarmerCaseAccess.php'),
  farmerAccess: read('api/app/Support/FarmerAccess.php'),
  config: read('api/config/caneguard.php'),
  model: read('api/app/Models/ReportFarmer.php'),
  suggestions: read('api/app/Actions/Reports/FindReportFarmerCandidates.php'),
  copy: read('api/app/Support/FarmerNotificationCopy.php'),
  notifications: JSON.parse(read('docs/contracts/mobile-notifications-v1.json')),
}) {
  const issues = [];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  if (contract.artifact_format !== 'caneguard-json-contract') issues.push('artifact_format');
  if (contract.contract !== 'farmer-case-link-v1' || contract.version !== 1) issues.push('contract/version');

  for (const [name, endpoint] of Object.entries(contract.endpoints ?? {})) {
    const method = endpoint.method.toLowerCase();
    const route = endpoint.path.replace('/api/v1', '');
    if (!sources.routes.includes(`Route::${method}('${route}'`)) issues.push(`route missing for ${name}: ${endpoint.method} ${route}`);
  }
  if (contract.endpoints?.link?.idempotent !== true || contract.endpoints?.unlink?.idempotent !== true) issues.push('link and unlink must be idempotent');
  if (contract.endpoints?.unlink?.request?.reason?.max_length !== 200 || !sources.model.includes('MAX_UNLINK_REASON = 200')) issues.push('unlink reason bound');
  if (contract.endpoints?.suggestions?.max_results !== 5 || !sources.suggestions.includes('MAX_SUGGESTIONS = 5')) issues.push('suggestion cap');
  if (contract.endpoints?.search?.query_min_length !== 3) issues.push('search minimum');
  if (!sources.routes.includes("'farmer-search'") && !sources.routes.includes('/farmer-search')) issues.push('search route');

  const rules = contract.rules ?? {};
  if (rules.auto_link !== false || rules.bulk_link !== false) issues.push('there must be no auto or bulk link');
  if (rules.farmer_self_unlink !== false || rules.catch_up_on_link !== false || rules.hard_delete !== false) issues.push('link rules');
  if (rules.many_farmers_per_case !== true) issues.push('several farmers per case');
  if (!same(rules.roles, ['reviewer', 'admin'])) issues.push('roles');
  if ((contract.farmer_fields ?? []).some((key) => key === 'email' || key === 'phone')) issues.push('farmer_fields must not carry an unmasked email or phone');
  if ((contract.candidate_fields ?? []).some((key) => key === 'email' || key === 'phone')) issues.push('candidate_fields must not carry an unmasked email or phone');

  const farmer = contract.farmer ?? {};
  if (farmer.default_language !== 'tl' || !sources.copy.includes("DEFAULT_LANGUAGE = 'tl'")) issues.push('default language');
  if (!sources.farmerAccess.includes(`NOTIFICATION = '${farmer.ability}'`)) issues.push('ability is not declared by FarmerAccess');
  if (!sources.config.includes("'notifications_enabled' => (bool) env('CANEGUARD_FARMER_NOTIFICATIONS_ENABLED', false)")) issues.push('the switch must default to false');
  const events = sources.access.match(/EVENT_TYPES = \[(.*?)\]/s)?.[1].match(/'([a-z_]+)'/g)?.map((value) => value.replaceAll("'", ''));
  if (!same(events, farmer.event_types)) issues.push('event allow-list differs from FarmerCaseAccess');
  if (!same(sources.notifications.audiences?.farmer?.event_types, farmer.event_types)) issues.push('notification contract allow-list differs');
  if (!same(sources.notifications.audiences?.farmer?.advisory_keys, ['uuid', 'title', 'content'])) issues.push('farmer advisory keys');
  for (const language of ['en', 'tl']) {
    if (typeof farmer.notice?.[language] !== 'string' || farmer.notice[language].length < 40) issues.push(`notice ${language}`);
    if (!sources.copy.includes(farmer.notice[language].replaceAll("'", "\\'"))) issues.push(`notice ${language} differs from FarmerNotificationCopy`);
  }

  if (issues.length > 0) {
    throw new Error(`farmer-case-link-v1 is invalid: ${issues.join('; ')}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  validateFarmerCaseLinkArtifact(readArtifact());
  console.log('farmer-case-link-v1 artifact is valid.');
}
