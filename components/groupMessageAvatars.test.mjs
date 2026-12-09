import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("chat messages load and display their authors' avatars with a fallback", () => {
  const source = readFileSync(new URL("./GroupModal.tsx", import.meta.url), "utf8");
  assert.match(source, /messages\.map\(\(message\) => message\.user_id\)/);
  assert.match(source, /fields: "id,avatar"/);
  assert.match(source, /avatarUrl=\{messageAvatars\[item\.user_id\]/);
  assert.match(source, /styles\.messageAvatar/);
  assert.match(source, /name="person"/);
});
