import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readArtifact, validateFarmerCaseLinkArtifact } from './validate-farmer-case-link-v1.mjs';

test('approved farmer link artifact validates against the API sources', () => validateFarmerCaseLinkArtifact(readArtifact()));

for (const [name, change] of [
  ['an auto link', (c) => { c.rules.auto_link = true; }],
  ['a bulk link', (c) => { c.rules.bulk_link = true; }],
  ['a farmer self-unlink', (c) => { c.rules.farmer_self_unlink = true; }],
  ['a catch-up on link', (c) => { c.rules.catch_up_on_link = true; }],
  ['a non-idempotent unlink', (c) => { c.endpoints.unlink.idempotent = false; }],
  ['a longer unlink reason', (c) => { c.endpoints.unlink.request.reason.max_length = 500; }],
  ['more than five suggestions', (c) => { c.endpoints.suggestions.max_results = 10; }],
  ['an unmasked email in the farmer fields', (c) => { c.farmer_fields.push('email'); }],
  ['an event outside the allow-list', (c) => { c.farmer.event_types.push('details_requested'); }],
  ['an English default language', (c) => { c.farmer.default_language = 'en'; }],
  ['a route that does not exist', (c) => { c.endpoints.link.path = '/api/v1/reports/{report}/owners'; }],
  ['a lookup that returns more than twenty', (c) => { c.inspector.lookup.max_results = 50; }],
  ['a lookup with a shorter minimum', (c) => { c.inspector.lookup.request.q.min_length_after_trim = 1; }],
  ['a lookup that returns an email', (c) => { c.inspector.lookup.item_fields.push('email'); }],
  ['a lookup with a different throttle', (c) => { c.inspector.lookup.throttle_per_minute = 300; }],
  ['a required upload field', (c) => { c.inspector.upload_field.required = true; }],
  ['a rejected link that fails the upload', (c) => { c.inspector.upload_field.rejected.report_saved = false; }],
  ['a different warning code', (c) => { c.inspector.upload_field.rejected.warning_code = 'LINK_FAILED'; }],
  ['another capability name', (c) => { c.inspector.farmer_capability.detect = 'user.capabilities includes farmer:alerts'; }],
  ['a receipt that is not stored with the report', (c) => { c.inspector.upload_field.receipt.stored_with_report = false; }],
  ['a receipt status the model does not declare', (c) => { c.inspector.upload_field.receipt.statuses = ['linked', 'rejected', 'maybe']; }],
  ['a replay that does not carry the receipt', (c) => { c.inspector.upload_field.replay = 'returns the original report'; }],
  ['an edited notice', (c) => { c.farmer.notice.tl = `${c.farmer.notice.tl} Dagdag.`; }],
]) {
  test(`rejects ${name}`, () => {
    const contract = readArtifact();
    change(contract);
    assert.throws(() => validateFarmerCaseLinkArtifact(contract));
  });
}
