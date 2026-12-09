import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("./journal.tsx", import.meta.url), "utf8");

test("journal uses saved catches and the existing species catalogue", () => {
  assert.match(source, /getCatches\(\)/);
  assert.match(source, /parsePhotoCatches/);
  assert.match(source, /getSpeciesOptions/);
  assert.match(source, /freshwater/);
  assert.match(source, /saltwater/);
});

test("journal has accessible chapters and motion-aware page transitions", () => {
  assert.match(source, /useReducedMotion/);
  assert.match(source, /FadeInRight/);
  assert.match(source, /accessibilityRole="button"/);
  assert.match(source, /BackHandler/);
});

test("journal index includes uncaught species in alphabetical order with silhouettes", () => {
  assert.match(source, /speciesPhotos/);
  assert.match(source, /options\.filter\([\s\S]*?catches: \[\]/);
  assert.match(source, /localeCompare\(b\.label/);
  assert.match(source, /tintColor/);
  assert.match(source, /onPress=\{\(\) => setSelected\(group\.id\)\}/);
  assert.match(source, /Date\.parse\(b\.date\).*Date\.parse\(a\.date\)/);
});

test("journal species appear in three-column rows", () => {
  assert.match(source, /styles\.speciesGrid/);
  assert.match(source, /speciesRow: \{[^}]*width: "33\.333%"/);
});

test("journal shows each species catch count in a compact box below its name", () => {
  assert.match(source, /speciesCatchCount/);
  assert.match(source, /!!group\.catches\.length && <Text style=\{styles\.speciesCatchCount\}/);
  assert.doesNotMatch(source, /speciesCount: \{[^}]*borderRadius: 11/);
});

test("dangerous species show their safety warning inline in the species page", () => {
  assert.match(source, /getJournalWarning/);
  assert.match(source, /name="warning"/);
  assert.match(source, /selectedSpeciesWarning/);
  assert.match(source, /style=\{styles\.warningBox\}/);
  assert.match(source, /<Text style=\{styles\.warningText\}>\{selectedSpeciesWarning\}<\/Text>/);
  assert.doesNotMatch(source, /showSpeciesWarning/);
  assert.doesNotMatch(source, /Warning: \$\{group\.label\}/);
});

test("journal caught-only filter excludes uncaught species", () => {
  assert.match(source, /caughtOnly/);
  assert.match(source, /visibleGroups/);
  assert.match(source, /Только пойманные|Caught only/);
});

test("journal can sort species by most catches first", () => {
  assert.match(source, /const \[sortByCatchCount, setSortByCatchCount\] = useState\(false\)/);
  assert.match(source, /sortByCatchCount\s*\?\s*b\.catches\.length - a\.catches\.length/);
  assert.match(source, /Most caught|Чаще всего пойманы/);
});

test("journal lets users search species by common or scientific name", () => {
  assert.match(source, /speciesSearch/);
  assert.match(source, /speciesSearchInput/);
  assert.match(source, /group\.scientificName\.toLowerCase\(\)\.includes/);
  assert.match(source, /group\.label\.toLowerCase\(\)\.includes/);
});

test("journal catch records open the catch detail modal", () => {
  assert.match(source, /CatchDetailModal/);
  assert.match(source, /toCatchDetail/);
  assert.match(source, /openDetail\(item\)/);
  assert.match(source, /catch=\{detailCatch\}/);
  assert.match(source, /onClose=\{closeDetail\}/);
});

test("journal supplies the full catch data to the detail modal", () => {
  assert.match(source, /imageUrl: imageUri\(item\)/);
  assert.match(source, /item\.imageUrl \?\? item\.pbImageUrl \?\? item\.image_uri \?\? item\.image/);
  assert.match(source, /extraPhotos: item\.extraPhotos/);
  assert.match(source, /waterBodyId: item\.water_body_id \?\? item\.waterBodyId/);
  assert.match(source, /isPublic: item\.is_public \?\? item\.isPublic/);
});

test("journal index does not render a top divider", () => {
  assert.doesNotMatch(source, /\) : \(\s*<>\s*<View style=\{styles\.rule\}/);
});

test("caught-species page shows its fish artwork beneath the species name", () => {
  assert.match(source, /selectedSpeciesArt/);
  assert.match(source, /source=\{selectedSpeciesArt\}/);
  assert.match(source, /style=\{styles\.selectedSpeciesArt\}/);
});

test("uncaught species can open their full-color species detail", () => {
  assert.match(source, /accessibilityHint=\{caught \? undefined/);
  assert.doesNotMatch(source, /disabled=\{!group\.catches\.length\}/);
  assert.match(source, /!selectedGroup\.catches\.length/);
});

test("species detail renders its journal reference blurb", () => {
  assert.match(source, /getJournalDescription/);
  assert.match(source, /selectedSpeciesDescription/);
  assert.match(source, /WHERE TO FIND IT · DIET · HOW TO FISH/);
});

test("species detail does not render a geographic range map", () => {
  assert.doesNotMatch(source, /SpeciesRangeMap/);
});

test("species detail displays a typical adult length", () => {
  assert.match(source, /getTypicalAdultSizeCm/);
  assert.match(source, /Length: \$\{selectedSpeciesSize\} cm/);
  assert.match(source, /styles\.fishstats/);
});

test("species detail displays a typical adult weight", () => {
  assert.match(source, /getTypicalAdultWeightKg/);
  assert.match(source, /Weight: \$\{selectedSpeciesWeight\} kg/);
});

test("species detail ranks the lures recorded on its catches", () => {
  assert.match(source, /getGearOptions/);
  assert.match(source, /category === "lure"/);
  assert.match(source, /topLures/);
  assert.match(source, /TOP LURES|ЛУЧШИЕ ПРИМАНКИ/);
  assert.match(source, /topLure\.count/);
});
