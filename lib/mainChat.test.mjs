import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pinMainChat, MAIN_CHAT_ID } from './mainChat.ts';

test('pins main chat while preserving the order of other chats', () => {
  const other = { id: 'other' };
  const main = { id: MAIN_CHAT_ID };
  const another = { id: 'another' };
  assert.deepEqual(pinMainChat([other, main, another]), [main, other, another]);
});

test('leaves lists without the main chat unchanged', () => {
  assert.deepEqual(pinMainChat([{ id: 'other' }]), [{ id: 'other' }]);
});
