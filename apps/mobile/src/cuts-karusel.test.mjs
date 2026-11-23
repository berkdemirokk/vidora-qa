// The "karusel" editorial cut (recipes/cuts/karusel.ts), built through the
// editorial builder in every shape x AI set x seller-photo count.
import assert from "node:assert/strict";
import test from "node:test";
import { buildEditorialSpec, cutDuration } from "./recipes/editorial.ts";
import { KARUSEL_CUT } from "./recipes/cuts/karusel.ts";
import { estimateLines, ratioLayout, textHalfHeight } from "./recipes/build.ts";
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
const build = (over = {}) => buildEditorialSpec({ ...BASE, ...over }, KARUSEL_CUT);

for (const ratio of ["9:16", "4:5", "1:1"])
  for (const [label, ai] of [["3 AI", AI], ["1 AI", [AI[0], null, null]], ["0 AI", [null, null, null]]])
    for (const n of [1, 2, 4, 8])
      test(`karusel x ${label} x ${n} photo(s) x ${ratio}`, () => {
        const spec = build({ ai, photos: photos(n), ratio });
        // Under 3 distinct images the cut falls back to the signature cut.
        if (new Set([...photos(n), ...ai.filter(Boolean)]).size < 3) {
          assert.notEqual(spec.scenes[0].mode, "cards");
          assert.deepEqual(specProblems(spec), []);
          return;
        }
        const layout = ratioLayout(ratio);
        assert.deepEqual(specProblems(spec), []);
        assert.ok(spec.scenes.length <= 16);
        assert.ok(new Set(spec.scenes.map((s) => s.image)).size <= 16);
        assert.equal(spec.duration, 10);
        // Beat grid: the cycle (7 cards = 7 beats) repeats twice, so the
        // loop is seamless.
        const [s] = spec.scenes;
        assert.equal(spec.scenes.length, 1);
        assert.equal(s.mode, "cards");
        assert.equal(s.layout, "carousel");
        assert.deepEqual(s.rotations, [-8]);
        assert.equal(s.step, 60 / 84);
        assert.equal(s.images.length, 7);
        assert.ok(Math.abs(spec.duration / s.step - 14) < 1e-9);
        assert.equal((spec.duration / s.step / s.images.length) % 1, 0);
        const half = 30 / KARUSEL_CUT.bpm;
        assert.ok(Math.abs(spec.duration / half - Math.round(spec.duration / half)) < 1e-9);
        // Dark backdrop, no photo-mode crops, no inset, no leaks, no strobes.
        assert.equal(s.background.top, "#121212");
        assert.equal(s.background.bottom, "#050505");
        assert.equal(spec.insets, undefined);
        assert.equal(spec.leaks, undefined);
        // Pool alternates seller photos and AI shots, all of them used when few.
        const pool = new Set(s.images);
        const expected = new Set([...photos(n).slice(0, 7), ...ai.filter(Boolean)]);
        for (const u of pool) assert.ok(expected.has(u), u);
        assert.ok(pool.has("photo-0.jpg"));
        // Title (script, top right) and price line under it, static, whole video.
        assert.equal(spec.texts.length, 2);
        const [title, sub] = spec.texts;
        assert.equal(title.text, "Lavanta Yağı");
        assert.equal(sub.text, "349 TL");
        for (const t of spec.texts) {
          assert.deepEqual([t.start, t.end, t.animation, t.exit], [0, 10, "cut", "cut"]);
          assert.ok(t.x > 0.5 && t.x <= 0.93, `x ${t.x}`);
          const lines = estimateLines(t.text, t.size, t.font, t.tracking);
          assert.ok(lines <= 2);
          const h = textHalfHeight(lines, t.size, false, layout.tall);
          assert.ok(t.y - h >= layout.top - 1e-9 && t.y + h <= layout.bottom + 1e-9);
        }
        assert.equal(title.font, "script");
        assert.equal(sub.font, "editorial");
        assert.ok(sub.y > title.y);
        assert.ok(cutDuration(KARUSEL_CUT) >= 10 && KARUSEL_CUT.poster < 10);
      });

test("karusel: one card per seller photo and AI shot in turn (photo 0, AI 0, photo 1, ...)", () => {
  const s = build({ photos: photos(2) }).scenes[0];
  assert.deepEqual(s.images, [
    "photo-0.jpg", "ai-context.jpg", "photo-1.jpg", "ai-hand.jpg", "ai-macro.jpg",
    "photo-0.jpg", "ai-context.jpg",
  ]);
});

test("karusel: no name = no texts; no price = title only", () => {
  assert.deepEqual(build({ name: "" }).texts, []);
  assert.deepEqual(specProblems(build({ name: "" })), []);
  const t = build({ price: "" }).texts;
  assert.equal(t.length, 1);
  assert.equal(t[0].text, "Lavanta Yağı");
});

test("karusel: long Turkish name wraps to two lines at most, stays in the side band", () => {
  const name = "Organik soğuk sıkım lavanta yağı, cam damlalıklı şişe 50 ml".slice(0, 60);
  for (const ratio of ["9:16", "4:5", "1:1"]) {
    const spec = build({ name, price: "1.249,90 TL", ratio });
    assert.deepEqual(specProblems(spec), [], ratio);
    for (const t of spec.texts) {
      assert.ok(estimateLines(t.text, t.size, t.font, t.tracking) <= 2);
      assert.ok(t.x >= 0.07 && t.x <= 0.93);
    }
  }
});
