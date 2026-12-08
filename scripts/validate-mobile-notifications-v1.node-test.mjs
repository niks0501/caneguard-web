import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assertSelectionBoundMatchesController,
  validateMobileNotificationsArtifact,
} from './validate-mobile-notifications-v1.mjs';

const controllerSource = `
    /** Unread items plus this many days of history are served. */
    public const FEED_WINDOW_DAYS = 60;

    /** Hard ceiling on rows in one feed window, newest first. */
    public const FEED_MAX_ROWS = 500;
`;

const valid = {
  $id: 'https://example.test/mobile-notifications-v1.json',
  artifact_format: 'caneguard-json-contract',
  contract: 'mobile-notifications-v1',
  version: 1,
  wire: {
    method: 'GET',
    path: '/api/v1/mobile/notifications',
    content_type: 'application/json',
    undeclared_fields: 'ignored',
  },
  envelope: {
    required_keys: ['data', 'links', 'meta', 'sync'],
    data_key: 'data',
    next_link: 'links.next',
    checkpoint: 'sync.before',
    sync: {
      required_keys: ['before', 'version', 'total', 'truncated', 'unchanged'],
      optional_keys: ['mode'],
      mode: { enum: ['unchanged', 'partial', 'full_snapshot'] },
      version: { unchanged_request: 'since', continuation_request: 'sync_version' },
    },
    selection: {
      anchor: 'sync.before',
      unread: 'always included',
      read_history_days: 60,
      max_rows: 500,
      cap_order: 'created_at descending, id descending',
      archived: 'excluded',
    },
  },
  fields: {
    id: { type: 'uuid', required: true, nullable: false },
    event_type: { type: 'string', required: true, nullable: false },
    title: { type: 'string', required: true, nullable: false },
    message: { type: 'string', required: true, nullable: false },
    case: {
      type: 'object',
      required: true,
      nullable: false,
      required_keys: ['uuid', 'reference_code'],
      properties: {},
    },
    assignment_uuid: { type: 'uuid', required: true, nullable: true },
    content: { type: 'string', required: true, nullable: true },
    advisory: {
      type: 'object',
      required: true,
      nullable: true,
      required_keys: ['uuid', 'code', 'title', 'content', 'status', 'selected_at'],
      properties: {},
    },
    is_read: { type: 'boolean', required: true, nullable: false },
    read_at: { type: 'date-time', required: true, nullable: true },
    created_at: { type: 'date-time', required: true, nullable: true },
    category: { type: 'string', required: false, nullable: false },
    priority: { type: 'string', required: false, nullable: false },
    title_key: { type: 'string', required: false, nullable: false },
    params: { type: 'object', required: false, nullable: false },
    actions: {
      type: 'array',
      required: false,
      nullable: false,
      unknown_ids: 'Clients must ignore an actions[].id they do not recognise.',
      items: {
        properties: { target: { properties: { type: { enum: ['assignment', 'case', 'report', 'inquiry'] } } } },
      },
    },
    group_key: { type: 'string', required: false, nullable: false },
    archived_at: { type: 'date-time', required: false, nullable: true },
  },
  versioning: {},
};

test('accepts the notification artifact shape', () => {
  assert.equal(validateMobileNotificationsArtifact(valid), valid);
});

test('rejects a notification artifact with an unsafe envelope checkpoint', () => {
  assert.throws(
    () => validateMobileNotificationsArtifact({
      ...valid,
      envelope: { ...valid.envelope, checkpoint: 'meta.sync_before' },
    }),
    (error) =>
      error instanceof Error &&
      Array.isArray(error.issues) &&
      error.issues.includes('envelope.checkpoint must be sync.before'),
  );
});

test('accepts a selection bound that matches the controller constants', () => {
  assert.equal(
    assertSelectionBoundMatchesController(valid, controllerSource),
    undefined,
  );
});

test('rejects a selection bound that drifted from the controller constants', () => {
  assert.throws(
    () => assertSelectionBoundMatchesController(
      {
        ...valid,
        envelope: {
          ...valid.envelope,
          selection: { ...valid.envelope.selection, read_history_days: 90, max_rows: 1000 },
        },
      },
      controllerSource,
    ),
    (error) =>
      error instanceof Error &&
      Array.isArray(error.issues) &&
      error.issues.includes('envelope.selection.read_history_days is 90 but FEED_WINDOW_DAYS is 60') &&
      error.issues.includes('envelope.selection.max_rows is 1000 but FEED_MAX_ROWS is 500'),
  );
});

test('rejects a selection bound when the controller declares no window constants', () => {
  assert.throws(
    () => assertSelectionBoundMatchesController(valid, '<?php final class Unrelated {}'),
    (error) =>
      error instanceof Error &&
      Array.isArray(error.issues) &&
      error.issues.includes('does not declare const FEED_WINDOW_DAYS') &&
      error.issues.includes('does not declare const FEED_MAX_ROWS'),
  );
});

test('rejects a notification artifact without an envelope selection bound', () => {
  const envelope = { ...valid.envelope };
  delete envelope.selection;
  assert.throws(
    () => validateMobileNotificationsArtifact({ ...valid, envelope }),
    (error) =>
      error instanceof Error &&
      Array.isArray(error.issues) &&
      error.issues.includes('envelope.selection must be an object'),
  );
});

// Proves: a notification artifact that drops a declared sync stamp key is rejected.
test('rejects a notification artifact missing a declared sync stamp key', () => {
  assert.throws(
    () => validateMobileNotificationsArtifact({
      ...valid,
      envelope: { ...valid.envelope, sync: { ...valid.envelope.sync, required_keys: ['before'] } },
    }),
    (error) => error.issues.some((issue) => issue.startsWith('envelope.sync.required_keys')),
  );
});

test('rejects an additive notification field declared as required', () => {
  assert.throws(
    () => validateMobileNotificationsArtifact({
      ...valid,
      fields: { ...valid.fields, category: { ...valid.fields.category, required: true } },
    }),
    (error) => error.issues.includes('field category.required must be false (additive optional field)'),
  );
});

test('rejects an actions field that does not tell clients to ignore unknown ids', () => {
  assert.throws(
    () => validateMobileNotificationsArtifact({
      ...valid,
      fields: { ...valid.fields, actions: { ...valid.fields.actions, unknown_ids: 'n/a' } },
    }),
    (error) => error.issues.includes('field actions.unknown_ids must tell clients to ignore unrecognised action ids'),
  );
});

// Reviewer request: the inquiry action target is part of the reply notification contract.
for (const types of [['assignment', 'case', 'report'], ['assignment', 'case', 'report', 'inquiry', 'unknown']]) {
  test(`rejects incorrect action target types: ${types.join(', ')}`, () => {
    const actions = structuredClone(valid.fields.actions);
    actions.items.properties.target.properties.type.enum = types;
    assert.throws(
      () => validateMobileNotificationsArtifact({ ...valid, fields: { ...valid.fields, actions } }),
      (error) => error.issues.some((issue) => issue.startsWith('field actions target type must enumerate ')),
    );
  });
}

test('rejects a selection bound that stops excluding archived items', () => {
  assert.throws(
    () => validateMobileNotificationsArtifact({
      ...valid,
      envelope: { ...valid.envelope, selection: { ...valid.envelope.selection, archived: 'included' } },
    }),
    (error) => error.issues.includes('envelope.selection.archived must be excluded'),
  );
});
