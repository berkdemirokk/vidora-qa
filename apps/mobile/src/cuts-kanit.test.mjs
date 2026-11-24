// The "kanit" (photo to ad) cut: the hook, AI shots full frame with the seller's photo as a labelled proof card top-left, the price scene, the end card.
import assert from "node:assert/strict";
import test from "node:test";
import { buildEditorialSpec as buildRawSpec, cutShotScenes, cutWindows, cutDuration } from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import { assertLadder, assertOnePhotoFilm, onePhoto } from "./test-support/look-v2.mjs";
import { KANIT_CUT } from "./recipes/cuts/kanit.ts";
import { FEED_BAND, ratioLayout, textHalfHeight, estimateLines } from "./recipes/build.ts";
import { MAX_SCENES, LIMITS, specProblems } from "./product-templates.ts";
import { setSprint4Native } from "./native-gate.ts";

/** Frame width / height. */
const ratioHeightOf = (ratio) => ratio.split(":").map(Number).reduce((w, h) => w / h);

const AI = ["ai-context.jpg", "ai-hand.jpg", "ai-macro.jpg"];
const photos = (n) => Array.from({ length: n }, (_, i) => `photo-${i}.jpg`);
const BASE = {
  ai: AI, photos: photos(2), cutouts: [], name: "Lavanta Yağı", price: "349 TL",
  palette: "ivory", music: null, watermark: false, quality: "1080p",
};
const build = (over = {}) => buildEditorialSpec({ ...BASE, ...over }, KANIT_CUT);
/** The cut's own nine shots as scenes (LOOK V2 lays the hook, the price scene and the end card over them). */
const shots = (over = {}) => cutShotScenes({ ...BASE, ...over }, KANIT_CUT);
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
        // One or two sources: kanit's one-photo film (the frame kit: BASE has no cut-out).
        const input = { ...BASE, ratio, ai, photos: photos(n) };
        if (onePhoto(input, KANIT_CUT)) {
          assertOnePhotoFilm(spec, input, KANIT_CUT, { name: BASE.name, price: BASE.price }, 6, tag);
          continue;
        }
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
        // LOOK V2: the name on frame 0, the hero price, the end card from 7.5 s
        assertLadder(spec, KANIT_CUT, { name: BASE.name, price: BASE.price }, 6, tag);
        // inset card from the second shot on, only with an AI shot
        if (ai.some(Boolean)) {
          assert.equal(spec.insets.length, 1, tag);
          const ins = spec.insets[0];
          assert.equal(ins.uri, "photo-0.jpg");
          assert.equal(ins.start, 1.25, "the card drops in after the hook");
          assert.deepEqual(cutWindows(KANIT_CUT).price, [5, 7.5]);
          assert.equal(ins.end, 5, "the card leaves before the price scene");
          assert.ok(ins.width >= 0.15 && ins.width <= 0.24);
          // LOOK V2 13: out of the rival's bottom-left corner, top-left, clear of the product.
          assert.ok(ins.x < 0.5 && ins.y < 0.4, `top-left: ${ins.x} ${ins.y}`);
          assert.deepEqual([ins.rotation, ins.corner, ins.shadow], [-4, 0.08, 0.7]);
        } else assert.equal(spec.insets, undefined, tag);
      }
});

test("kanit shot table: the hook's slot, four AI shots under the card, the price scene's and the end card's slots", () => {
  const spec = { ...build(), scenes: shots() };
  assert.deepEqual(spec.scenes.map((s) => s.start), [0, 1.25, 2.1875, 3.125, 4.0625, 5, 7.5]);
  assert.deepEqual(spec.scenes.map((s) => s.image), [
    "photo-0.jpg", "ai-context.jpg", "ai-hand.jpg", "ai-macro.jpg", "ai-context.jpg", "ai-hand.jpg", "ai-macro.jpg",
  ]);
  assert.deepEqual(spec.scenes.map((s) => s.transition.kind), ["cut", "cut", "cut", "blur", "cut", "cut", "cut"]);
  for (const s of spec.scenes) {
    assert.equal(s.keys.length, 2, "one glide each");
    assert.equal(s.keys[1].rotation, 0);
  }
  assert.equal(cutDuration(KANIT_CUT), 10);
  // Under 3 AI shots the opening stays the seller photo, the others alternate.
  const two = { scenes: shots({ ai: [AI[0], AI[1], null] }) };
  assert.equal(two.scenes[0].image, "photo-0.jpg");
  assert.ok(two.scenes.slice(1).every((s) => s.image === AI[0] || s.image === AI[1]));
});

test("kanit: the proof card says what it is on the next build, in the app's language; the card stays in the frame", () => {
  setSprint4Native(true);
  try {
    for (const ratio of RATIOS) {
      const spec = build({ ratio, oldPrice: "449 TL", sizes: { photos: [{ width: 1200, height: 1500 }, null] } });
      assert.deepEqual(specProblems(spec), [], ratio);
      const [ins] = spec.insets;
      const h = ins.width * 1.25 * ratioHeightOf(ratio);
      // The card's box: inside x 0.07-0.45 and y 0.10-0.36 in 9:16, inside the frame in the feed shapes.
      const box = [ins.x - ins.width / 2, ins.x + ins.width / 2, ins.y - h / 2, ins.y + h / 2];
      if (ratio === "9:16") assert.ok(box[0] >= 0.07 && box[1] <= 0.45 && box[2] >= 0.1 && box[3] <= 0.36, box.join(" "));
      else assert.ok(box[0] >= 0 && box[1] <= 1 && box[2] >= 0.08 && box[3] <= 0.92, ratio + " " + box.join(" "));
      const label = spec.texts.find((t) => t.text === "GERÇEK FOTO");
      assert.ok(label && label.fill && label.start === ins.start && label.end === ins.end, ratio);
      // Under the card, on its side of the frame.
      assert.ok(label.y > box[3] && label.y < box[3] + 0.08 && (label.x ?? 0.5) < 0.5, `${ratio} label at ${label.x} ${label.y}`);
      assert.ok(spec.insets.length <= 2);
    }
    const en = build({ labels: { real: "Real photo" }, lang: "en" });
    assert.ok(en.texts.some((t) => t.text === "REAL PHOTO"));
  } finally {
    setSprint4Native(false);
  }
  // With a call line the six texts of 1.2.0 keep the price chip; the card goes unlabelled.
  const old = build({ cta: "Hemen sipariş ver" });
  assert.equal(old.texts.length, 6);
  assert.ok(!old.texts.some((t) => t.text === "GERÇEK FOTO") && old.texts.some((t) => t.text === "349 TL" && t.size <= 0.05));
});

test("kanit: no inset without photo or AI; no title", () => {
  assert.equal(build({ photos: [] }).insets, undefined);
  assert.equal(build({ ai: [], photos: photos(4) }).insets, undefined);
  const spec = build({ name: "" , price: ""});
  // Only the proof card's label.
  assert.deepEqual(spec.texts.map((t) => t.text), ["GERÇEK FOTO"]);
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
