import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("./1794782200_make_private_catches_owner_only.js", import.meta.url), "utf8");

test("private catches can only be listed or viewed by their owner", () => {
  assert.equal((source.match(/catches\.listRule = publicOrOwner/g) ?? []).length, 1);
  assert.equal((source.match(/catches\.viewRule = publicOrOwner/g) ?? []).length, 1);
  assert.match(source, /is_public = true \|\| user_id = @request\.auth\.id/);
});
