import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readArtifact, validateMobilePushArtifact } from './validate-mobile-push-v1.mjs';

test('approved push artifact validates against the API sources', () => validateMobilePushArtifact(readArtifact()));

for (const [name, change] of [
  ['an echoed token', (c) => { c.devices.put.response.echoes_token = true; }],
  ['a token key in the response', (c) => { c.devices.put.response.data_keys.push('expo_push_token'); }],
  ['a non-idempotent DELETE', (c) => { c.devices.delete.idempotent = false; }],
  ['an unknown category', (c) => { c.preferences.categories.push('gossip'); }],
  ['a channel id that is not a category', (c) => { c.push.android_channel_ids.push('extra'); }],
  ['an unknown push event', (c) => { c.push.push_events.push('nonexistent_event'); }],
  ['office push on by default', (c) => { c.preferences.defaults.office.update = true; }],
  ['changed quiet hours', (c) => { c.preferences.defaults.quiet_hours.start = '22:00'; }],
  ['a private key in the push data', (c) => { c.push.data.keys.single.push('farmer_name'); }],
  ['another ability', (c) => { c.ability = 'device:read'; }],
]) {
  test(`rejects ${name}`, () => {
    const contract = readArtifact();
    change(contract);
    assert.throws(() => validateMobilePushArtifact(contract));
  });
}
