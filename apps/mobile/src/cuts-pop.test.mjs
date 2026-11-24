// The "pop" (Ürün pop) editorial cut: the cut-out pops on a flat ground of the film's palette (LOOK-V2 13).
import assert from "node:assert/strict";
import test from "node:test";
import { buildEditorialSpec as buildRawSpec, cutShotScenes } from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import { assertLadder, assertLookTexts, assertOnePhotoFilm, onePhoto } from "./test-support/look-v2.mjs";
import { POP_CUT } from "./recipes/cuts/pop.ts";
import { specProblems } from "./product-templates.ts";

const AI = ["ai-context.jpg", "ai-hand.jpg", "ai-macro.jpg"];
const photos = (n) => Array.from({ length: n }, (_, i) => `photo-${i}.jpg`);
const RATIOS = ["9:16", "4:5", "1:1"];
const BASE = {
  ai: AI, photos: photos(2), cutouts: [], name: "Lavanta Yağı", price: "349 TL",
  palette: "ivory", music: null, watermark: false, quality: "1080p",
};
const build = (over = {}) => buildEditorialSpec({ ...BASE, ...over }, POP_CUT);
/** The cut's own eight shots as scenes (LOOK V2 lays the hook, the price scene and the end card over them). */
const shots = (over = {}) => cutShotScenes({ ...BASE, ...over }, POP_CUT);
const AI_SETS = [["3", AI], ["1", [AI[0], null, null]], ["0", [null, null, null]]];

for (const [label, ai] of AI_SETS)
  for (const n of [1, 2, 4, 8])
    for (const ratio of RATIOS)
      for (const cut of [null, "cutout.png"])
        test(`pop x ${label} AI x ${n} photo(s) x ${ratio} x ${cut ? "cutout" : "no cutout"}`, () => {
          const input = { ai, photos: photos(n), ratio, cutouts: cut ? [cut] : [] };
          const built = build(input);
          assert.deepEqual(specProblems(built), []);
          assert.equal(built.duration, 10);
          assert.ok(built.scenes.length <= 8);
          assert.ok(new Set(built.scenes.map((s) => s.image)).size <= 16);
          const half = 30 / POP_CUT.bpm;
          for (const s of built.scenes) {
            const q = s.start / half;
            assert.ok(Math.abs(q - Math.round(q)) < 1e-6, `${s.start} off grid`);
          }
          // One or two sources: pop's one-photo film (the stage film with a cut-out, the frame kit without).
          if (onePhoto({ ...BASE, ...input }, POP_CUT))
            return assertOnePhotoFilm(built, { ...BASE, ...input }, POP_CUT, { name: "Lavanta Yağı", price: "349 TL" }, 6, ratio);
          // The cut-out stands on its grounds with a soft contact shadow.
          if (cut) assert.deepEqual([built.shadow, built.shadowStyle], [true, "contact"]);
          const spec = { scenes: shots(input) };
          assert.equal(spec.scenes.length, 8);
          // Cut-out pop over a photo background, or a plain photo shot.
          const pop = spec.scenes[1];
          if (cut) {
            assert.equal(pop.mode, "cutout");
            assert.equal(pop.image, cut);
            assert.equal(pop.background.image, ai[0] ?? pop.background.image);
            assert.equal(pop.background.shade, 0);
            assert.equal(pop.keys.length, 3);
            assert.equal(pop.keys[0].opacity, 0);
            assert.ok(pop.keys.every((k) => k.scale <= 1.5));
            assert.ok(pop.keys[1].scale > pop.keys[0].scale * 5, "small to big");
            // It stays: on a flat ground a product that flies off leaves an empty frame.
            assert.ok(pop.keys.at(-1).opacity === 1 && pop.keys.at(-1).scale >= pop.keys[1].scale, "stays");
            // In the film the hook already pops the cut-out on its ground: the pictures take this slot, as hard
            // cuts (9 of the film's 10 s were the cut-out on a flat ground, one of six pictures shown).
            const slot = built.scenes.filter((s) => s.start >= 1.5 - 1e-6 && s.start < 3 - 1e-6);
            assert.ok(slot.length >= 1 && slot.every((s) => s.mode === "photo" && s.transition.kind === "cut"), "pictures in the pop's slot");
            assert.ok(slot.every((s) => [...ai, ...input.photos].includes(s.image)));
            assert.equal(built.scenes[0].mode, "cutout");
          } else assert.equal(pop.mode, "photo");
          // Transitions as authored.
          assert.deepEqual(
            spec.scenes.map((s) => s.transition.kind),
            ["cut", "cut", "whip", "blur", "cut", "whip", "zoom", "blur"],
          );
          // LOOK V2: the name on frame 0, the hero price, the end card; no strobe, no inset, no leaks.
          assertLadder(built, POP_CUT, { name: "Lavanta Yağı", price: "349 TL" }, 6, ratio);
          assert.equal(built.insets, undefined);
          assert.equal(built.leaks, undefined);
          // Bright, airy grade.
          // Without stage scenes the grade is the cut's own; with them it lifts no blacks (the grounds stay true).
          if (cut) assert.deepEqual([built.grade.contrast, built.grade.fade], [0, 0]);
          else assert.ok(built.grade.contrast < 0 && built.grade.fade >= 0.2);
        });

test("pop: backdrop is the context AI shot, shot 1 and 2 differ", () => {
  const spec = { scenes: shots({ cutouts: ["cutout.png"] }) };
  assert.equal(spec.scenes[1].background.image, AI[0]);
  assert.equal(spec.scenes[0].image, AI[1]);
});

test("pop: long Turkish name keeps the price and fits", () => {
  const name = "Organik soğuk sıkım lavanta yağı, cam damlalıklı şişe 50 ml";
  for (const ratio of RATIOS) {
    const spec = build({ name, ratio });
    assert.deepEqual(specProblems(spec), []);
    assertLookTexts(spec, ratio);
    assert.ok(spec.texts.some((t) => t.text === "349 TL"));
  }
});

test("pop: no name and no price = no text", () => {
  assert.equal(build({ name: "", price: "" }).texts.length, 0);
});
