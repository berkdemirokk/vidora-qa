// Kutu (unboxing) cut: recipes/cuts/kutu.ts built through buildEditorialSpec.
import assert from "node:assert/strict";
import test from "node:test";
import { buildEditorialSpec as buildRawSpec, cutShotScenes, cutDuration } from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import { assertLadder, assertLookTexts, assertOnePhotoFilm, onePhoto } from "./test-support/look-v2.mjs";
import { KUTU_CUT } from "./recipes/cuts/kutu.ts";
import { specProblems } from "./product-templates.ts";

const AI = ["ai-context.jpg", "ai-hand.jpg", "ai-macro.jpg"];
const photos = (n) => Array.from({ length: n }, (_, i) => `photo-${i}.jpg`);
const BASE = {
  ai: AI,
  photos: photos(2),
  cutouts: [],
  name: "Lavanta Yağı",
  price: "349 TL",
  palette: "ivory",
  music: null,
  watermark: false,
  quality: "1080p",
};
const build = (over = {}) => buildEditorialSpec({ ...BASE, ...over }, KUTU_CUT);
/** The cut's own ten shots as scenes (LOOK V2 lays the hook, the price scene and the end card over them). */
const shots = (over = {}) => cutShotScenes({ ...BASE, ...over }, KUTU_CUT);
const AI_SETS = [
  ["3 AI", AI],
  ["1 AI", [AI[0], null, null]],
  ["0 AI", [null, null, null]],
];

for (const [label, ai] of AI_SETS)
  for (const n of [1, 2, 4, 8])
    for (const ratio of ["9:16", "4:5", "1:1"])
      test(`kutu x ${label} x ${n} photo(s) x ${ratio}`, () => {
        const built = build({ ai, photos: photos(n), ratio });
        assert.deepEqual(specProblems(built), []);
        assert.equal(built.duration, 11.25);
        assert.ok(built.scenes.length <= 10);
        assert.ok(new Set(built.scenes.map((s) => s.image)).size <= 16);
        // (kutu's one-photo film has its named joins, round A: the shot-list scenes below are all hard cuts)
        const one = onePhoto({ ...BASE, ai, photos: photos(n), ratio }, KUTU_CUT);
        for (const s of built.scenes) {
          const q = s.start / (30 / KUTU_CUT.bpm);
          assert.ok(Math.abs(q - Math.round(q)) < 1e-6, `${s.start} off grid`);
          if (!one) assert.deepEqual(s.transition, { kind: "cut", duration: 0 });
        }
        // One or two sources: kutu's one-photo film (the frame kit: BASE has no cut-out).
        const input = { ...BASE, ai, photos: photos(n), ratio };
        if (onePhoto(input, KUTU_CUT)) return assertOnePhotoFilm(built, input, KUTU_CUT, { name: "Lavanta Yağı", price: "349 TL" }, 6, ratio);
        const spec = { scenes: shots({ ai, photos: photos(n), ratio }) };
        assert.equal(spec.scenes.length, 10);
        // Beat grid: every cut on the half beat (0.25 s at 120 bpm).
        for (const s of spec.scenes) {
          const q = s.start / (30 / KUTU_CUT.bpm);
          assert.ok(Math.abs(q - Math.round(q)) < 1e-6, `${s.start} off grid`);
          assert.deepEqual(s.transition, { kind: "cut", duration: 0 });
        }
        assert.deepEqual(
          spec.scenes.map((s) => s.mode),
          ["photo", "photo", "photo", "depth", "photo", "photo", "photo", "photo", "photo", "photo"],
        );
        // No frozen hero frame any more: the last scene glides (the crop changes).
        const last = spec.scenes.at(-1).keys;
        assert.notDeepEqual([last.at(-1).scale, last.at(-1).x], [last[0].scale, last[0].x], "closing shot keeps gliding");
        // LOOK V2: the handwritten name on frame 0 (a plate over the picture: no cut-out here), the hero
        // price, the end card.
        const l = assertLadder(built, KUTU_CUT, { name: "Lavanta Yağı", price: "349 TL" }, 6, ratio);
        const [title] = l.hookName;
        assert.deepEqual([title.text, title.start, title.end, title.font], ["Lavanta Yağı", 0, 1.5, "script"]);
        assert.ok(title.fill, "a plate");
        assert.equal(title.tracking, 0);
        // No two consecutive scenes alike.
        spec.scenes.forEach((s, i) => {
          const prev = spec.scenes[i - 1];
          if (!prev || prev.image !== s.image || prev.mode !== s.mode) return;
          const p = prev.keys.at(-1),
            q = s.keys[0];
          const d = Math.abs(p.x - q.x) + Math.abs(p.y - q.y) + Math.abs(p.scale - q.scale);
          assert.ok(d > 0.15, `scenes ${i - 1}/${i} alike`);
        });
      });

test("kutu: long Turkish name fits, price survives", () => {
  const name = "Organik soğuk sıkım lavanta yağı, cam damlalıklı şişe 50 ml";
  for (const ratio of ["9:16", "4:5", "1:1"]) {
    const spec = build({ name, price: "1.249,90 TL", ratio });
    assert.deepEqual(specProblems(spec), [], ratio);
    assertLookTexts(spec, ratio);
    assert.ok(spec.texts.some((t) => t.text === "1.249,90 TL"));
  }
});

test("kutu: no name drops the title; cut data is sane", () => {
  assert.equal(build({ name: "", price: "" }).texts.length, 0);
  // No price: the name on frame 0 and on the end card.
  assert.deepEqual(build({ price: "" }).texts.map((t) => t.text), ["Lavanta Yağı", "Lavanta Yağı"]);
  assert.equal(cutDuration(KUTU_CUT), 11.25);
  assert.ok(KUTU_CUT.poster > 0 && KUTU_CUT.poster < 11.25);
  assert.equal(KUTU_CUT.shots.length, 10);
});
