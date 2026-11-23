// The "pop" (Ürün pop) editorial cut: cut-out pops over a photo scene.
import assert from "node:assert/strict";
import test from "node:test";
import { buildEditorialSpec } from "./recipes/editorial.ts";
import { POP_CUT } from "./recipes/cuts/pop.ts";
import { estimateLines, ratioLayout, textHalfHeight } from "./recipes/build.ts";
import { specProblems } from "./product-templates.ts";

const AI = ["ai-context.jpg", "ai-hand.jpg", "ai-macro.jpg"];
const photos = (n) => Array.from({ length: n }, (_, i) => `photo-${i}.jpg`);
const RATIOS = ["9:16", "4:5", "1:1"];
const BASE = {
  ai: AI, photos: photos(2), cutouts: [], name: "Lavanta Yağı", price: "349 TL",
  palette: "ivory", music: null, watermark: false, quality: "1080p",
};
const build = (over = {}) => buildEditorialSpec({ ...BASE, ...over }, POP_CUT);
const AI_SETS = [["3", AI], ["1", [AI[0], null, null]], ["0", [null, null, null]]];

for (const [label, ai] of AI_SETS)
  for (const n of [1, 2, 4, 8])
    for (const ratio of RATIOS)
      for (const cut of [null, "cutout.png"])
        test(`pop x ${label} AI x ${n} photo(s) x ${ratio} x ${cut ? "cutout" : "no cutout"}`, () => {
          const spec = build({ ai, photos: photos(n), ratio, cutouts: cut ? [cut] : [] });
          const layout = ratioLayout(ratio);
          assert.deepEqual(specProblems(spec), []);
          assert.equal(spec.duration, 10);
          assert.equal(spec.scenes.length, 8);
          assert.ok(new Set(spec.scenes.map((s) => s.image)).size <= 16);
          const half = 30 / POP_CUT.bpm;
          for (const s of spec.scenes) {
            const q = s.start / half;
            assert.ok(Math.abs(q - Math.round(q)) < 1e-6, `${s.start} off grid`);
          }
          // Cut-out pop over a photo background, or a plain photo shot.
          const pop = spec.scenes[1];
          if (cut) {
            assert.equal(pop.mode, "cutout");
            assert.equal(pop.image, cut);
            assert.equal(pop.background.image, ai[0] ?? pop.background.image);
            assert.equal(pop.background.shade, 0);
            assert.equal(spec.shadow, false);
            assert.equal(pop.keys.length, 5);
            assert.equal(pop.keys[0].opacity, 0);
            assert.equal(pop.keys.at(-1).opacity, 0);
            assert.ok(pop.keys.every((k) => k.scale <= 1.5));
            assert.ok(pop.keys[1].scale > pop.keys[0].scale * 5, "small to big");
            // Feed shapes clamp y to the frame (keysForRatio), so only "top" is shared.
            assert.ok(pop.keys.at(-1).y < 0.1 && pop.keys.at(-1).y < pop.keys[3].y, "flies up and out");
          } else assert.equal(pop.mode, "photo");
          // Transitions as authored.
          assert.deepEqual(
            spec.scenes.map((s) => s.transition.kind),
            ["cut", "cut", "whip", "blur", "cut", "whip", "zoom", "blur"],
          );
          // No title, no sub, no strobe, no inset, no leaks; one end lockup (name + small price).
          assert.equal(spec.texts.length, 2);
          const [end, price] = spec.texts;
          assert.equal(end.text, "Lavanta Yağı");
          assert.equal(price.text, "349 TL");
          assert.deepEqual([end.start, end.end], [8.75, 10]);
          assert.equal(spec.insets, undefined);
          assert.equal(spec.leaks, undefined);
          const lines = estimateLines(end.text, end.size, end.font, end.tracking);
          assert.ok(lines <= 2);
          const h = textHalfHeight(lines, end.size, false, layout.tall);
          assert.ok(end.y - h >= layout.top - 1e-9 && end.y + h <= layout.bottom + 1e-9);
          // Bright, airy grade.
          assert.ok(spec.grade.contrast < 0 && spec.grade.fade >= 0.2);
        });

test("pop: backdrop is the context AI shot, shot 1 and 2 differ", () => {
  const spec = build({ cutouts: ["cutout.png"] });
  assert.equal(spec.scenes[1].background.image, AI[0]);
  assert.equal(spec.scenes[0].image, AI[1]);
});

test("pop: long Turkish name keeps the price and fits", () => {
  const name = "Organik soğuk sıkım lavanta yağı, cam damlalıklı şişe 50 ml";
  for (const ratio of RATIOS) {
    const spec = build({ name, ratio });
    assert.deepEqual(specProblems(spec), []);
    assert.equal(spec.texts[1].text, "349 TL");
  }
});

test("pop: no name and no price = no text", () => {
  assert.equal(build({ name: "", price: "" }).texts.length, 0);
});
