import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("./journaldesc.tsx", import.meta.url), "utf8");
const warningsSource = source.slice(source.indexOf("const journalWarnings"), source.indexOf("const typicalAdultSizeCm"));

test("journal descriptions cover every journal species", () => {
  const speciesSource = readFileSync(new URL("../lib/species.ts", import.meta.url), "utf8");
  const ids = [...speciesSource.matchAll(/id: "([^"]+)"/g)].map((match) => match[1]).filter((id) => !["spongebob", "patrick"].includes(id));
  for (const id of ids) assert.match(source, new RegExp(`\\b${id}:`));
});

test("each description includes English and Russian fishing guidance", () => {
  assert.match(source, /type JournalDescription = \{ en: string; ru: string \}/);
  assert.match(source, /getJournalDescription/);
});

test("venom and toxin warnings are available in both languages for relevant species", () => {
  assert.match(warningsSource, /scorpionfish: \{[\s\S]*?en: .*spines carry venom[\s\S]*?ru: .*содержат яд/);
  assert.match(warningsSource, /northern_puffer: \{[\s\S]*?en: .*toxin[\s\S]*?ru: .*токсин/);
  assert.match(warningsSource, /murena: \{[\s\S]*?en: .*not generally venomous[\s\S]*?ru: .*обычно не ядовиты/);
  assert.match(warningsSource, /channel_catfish: \{[\s\S]*?en: .*spines[\s\S]*?ru: .*шипы/);
  assert.match(warningsSource, /som: \{[\s\S]*?en: .*spines[\s\S]*?ru: .*шипы/);
  assert.match(warningsSource, /dogfish: \{[\s\S]*?en: .*venom[\s\S]*?ru: .*яд/);
  assert.match(warningsSource, /bull_shark: \{[\s\S]*?en: .*serious injury[\s\S]*?ru: .*серьёзн/);
  assert.match(warningsSource, /atlantic_wolffish: \{[\s\S]*?en: .*bite[\s\S]*?ru: .*укус/);
  assert.match(source, /getJournalWarning/);
});

test("journal descriptions omit regulatory reminders", () => {
  assert.doesNotMatch(source, /where legal|where permitted|regulations allow|разрешено|правилами|местные правила/i);
});

test("typical adult size covers every journal species", () => {
  assert.match(source, /const typicalAdultSizeCm/);
  assert.match(source, /getTypicalAdultSizeCm/);
  const speciesSource = readFileSync(new URL("../lib/species.ts", import.meta.url), "utf8");
  const ids = [...speciesSource.matchAll(/id: "([^"]+)"/g)].map((match) => match[1]).filter((id) => !["spongebob", "patrick"].includes(id));
  for (const id of ids) assert.match(source, new RegExp(`\\b${id}: "\\d+–\\d+"`));
});

test("typical adult weight covers every journal species", () => {
  assert.match(source, /const typicalAdultWeightKg/);
  assert.match(source, /getTypicalAdultWeightKg/);
  const speciesSource = readFileSync(new URL("../lib/species.ts", import.meta.url), "utf8");
  const ids = [...speciesSource.matchAll(/id: "([^"]+)"/g)].map((match) => match[1]).filter((id) => !["spongebob", "patrick"].includes(id));
  for (const id of ids) assert.match(source, new RegExp(`\\b${id}: "[\\d.]+–[\\d.]+"`));
});
