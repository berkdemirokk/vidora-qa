// WP7/WP9 rules: loop times, centred cards, play places, missing photos.
import assert from "node:assert/strict";
import test from "node:test";
import {
  CHOOSER_CUTS,
  chooserCuts,
  LOOP_FPS,
  LOOP_SECONDS,
  centredCards,
  createSlots,
  loopFrame,
  loopTimes,
  moodWords,
  photosMissing,
} from "./cut-ux.ts";
import { EDITORIAL_CUTS, cutById, cutDuration } from "./recipes/editorial.ts";

test("the chooser offers three real cuts", () => {
  assert.equal(CHOOSER_CUTS.length, 3);
  for (const id of CHOOSER_CUTS) assert.equal(cutById(id).id, id);
});

test("chooser keeps the first three and exposes only compatible, offline cuts", () => {
  for (const photos of [["a"], ["a", "a"], ["a", "b"], ["a", "b", "c"]]) {
    const choices = chooserCuts(photos, EDITORIAL_CUTS);
    assert.deepEqual(choices.slice(0, 3).map(c => c.id), CHOOSER_CUTS);
    assert.ok(choices.length > 3);
    assert.equal(new Set(choices).size, choices.length);
    assert.equal(choices.some(c => c.shots.some(s => s.layout === "grid")), new Set(photos).size >= 3);
    assert.equal(choices.some(c => c.shots.some(s => s.layout === "split")), new Set(photos).size >= 2);
    assert.ok(choices.every(c => !c.inset));
  }
});

test("loopTimes: 3 s at 8 fps inside the cut, around the poster moment", () => {
  for (const cut of EDITORIAL_CUTS) {
    const times = loopTimes(cut.poster, cutDuration(cut));
    assert.equal(times.length, LOOP_SECONDS * LOOP_FPS, cut.id);
    assert.ok(times[0] >= 0 && times.at(-1) < cutDuration(cut), cut.id);
    for (let i = 1; i < times.length; i++) assert.ok(times[i] > times[i - 1]);
  }
  assert.equal(loopTimes(0.2, 10)[0], 0);
  assert.ok(loopTimes(9.9, 10).at(-1) < 10);
  assert.equal(loopTimes(1, 1.5).length, 12);
  assert.deepEqual(loopTimes(1, 0), []);
});

test("loopFrame wraps and never leaves the strip", () => {
  assert.equal(loopFrame(0, 24), 0);
  assert.equal(loopFrame(1000 / LOOP_FPS, 24), 1);
  assert.equal(loopFrame(3000, 24), 0);
  assert.equal(loopFrame(5000, 1), 0);
  assert.equal(loopFrame(-5, 24), 0);
});

test("centredCards: the two cards nearest the middle", () => {
  // 390 wide, 132 cards, gap 12, gutter 16: at rest cards 1 and 0.
  assert.deepEqual(centredCards(0, 390, 132, 12, 16, 16), [1, 0]);
  const far = centredCards(600, 390, 132, 12, 16, 16);
  assert.equal(far.length, 2);
  assert.ok(far.every((i) => i >= 3 && i <= 6));
  assert.deepEqual(centredCards(0, 390, 132, 12, 16, 1), [0]);
  assert.deepEqual(centredCards(0, 390, 132, 12, 16, 5, 0), []);
});

test("createSlots hands out at most max places and takes them back", () => {
  const slots = createSlots(2);
  assert.ok(slots.claim("a") && slots.claim("b"));
  assert.equal(slots.claim("c"), false);
  assert.ok(slots.claim("a"), "holder asks again");
  slots.release("a");
  assert.ok(slots.claim("c"));
  assert.equal(slots.size(), 2);
});

test("moodWords gives an everyday word per cut", () => {
  assert.equal(moodWords("sakin-luks", 100).tr, "Sakin");
  assert.equal(moodWords("ritim", 120).en, "Lively");
  assert.equal(moodWords("signature", 110).tr, "Dengeli");
});

test("photosMissing", () => {
  assert.equal(photosMissing(2, 1), 1);
  assert.equal(photosMissing(2, 3), 0);
});

// Wiring pins (source text): the ids the simulator flow taps.
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("cut sheet and chooser carry the agreed test ids", () => {
  const sheet = read("./studio/cut-sheet.tsx");
  for (const id of ["cut-sheet", "cut-sheet-use", "cut-sheet-close", "chooser", "chooser-close"])
    assert.match(sheet, new RegExp(`"${id}"`), id);
  assert.match(sheet, /"chooser-" \+ id/);
  assert.match(sheet, /"gallery-sample-editorial" \+ cutSuffix/);
});

test("Home: card opens the sheet, front door opens the chooser, no alert for missing photos", () => {
  const home = read("../app/(tabs)/(studio)/index.tsx");
  assert.match(home, /onPickEditorial = useCallback\(\(cut: string\) => setSheetCut\(cut\)/);
  assert.match(home, /if \(!cut && !season\) setChooser\(photos\)/);
  assert.match(home, /testID="missing-photos-add"/);
  assert.match(home, /testID="shelf-classic"/);
  assert.doesNotMatch(home, /Alert\.alert/);
  assert.doesNotMatch(home, /Video için Vidora Pro gerekir/);
  // "Örnekle dene": one in the hero, none on the Editoryal cards.
  const card = read("./studio/template-gallery.tsx").split("const EditorialCardView")[1].split("function EditorialShelf")[0];
  assert.doesNotMatch(card, /"Örnekle dene"/);
});

test("editor cut tiles are 96 pt and the selected one plays", () => {
  const panel = read("./studio/editorial-panel.tsx");
  assert.match(panel, /const THUMB = 96/);
  assert.match(panel, /playing=\{selected\}/);
});

test("the text fields clear while editing", () => {
  const panels = read("./studio/panels.tsx");
  assert.equal((panels.match(/clearButtonMode="while-editing"/g) ?? []).length, 4);
});

test("chooser adapts page geometry and preserves every compatible choice", async () => {
  const { chooserPageLayout } = await import("./cut-ux.ts");
  const cuts = chooserCuts(["a","b","c"], EDITORIAL_CUTS);
  for (const [width,height,fontScale,columns] of [[390,844,1,3],[320,568,1,2],[390,844,2,1]]) {
    const shown = [];
    for (let page=0;page<Math.ceil(cuts.length/columns);page++) {
      const l = chooserPageLayout(width,height,fontScale,20,8,cuts.length,page);
      assert.equal(l.columns,columns);
      assert.ok(l.tile*columns+8*(columns-1)<=width-40);
      assert.ok(l.poster<=l.tile);
      assert.ok(l.poster*16/9<=height*.33);
      shown.push(...cuts.slice(l.start,l.end));
    }
    assert.deepEqual(shown,cuts);
    assert.equal(chooserPageLayout(width,height,fontScale,20,8,cuts.length,999).end,cuts.length);
  }
});
