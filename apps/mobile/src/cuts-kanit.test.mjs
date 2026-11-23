// The "kanit" (photo to ad) cut: opens on the seller's original photo full frame, then AI shots full frame + the photo as an inset card.
import assert from "node:assert/strict";
import test from "node:test";
import { buildEditorialSpec, cutDuration } from "./recipes/editorial.ts";
import { KANIT_CUT } from "./recipes/cuts/kanit.ts";
import { FEED_BAND, ratioLayout, textHalfHeight, estimateLines } from "./recipes/build.ts";
import { MAX_SCENES, LIMITS, specProblems } from "./product-templates.ts";

const AI = ["ai-context.jpg", "ai-hand.jpg", "ai-macro.jpg"];
const photos = (n) => Array.from({ length: n }, (_, i) => `photo-${i}.jpg`);
const BASE = {
  ai: AI, photos: photos(2), cutouts: [], name: "Lavanta Yağı", price: "349 TL",
  palette: "ivory", music: null, watermark: false, quality: "1080p",
};
const build = (over = {}) => buildEditorialSpec({ ...BASE, ...over }, KANIT_CUT);
const RATIOS = ["9:16", "4:5", "1:1"];
const HALF = 60 / KANIT_CUT.bpm / 2;
const onGrid = (t) => Math.abs(t / HALF - Math.round(t / HALF)) < 1e-6;

test("kanit matrix: valid, limits, grid, windows", () => {
  for (const ratio of RATIOS)
    for (const ai of [AI, [AI[0], null, null], []])
      for (const n of [1, 2, 4, 8]) {
        if (ai.length === 0 && n === 0) continue;
        const spec = build({ ratio, ai, photos: photos(n) });
        const tag = `${ratio} ai${ai.filter(Boolean).length} p${n}`;
        assert.deepEqual(specProblems(spec), [], tag);
        // Under 2 AI shots the cut falls back to the signature cut (no inset).
        if (ai.filter(Boolean).length < 2) {
          assert.equal(spec.insets, undefined, tag);
          continue;
        }
        assert.ok(spec.scenes.length <= Math.min(16, MAX_SCENES), tag);
        const images = new Set([...spec.scenes.flatMap((s) => s.images ?? [s.image]), ...(spec.insets ?? []).map((i) => i.uri)]);
        assert.ok(images.size <= 16, tag);
        assert.equal(spec.duration, 10);
        assert.ok(spec.duration >= 10 && spec.duration <= 15);
        for (const s of spec.scenes) assert.ok(onGrid(s.start), `${tag} start ${s.start}`);
        assert.ok(onGrid(spec.duration));
        spec.scenes.forEach((s, i) => {
          const prev = spec.scenes[i - 1];
          // Blur transitions mask a repeat (1 photo, no AI: all four shots are one photo).
          if (!prev || prev.image !== s.image || s.transition.kind !== "cut") return;
          const a = prev.keys.at(-1), b = s.keys[0];
          const d = Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.scale - b.scale);
          assert.ok(d > 0.15, `${tag} scenes ${i - 1}/${i} alike (${d.toFixed(3)})`);
        });
        // mode photo, no cards/carousel/leaks/strobes in this cut
        assert.ok(spec.scenes.every((s) => s.mode === "photo"));
        assert.equal(spec.leaks, undefined);
        // end lockup (name + small price): only texts, top, from 8.4375 to the end
        assert.equal(spec.texts.length, 2, tag);
        const t = spec.texts[0];
        assert.equal(t.start, 8.4375);
        assert.equal(t.end, spec.duration);
        assert.equal(t.animation, "fade");
        assert.ok(t.y < 0.4, `${tag} top`);
        // inset card from the second shot on, only with an AI shot
        if (ai.some(Boolean)) {
          assert.equal(spec.insets.length, 1, tag);
          const ins = spec.insets[0];
          assert.equal(ins.uri, "photo-0.jpg");
          assert.equal(ins.start, 1.25, "the card drops in after the opening photo");
          assert.equal(ins.end, spec.duration);
          assert.ok(ins.width >= 0.2 && ins.width <= 0.25);
          assert.ok(ins.x < 0.5 && ins.y > 0.7, "bottom-left");
        } else assert.equal(spec.insets, undefined, tag);
      }
});

test("kanit shot table: opens on the original photo, AI shots after it, a gliding hand shot closes", () => {
  const spec = build();
  assert.deepEqual(spec.scenes.map((s) => s.start), [0, 1.25, 2.1875, 3.125, 4.0625, 5.3125, 6.25, 7.5, 8.4375]);
  assert.deepEqual(spec.scenes.map((s) => s.image), [
    "photo-0.jpg", "ai-context.jpg", "ai-hand.jpg", "ai-macro.jpg", "ai-context.jpg", "ai-macro.jpg", "ai-hand.jpg", "ai-context.jpg", "ai-hand.jpg",
  ]);
  assert.deepEqual(spec.scenes.map((s) => s.transition.kind), ["cut", "blur", "cut", "blur", "cut", "blur", "cut", "blur", "blur"]);
  for (const s of spec.scenes) {
    assert.equal(s.keys.length, 2, "one glide each");
    assert.equal(s.keys[1].rotation, 0);
  }
  assert.equal(cutDuration(KANIT_CUT), 10);
  // Under 3 AI shots the opening stays the seller photo, the others alternate.
  const two = build({ ai: [AI[0], AI[1], null] });
  assert.equal(two.scenes[0].image, "photo-0.jpg");
  assert.ok(two.scenes.slice(1).every((s) => s.image === AI[0] || s.image === AI[1]));
});

test("kanit: no inset without photo or AI; no title", () => {
  assert.equal(build({ photos: [] }).insets, undefined);
  assert.equal(build({ ai: [] }).insets, undefined);
  const spec = build({ name: "" , price: ""});
  assert.equal(spec.texts.length, 0);
  assert.equal(spec.insets.length, 1);
});

test("kanit: long Turkish name + price fits the end line", () => {
  const name = "Çok Uzun Bir Lavanta Yağı Hediye Seti Özel Üretim Şişe";
  for (const ratio of RATIOS) {
    const spec = build({ ratio, name, price: "1.249,90 TL" });
    assert.deepEqual(specProblems(spec), []);
    const t = spec.texts[0];
    assert.ok(t.text.length <= LIMITS.maxTextLength);
    assert.equal(spec.texts[1].text, "1.249,90 TL");
    const lines = estimateLines(t.text, t.size, t.font, 0);
    assert.ok(lines <= 2);
    const lay = ratioLayout(ratio);
    const half = textHalfHeight(lines, t.size, false, lay.tall);
    const top = lay.box ? FEED_BAND.top : 0.14;
    assert.ok(t.y - half >= top - 0.02, `${ratio} top ${t.y - half}`);
  }
});
