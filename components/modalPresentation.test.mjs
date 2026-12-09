import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const projectRoot = new URL("../", import.meta.url);
const modalFiles = ["app", "components"].flatMap((directory) => {
  const walk = (path) => readdirSync(new URL(path, projectRoot), { withFileTypes: true }).flatMap((entry) => {
    const childPath = join(path, entry.name);
    if (entry.isDirectory()) return walk(childPath);
    return childPath.endsWith(".tsx") ? [childPath] : [];
  });
  return walk(directory);
});

function findModalTags(source) {
  const tags = [];
  let searchFrom = 0;

  while (true) {
    const start = source.indexOf("<Modal", searchFrom);
    if (start < 0) return tags;

    let braceDepth = 0;
    let quote = null;
    let escaped = false;
    for (let index = start + 6; index < source.length; index += 1) {
      const character = source[index];
      if (quote) {
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === quote) quote = null;
      } else if (character === '"' || character === "'" || character === "`") {
        quote = character;
      } else if (character === "{") {
        braceDepth += 1;
      } else if (character === "}") {
        braceDepth -= 1;
      } else if (character === ">" && braceDepth === 0) {
        tags.push(source.slice(start, index + 1));
        searchFrom = index + 1;
        break;
      }
    }
    if (searchFrom === start) return tags;
  }
}

test("transparent modals explicitly present over the current screen", () => {
  for (const file of modalFiles) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    const modalTags = findModalTags(source);

    for (const modalTag of modalTags.filter((tag) => /\btransparent(?:\s|$)/.test(tag))) {
      assert.match(
        modalTag,
        /presentationStyle=["']overFullScreen["']/,
        `${file} has a transparent modal without overFullScreen presentation`,
      );
    }
  }
});
