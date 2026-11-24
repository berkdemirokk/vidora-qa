// The "doruk" editorial cut (recipes/cuts/doruk.ts).
import assert from "node:assert/strict";
import test from "node:test";
import { setSprint4Native } from "./native-gate.ts";
import { buildEditorialSpec as buildRawSpec, cutShotScenes, cutDuration } from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import { assertLadder, assertLookTexts, assertOnePhotoFilm, onePhoto } from "./test-support/look-v2.mjs";
import { DORUK_CUT } from "./recipes/cuts/doruk.ts";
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
  watermark: true,
  quality: "1080p",
};
const build = (over = {}) => buildEditorialSpec({ ...BASE, ...over }, DORUK_CUT);
/** The cut's own 13 shots as scenes (LOOK V2 lays the hook, the price scene and the end card over them). */
const shots = (over = {}) => cutShotScenes({ ...BASE, ...over }, DORUK_CUT);
const AI_SETS = [AI, [AI[0], null, null], [null, null, null]];

for (const ratio of ["9:16", "4:5", "1:1"])
  for (const ai of AI_SETS)
    for (const n of [1, 2, 4, 8])
      test(`doruk x ${ai.filter(Boolean).length} AI x ${n} photo(s) x ${ratio}`, () => {
        const built = build({ ai, photos: photos(n), ratio });
        assert.deepEqual(specProblems(built), []);
        assert.equal(built.duration, 13.125);
        assert.equal(cutDuration(DORUK_CUT), built.duration);
        assert.ok(built.scenes.length <= 13);
        assert.ok(new Set(built.scenes.map((s) => s.image)).size <= 16);
        // Beat grid.
        const half = 30 / DORUK_CUT.bpm;
        for (const s of built.scenes)
          assert.ok(Math.abs(s.start / half - Math.round(s.start / half)) < 1e-6);
        // One or two sources: doruk's one-photo film (the frame kit: BASE has no cut-out), which still
        // enters its end card with the flash.
        const input = { ...BASE, ai, photos: photos(n), ratio };
        if (onePhoto(input, DORUK_CUT)) {
          assert.equal(built.scenes.at(-1).transition.kind, "flash");
          return assertOnePhotoFilm(built, input, DORUK_CUT, { name: BASE.name, price: BASE.price }, 6, ratio);
        }
        const spec = { scenes: shots({ ai, photos: photos(n), ratio }), leaks: built.leaks, insets: built.insets, texts: built.texts };
        assert.equal(spec.scenes.length, 13);
        // No two consecutive scenes alike.
        spec.scenes.forEach((s, i) => {
          if (!i) return;
          const prev = spec.scenes[i - 1];
          if (prev.image !== s.image || prev.mode !== s.mode) return;
          const a = prev.keys.at(-1),
            b = s.keys[0];
          const d =
            Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.scale - b.scale);
          assert.ok(d > 0.15, `scenes ${i - 1}/${i} alike`);
        });
        // No tinted leak: the red wash went with the strobe letters (it turned the product pink), and the
        // opening burn falls on the stage hook, where a leak would repaint the ground.
        assert.equal(spec.leaks, undefined);
        assert.equal(spec.insets, undefined);
        // Flashes, whip and depth.
        const flashes = spec.scenes
          .filter((s) => s.transition.kind === "flash")
          .map((s) => s.start);
        assert.deepEqual(flashes, [10.125]);
        assert.equal(spec.scenes[7].transition.kind, "whip");
        assert.equal(spec.scenes[11].mode, "depth");
        // The end card enters with the flash (a named accent, LOOK-V2 9.1).
        assert.equal(built.scenes.at(-1).transition.kind, "flash");
        // No strobe: the 1-frame giant letters of the name are gone (single letters cropped by the frame's
        // edge read as a render glitch).
        assert.equal(spec.texts.filter((t) => t.end - t.start <= 0.1).length, 0);
        // LOOK V2: the name on frame 0, the hero price as a tag, the end card.
        const l = assertLadder(built, DORUK_CUT, { name: "Lavanta Yağı", price: "349 TL" }, 6, ratio);
        assert.equal(l.hero.font, "impact");
        assert.ok(l.hero.fill, "a tag");
      });

test("doruk: long name and price fit, no name = no texts", () => {
  const name = "Organik soğuk sıkım lavanta yağı, cam damlalıklı şişe 50 ml".slice(0, 60);
  for (const ratio of ["9:16", "4:5", "1:1"]) {
    const spec = build({ name, price: "1.249,90 TL", ratio });
    assert.deepEqual(specProblems(spec), []);
    assertLookTexts(spec, ratio);
    assert.ok(spec.texts.some((t) => t.text === "1.249,90 TL"));
    assert.ok(spec.texts.length <= 6);
  }
  const bare = build({ name: "", price: "" });
  assert.deepEqual(specProblems(bare), []);
  assert.equal(bare.texts.length, 0);
});

test("doruk: no strobe letter and no red wash on the next build either", () => {
  setSprint4Native(true);
  try {
    const spec = build();
    assert.equal(spec.texts.filter((t) => t.end - t.start <= 0.1).length, 0);
    assert.ok(!(spec.leaks ?? []).some((l) => l.color));
  } finally {
    setSprint4Native(false);
  }
});
