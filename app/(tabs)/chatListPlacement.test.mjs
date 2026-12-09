import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('chat creation controls appear in the chat list footer', () => {
  const source = readFileSync(new URL('./social.tsx', import.meta.url), 'utf8');
  const chatList = source.slice(source.indexOf('{/* Group chats */}'), source.indexOf('{/* User profile modal */}'));
  assert.match(chatList, /ListFooterComponent=\{[\s\S]*?createGroupVisible/);
  assert.doesNotMatch(chatList, /ListHeaderComponent=/);
});

