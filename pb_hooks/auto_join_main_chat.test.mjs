import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('./auto_join_main_chat.pb.js', import.meta.url), 'utf8');

function runHook(existing = [], fail = false) {
  let handler;
  const saved = [];
  let continued = false;
  class Record {
    constructor() { this.values = {}; }
    set(key, value) { this.values[key] = value; }
  }
  vm.runInNewContext(source, {
    onRecordAfterCreateSuccess: (fn, collection) => { assert.equal(collection, 'users'); handler = fn; },
    Record,
    console: { log() {} },
  });
  handler({
    record: { id: 'new-user' },
    app: {
      findRecordById: () => { if (fail) throw new Error('missing group'); return { id: '1i0v9d8jawby25l' }; },
      findRecordsByFilter: () => existing,
      findCollectionByNameOrId: () => ({}),
      save: record => saved.push(record.values),
    },
    next: () => { continued = true; },
  });
  return { saved, continued };
}

test('new users are approved members of the main chat', () => {
  const { saved, continued } = runHook();
  assert.deepEqual(saved, [{ group_id: '1i0v9d8jawby25l', user_id: 'new-user', status: 'approved' }]);
  assert.equal(continued, true);
});

test('existing memberships are not duplicated', () => {
  assert.equal(runHook([{}]).saved.length, 0);
});

test('membership errors do not block signup', () => {
  assert.equal(runHook([], true).continued, true);
});
