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
  lookup: read('api/app/Actions/Reports/LookupInspectorFarmers.php'),
  lookupRequest: read('api/app/Http/Requests/MobileFarmerLookupRequest.php'),
  persist: read('api/app/Actions/Reports/PersistReport.php'),
  reportModel: read('api/app/Models/Report.php'),
  replay: read('api/app/Http/Middleware/ReplayAcceptedIntake.php'),
  upload: JSON.parse(read('docs/contracts/mobile-report-upload-v3.json')),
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
  const notificationEvents = sources.notifications.audiences?.farmer?.event_types;
  if (!Array.isArray(notificationEvents) || !farmer.event_types.every((event) => notificationEvents.includes(event))) issues.push('notification contract allow-list differs');
  if (!same(sources.notifications.audiences?.farmer?.advisory_keys, ['uuid', 'title', 'content'])) issues.push('farmer advisory keys');
  for (const language of ['en', 'tl']) {
    if (typeof farmer.notice?.[language] !== 'string' || farmer.notice[language].length < 40) issues.push(`notice ${language}`);
    if (!sources.copy.includes(farmer.notice[language].replaceAll("'", "\\'"))) issues.push(`notice ${language} differs from FarmerNotificationCopy`);
  }

  const inspector = contract.inspector ?? {};
  const lookup = inspector.lookup ?? {};
  const lookupRoute = sources.routes.match(/Route::get\('\/mobile\/farmers\/lookup'.*?;/s)?.[0] ?? '';
  if (lookup.path !== '/api/v1/mobile/farmers/lookup' || lookupRoute === '') issues.push('lookup route');
  if (!lookupRoute.includes(`throttle:${lookup.throttle_per_minute},1`) || lookup.throttle_per_minute !== 30) issues.push('lookup throttle');
  if (!lookupRoute.includes('abilities:report:submit')) issues.push('lookup ability');
  if (sources.routes.indexOf(lookupRoute) < sources.routes.indexOf("'inspector.access'")) issues.push('lookup must sit in an inspector.access group');
  if (lookup.max_results !== 20 || !sources.lookup.includes('MAX_RESULTS = 20')) issues.push('lookup cap');
  if (lookup.request?.q?.min_length_after_trim !== 3 || !sources.lookup.includes('MIN_QUERY_LENGTH = 3')) issues.push('lookup minimum');
  if (!sources.lookupRequest.includes("'QUERY_TOO_SHORT'") || lookup.errors?.QUERY_TOO_SHORT !== 422) issues.push('QUERY_TOO_SHORT');
  if (!same(lookup.item_fields, ['uuid', 'name', 'barangay']) || !same(inspector.pii_in_results, ['name', 'barangay'])) issues.push('lookup must return only uuid, name and barangay');
  const uploadField = inspector.upload_field ?? {};
  const v3Field = sources.upload.fields?.[uploadField.field];
  if (uploadField.field !== 'farmer_user_uuid' || uploadField.required !== false || uploadField.nullable !== true || v3Field?.type !== 'uuid' || v3Field?.required !== false || v3Field?.nullable !== true) issues.push('upload field differs from mobile-report-upload-v3');
  if (!sources.upload.authority?.client_owned?.includes(uploadField.field)) issues.push('upload field is not client-owned in v3');
  for (const older of ['v1', 'v2']) {
    if (JSON.parse(read(`docs/contracts/mobile-report-upload-${older}.json`)).fields?.[uploadField.field] !== undefined) issues.push(`${older} must not declare the farmer link`);
  }
  if (!sources.persist.includes(`FARMER_LINK_REJECTED = '${uploadField.rejected?.warning_code}'`) || uploadField.rejected?.warning_code !== 'FARMER_LINK_REJECTED') issues.push('warning code');
  if (uploadField.rejected?.report_saved !== true || uploadField.rejected?.link_created !== false) issues.push('a rejected link must never fail the upload');
  const receipt = uploadField.receipt ?? {};
  if (receipt.path !== 'data.farmer_link' || receipt.stored_with_report !== true || !same(receipt.statuses, ['linked', 'rejected', 'not_requested'])) issues.push('upload receipt');
  for (const status of receipt.statuses ?? []) {
    if (!sources.reportModel.includes(`'${status}'`)) issues.push(`receipt status ${status} is not declared by Report`);
  }
  if (!sources.replay.includes('farmer_link') || !String(uploadField.replay).includes('original receipt')) issues.push('replay must carry the stored receipt');
  if (!sources.model.includes("METHOD_INSPECTOR_CONFIRMED = 'inspector_confirmed'") || uploadField.link_method !== 'inspector_confirmed') issues.push('link method');
  const capability = inspector.farmer_capability ?? {};
  if (capability.detect !== `user.capabilities includes ${farmer.ability}` || capability.present_only_when_switch_on !== true) issues.push('capability detection');

  if (issues.length > 0) {
    throw new Error(`farmer-case-link-v1 is invalid: ${issues.join('; ')}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  validateFarmerCaseLinkArtifact(readArtifact());
  console.log('farmer-case-link-v1 artifact is valid.');
}
