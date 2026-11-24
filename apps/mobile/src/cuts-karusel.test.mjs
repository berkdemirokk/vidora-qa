// The "karusel" editorial cut (recipes/cuts/karusel.ts), built through the
// editorial builder in every shape x AI set x seller-photo count.
import assert from "node:assert/strict";
import test from "node:test";
import { buildEditorialSpec as buildRawSpec, cutWindows, cutDuration } from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import { assertLadder, assertLookTexts } from "./test-support/look-v2.mjs";
import { KARUSEL_CUT } from "./recipes/cuts/karusel.ts";
import { specProblems } from "./product-templates.ts";
import { luminance } from "./recipes/build.ts";
import { setSprint4Native } from "./native-gate.ts";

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
        assert.deepEqual(specProblems(spec), []);
        assert.ok(spec.scenes.length <= 16);
        assert.ok(new Set(spec.scenes.map((s) => s.image)).size <= 16);
        assert.equal(spec.duration, 10);
        // LOOK V2 13: the carousel opens the video (cards in place at t = 0) and passes once; then the
        // price scene on the beat, then the end card.
        const w = cutWindows(KARUSEL_CUT);
        assert.deepEqual([w.price[0], w.price[1], w.landing, w.end], [4.6429, 7.5, 5, 7.5]);
        assert.deepEqual(spec.scenes.map((x) => x.start), [0, w.price[0], w.end]);
        const cars = spec.scenes.filter((x) => x.layout === "carousel");
        assert.equal(cars.length, 1);
        const [s] = cars;
        for (const car of cars) {
          assert.equal(car.mode, "cards");
          // Tilted the other way than the rival's shelf.
          assert.deepEqual(car.rotations, [6]);
          assert.equal(car.step, 60 / 84);
          assert.equal(car.images.length, 7);
        }
        assert.ok(Math.abs(spec.duration / s.step - 14) < 1e-9);
        const half = 30 / KARUSEL_CUT.bpm;
        assert.ok(Math.abs(spec.duration / half - Math.round(spec.duration / half)) < 1e-9);
        // A pale ground (the renderer's bottom fade fades into paper), no inset, no leaks, no strobes.
        assert.ok(luminance(s.background.top) >= 0.7, s.background.top);
        assert.ok(luminance(s.background.bottom) >= 0.5 && s.background.bottom !== s.background.top, s.background.bottom);
        // No pure black ground anywhere in the film.
        for (const sc of spec.scenes) if (sc.background) assert.notEqual(sc.background.top, "#000000");
        assert.equal(spec.insets, undefined);
        assert.equal(spec.leaks, undefined);
        // Pool alternates seller photos and AI shots, all of them used when few.
        const pool = new Set(s.images);
        const expected = new Set([...photos(n).slice(0, 7), ...ai.filter(Boolean)]);
        for (const u of pool) assert.ok(expected.has(u), u);
        assert.ok(pool.has("photo-0.jpg"));
        // The name: a plate low-left, clear of the diagonal of cards, from frame 0 to the price scene.
        const l = assertLadder(spec, KARUSEL_CUT, { name: "Lavanta Yağı", price: "349 TL" }, 6, ratio);
        const [title] = l.hookName;
        assert.deepEqual([title.text, title.start, title.end, title.font], ["Lavanta Yağı", 0, w.price[0], "modern"]);
        assert.ok(title.fill && title.x < 0.5 && title.y > 0.6, `low-left: x ${title.x} y ${title.y}`);
        assert.equal(l.hero.font, "poster");
        // The price is top-right from frame 0, as a chip, with nothing fading in.
        const chip = spec.texts.find((t) => t.text === "349 TL" && t.start === 0);
        assert.ok(chip && chip.fill && chip.x > 0.6 && chip.y < 0.2 && chip.animation === "cut" && chip.end === w.price[0], JSON.stringify(chip));
        assert.ok(cutDuration(KARUSEL_CUT) >= 10 && KARUSEL_CUT.poster < w.price[0]);
      });

test("karusel: one pass of karusel v2 on the next native build, seven cards of v1 on 1.2.0", () => {
  assert.equal(build().scenes[0].carouselVersion, undefined);
  setSprint4Native(true);
  try {
    const spec = build({ oldPrice: "449 TL" });
    const cars = spec.scenes.filter((x) => x.layout === "carousel");
    assert.equal(cars.length, 1);
    assert.equal(cars[0].carouselVersion, 2);
    assert.deepEqual(spec.scenes.map((x) => x.start), [0, 4.6429, 7.5]);
    assert.deepEqual(specProblems(spec), []);
  } finally {
    setSprint4Native(false);
  }
});

test("karusel: one card per seller photo and AI shot in turn (photo 0, AI 0, photo 1, ...)", () => {
  const s = build({ photos: photos(2) }).scenes[0];
  assert.deepEqual(s.images, [
    "photo-0.jpg", "ai-context.jpg", "photo-1.jpg", "ai-hand.jpg", "ai-macro.jpg",
    "photo-0.jpg", "ai-context.jpg",
  ]);
});

test("karusel: no name = the price alone; no price = the name on the carousel and on the end card", () => {
  assert.deepEqual([...new Set(build({ name: "" }).texts.map((t) => t.text))], ["349 TL"]);
  assert.deepEqual(specProblems(build({ name: "" })), []);
  const t = build({ price: "" }).texts;
  assert.deepEqual(t.map((x) => x.text), ["Lavanta Yağı", "Lavanta Yağı"]);
  // Without a price scene the carousel runs to the end card.
  assert.deepEqual(build({ price: "" }).scenes.map((s) => s.start), [0, 7.5]);
});

test("karusel: long Turkish name wraps to two lines at most, stays in the side band", () => {
  const name = "Organik soğuk sıkım lavanta yağı, cam damlalıklı şişe 50 ml".slice(0, 60);
  for (const ratio of ["9:16", "4:5", "1:1"]) {
    const spec = build({ name, price: "1.249,90 TL", ratio });
    assert.deepEqual(specProblems(spec), [], ratio);
    assertLookTexts(spec, ratio);
    for (const t of spec.texts) assert.ok((t.x ?? 0.5) >= 0.07 && (t.x ?? 0.5) <= 0.93);
  }
});
