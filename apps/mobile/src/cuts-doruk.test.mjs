// The "doruk" editorial cut (recipes/cuts/doruk.ts).
import assert from "node:assert/strict";
import test from "node:test";
import { buildEditorialSpec, cutDuration } from "./recipes/editorial.ts";
import { DORUK_CUT } from "./recipes/cuts/doruk.ts";
import {
  estimateLines,
  ratioLayout,
  textHalfHeight,
} from "./recipes/build.ts";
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
const AI_SETS = [AI, [AI[0], null, null], [null, null, null]];
const r4 = (n) => Math.round(n * 1e4) / 1e4;

for (const ratio of ["9:16", "4:5", "1:1"])
  for (const ai of AI_SETS)
    for (const n of [1, 2, 4, 8])
      test(`doruk x ${ai.filter(Boolean).length} AI x ${n} photo(s) x ${ratio}`, () => {
        const spec = build({ ai, photos: photos(n), ratio });
        const layout = ratioLayout(ratio);
        assert.deepEqual(specProblems(spec), []);
        assert.equal(spec.duration, 13.125);
        assert.equal(cutDuration(DORUK_CUT), spec.duration);
        assert.equal(spec.scenes.length, 13);
        assert.ok(new Set(spec.scenes.map((s) => s.image)).size <= 16);
        // Beat grid.
        const half = 30 / DORUK_CUT.bpm;
        for (const s of spec.scenes)
          assert.ok(Math.abs(s.start / half - Math.round(s.start / half)) < 1e-6);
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
        // Coloured leaks: opening burn and the red wash.
        assert.deepEqual(
          spec.leaks.map((l) => l.color),
          ["#FF4A1C", "#E3262B"],
        );
        assert.equal(spec.insets, undefined);
        // Flashes, whip and depth.
        const flashes = spec.scenes
          .filter((s) => s.transition.kind === "flash")
          .map((s) => s.start);
        assert.deepEqual(flashes, [10.125]);
        assert.equal(spec.scenes[7].transition.kind, "whip");
        assert.equal(spec.scenes[11].mode, "depth");
        // Strobes: four 1-frame giant letters of the name (the end lockup takes the other two text slots), on frame times,
        // inside the climax, never on a flash frame.
        const strobes = spec.texts.filter((t) => t.animation === "cut");
        assert.equal(strobes.length, 4);
        strobes.forEach((t, i) => {
          assert.equal(t.exit, "cut");
          assert.equal(t.size, 0.9);
          assert.equal(t.color, "#FFFFFF");
          assert.equal(t.weight, "heavy");
          assert.equal(t.end, r4(t.start + 1 / 30));
          assert.ok(Math.abs(t.start * 30 - Math.round(t.start * 30)) < 1e-6);
          assert.ok(t.start >= 8.625 && t.end <= 10.125);
          for (const f of flashes) assert.ok(Math.abs(t.start - f) > 0.03);
          assert.equal(t.text, [..."LAVANTAYAĞI"][i]);
        });
        // No title, no price card: the end lockup (name + small price) and the four strobe letters.
        assert.equal(spec.texts.length, 6);
        const [end, price] = spec.texts;
        assert.equal(end.text, "Lavanta Yağı");
        assert.equal(price.text, "349 TL");
        assert.deepEqual([end.start, end.end, end.font], [11.75, 13.125, "modern"]);
        const lines = estimateLines(end.text, end.size, end.font, end.tracking);
        assert.ok(lines <= 2);
        const h = textHalfHeight(lines, end.size, false, layout.tall);
        assert.ok(end.y - h >= layout.top - 1e-9 && end.y + h <= layout.bottom + 1e-9);
      });

test("doruk: long name and price fit, no name = no texts", () => {
  const name = "Organik soğuk sıkım lavanta yağı, cam damlalıklı şişe 50 ml".slice(0, 60);
  for (const ratio of ["9:16", "4:5", "1:1"]) {
    const spec = build({ name, price: "1.249,90 TL", ratio });
    assert.deepEqual(specProblems(spec), []);
    const end = spec.texts[0];
    assert.ok(estimateLines(end.text, end.size, end.font, end.tracking) <= 2);
    assert.equal(spec.texts[1].text, "1.249,90 TL");
    assert.ok(spec.texts.length <= 6);
  }
  const bare = build({ name: "", price: "" });
  assert.deepEqual(specProblems(bare), []);
  assert.equal(bare.texts.length, 0);
});
