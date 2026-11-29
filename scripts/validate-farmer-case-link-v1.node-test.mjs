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
  ['an edited notice', (c) => { c.farmer.notice.tl = `${c.farmer.notice.tl} Dagdag.`; }],
]) {
  test(`rejects ${name}`, () => {
    const contract = readArtifact();
    change(contract);
    assert.throws(() => validateFarmerCaseLinkArtifact(contract));
  });
}
