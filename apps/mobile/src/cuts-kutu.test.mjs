// Kutu (unboxing) cut: recipes/cuts/kutu.ts built through buildEditorialSpec.
import assert from "node:assert/strict";
import test from "node:test";
import { buildEditorialSpec, cutDuration } from "./recipes/editorial.ts";
import { KUTU_CUT } from "./recipes/cuts/kutu.ts";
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
const build = (over = {}) => buildEditorialSpec({ ...BASE, ...over }, KUTU_CUT);
const AI_SETS = [
  ["3 AI", AI],
  ["1 AI", [AI[0], null, null]],
  ["0 AI", [null, null, null]],
];

for (const [label, ai] of AI_SETS)
  for (const n of [1, 2, 4, 8])
    for (const ratio of ["9:16", "4:5", "1:1"])
      test(`kutu x ${label} x ${n} photo(s) x ${ratio}`, () => {
        const spec = build({ ai, photos: photos(n), ratio });
        const layout = ratioLayout(ratio);
        assert.deepEqual(specProblems(spec), []);
        assert.equal(spec.duration, 11.25);
        assert.equal(spec.scenes.length, 10);
        assert.ok(spec.scenes.length <= 16);
        assert.ok(new Set(spec.scenes.map((s) => s.image)).size <= 16);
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
        // Handwritten name only in the first 1.43 s (2 frames before the cut); the price is in the end lockup only.
        const [title, end, price] = spec.texts;
        assert.equal(spec.texts.length, 3);
        assert.deepEqual(
          [title.text, title.start, title.end, title.font, title.animation, title.exit],
          ["Lavanta Yağı", 0, 1.43, "script", "cut", "cut"],
        );
        assert.equal(end.text, "Lavanta Yağı");
        assert.equal(price.text, "349 TL");
        assert.deepEqual([end.start, end.end], [9.75, spec.duration]);
        assert.ok(title.end < spec.scenes[1].start && end.start >= spec.scenes[9].start);
        assert.ok(title.x >= 0.07 && title.x <= 0.93, `x ${title.x}`);
        assert.ok(title.start < 1.5 && title.end <= 1.5);
        for (const t of spec.texts) {
          const lines = estimateLines(t.text, t.size, t.font, t.tracking);
          assert.ok(lines <= 2, t.text);
          const h = textHalfHeight(lines, t.size, false, layout.tall);
          assert.ok(
            t.y - h >= layout.top - 1e-9 && t.y + h <= layout.bottom + 1e-9,
            `${t.text} at ${t.y}`,
          );
        }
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
    for (const t of spec.texts)
      assert.ok(estimateLines(t.text, t.size, t.font, t.tracking) <= 2, `${ratio} ${t.text}`);
    assert.equal(spec.texts[2].text, "1.249,90 TL");
  }
});

test("kutu: no name drops the title; cut data is sane", () => {
  assert.equal(build({ name: "", price: "" }).texts.length, 0);
  assert.equal(build({ price: "" }).texts.length, 2);
  assert.equal(cutDuration(KUTU_CUT), 11.25);
  assert.ok(KUTU_CUT.poster > 0 && KUTU_CUT.poster < 11.25);
  assert.equal(KUTU_CUT.shots.length, 10);
});
