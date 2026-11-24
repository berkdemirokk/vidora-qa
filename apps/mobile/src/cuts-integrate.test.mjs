// Sprint 4 integration: the Sprint 4 native gate, the before/after (kaydirma) and grid (vitrin)
// cuts, karusel v2, the struck old price, the brand logo and the seasonal particles.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  EDITORIAL_CUTS,
  SIGNATURE,
  availableCuts,
  buildEditorialSpec as buildRawSpec,
  cutDuration,
  cutShortfall,
  cutWindows,
  cutById,
  renderableCutId,
} from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import { boxOf } from "./recipes/look.ts";
import { assertLookTexts, ladderOf } from "./test-support/look-v2.mjs";
import { sampleProductById } from "./sample-products.ts";
import { textHalfHeight, estimateLines, luminance, ratioLayout } from "./recipes/build.ts";
import { KARUSEL_CUT } from "./recipes/cuts/karusel.ts";
import { REKLAM_KURULU_NOTE } from "./recipes/cuts/kaydirma.ts";
import { usedTextFields } from "./recipes/index.ts";
import { gridCells, specProblems, textWidth } from "./product-templates.ts";
import { sprint4Native, setSprint4Native, textCap, withLogo } from "./native-gate.ts";
import { SEASON_PACKS, dressSpec } from "./seasons.ts";
import { BATCH_CUTS } from "./batch-cuts.ts";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const AI = ["ai-context.jpg", "ai-hand.jpg", "ai-macro.jpg"];
const BASE = {
  ai: AI,
  photos: ["photo-0.jpg", "photo-1.jpg"],
  cutouts: [],
  name: "Lavanta Yağı",
  price: "349 TL",
  palette: "ivory",
  music: null,
  watermark: false,
  quality: "1080p",
};
const RATIOS = ["9:16", "4:5", "1:1"];
const build = (cut, over = {}) => buildEditorialSpec({ ...BASE, ...over }, cut);
const withGate = (on, fn) => {
  setSprint4Native(on);
  try {
    return fn();
  } finally {
    setSprint4Native(false);
  }
};

test("gate off (an old native build): new cuts hidden and built as the signature cut, nothing opt-in", () => {
  assert.equal(sprint4Native(), false);
  assert.equal(textCap(), 6);
  const ids = availableCuts().map((c) => c.id);
  assert.ok(!ids.includes("kaydirma") && !ids.includes("vitrin"));
  assert.equal(ids.length, EDITORIAL_CUTS.length - 2);
  assert.deepEqual(build(cutById("kaydirma")), build(SIGNATURE));
  assert.deepEqual(build(cutById("vitrin")), build(SIGNATURE));
  // The cut stays findable (a draft that names it opens).
  assert.equal(cutById("vitrin").id, "vitrin");
  assert.equal(build(KARUSEL_CUT).scenes[0].carouselVersion, undefined);
  assert.equal(withLogo(build(SIGNATURE), "file:///logo.png").logo, undefined);
  const pack = SEASON_PACKS[0];
  assert.equal(dressSpec(build(cutById(pack.cut)), pack, "tr").particles, undefined);
});

test("gate on: every cut is available, 12 texts", () =>
  withGate(true, () => {
    assert.equal(availableCuts().length, EDITORIAL_CUTS.length);
    assert.equal(textCap(), 12);
  }));

for (const ratio of RATIOS)
  test(`kaydirma ${ratio}: two looks, a divider across the whole frame, numbers and no claim (LOOK V2 13)`, () =>
    withGate(true, () => {
      const kaydirma = cutById("kaydirma");
      const spec = build(kaydirma, { ratio, cutouts: ["cutout.png"], oldPrice: "449 TL", cta: "Hemen sipariş ver" });
      assert.deepEqual(specProblems(spec), []);
      const w = cutWindows(kaydirma);
      // (the price lands 0.3 s into its scene)
      assert.deepEqual([w.hook, ...w.price, w.landing, w.end], [1.8, 4.8, 7.5, 5.1, 7.5]);
      // The hook, the split, a second pair (four pictures or more), the price scene, the end card.
      assert.deepEqual(spec.scenes.map((x) => [x.start, x.mode]), [[0, "cutout"], [1.8, "split"], [3.6, "split"], [4.8, "cutout"], [7.5, "cutout"]]);
      const s = spec.scenes[1];
      // the seller's own two photos, never an AI shot
      assert.deepEqual(s.images, ["photo-0.jpg", "photo-1.jpg"]);
      // The divider comes to the middle in 0.8 s and rests there: two looks side by side, not a wipe.
      assert.deepEqual([s.dividerAt, s.dividerDuration, s.dividerTo], [0, 0.8, 0.5]);
      // The second pair: the next two pictures of the material, on a hard cut.
      const second = spec.scenes[2];
      assert.equal(second.images.length, 2);
      assert.ok(second.images.every((u) => !s.images.includes(u)), "two more looks");
      assert.deepEqual([second.transition.kind, second.dividerTo], ["cut", 0.5]);
      // No claim, no caution, no small print: two numbers.
      const said = spec.texts.map((t) => t.text);
      for (const word of ["ÖNCE", "SONRA", "BEFORE", "AFTER", REKLAM_KURULU_NOTE]) assert.ok(!said.includes(word), word);
      assert.equal(kaydirma.notes, undefined);
      const one = spec.texts.find((t) => t.text === "01"), two = spec.texts.find((t) => t.text === "02");
      assert.ok(one && two && one.fill && two.fill, ratio);
      assert.ok(one.x > 0.6 && two.x < 0.4 && one.y === two.y && one.y > 0.55);
      // Where the divider is at `t` (the renderer's inOut ease).
      const at = (t) => {
        const u = Math.max(0, Math.min(1, (t - s.start - s.dividerAt) / s.dividerDuration));
        return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      };
      // "01" (the first picture, right) through the whole scene: the divider stops short of it;
      // "02" (the second, left) once the line has passed x 0.40. "03" / "04" on the second pair.
      assert.deepEqual([one.start, one.animation, one.end], [1.8, "cut", 3.6]);
      assert.ok(Math.abs(at(two.start) * s.dividerTo - 0.4) < 0.01, `02 starts with the divider at ${at(two.start) * s.dividerTo}`);
      assert.equal(two.end, 3.6);
      // (they come last in the ladder: with the old price, the saving and the call line there is one place left)
      const three = spec.texts.find((t) => t.text === "03");
      assert.ok(three && three.x > 0.6 && three.end === 4.8);
      // The name only in the hook and on the end card; the chip from the split on.
      const l = ladderOf(spec, kaydirma, { name: "Lavanta Yağı", price: "349 TL" });
      assert.ok(l.hookName.every((t) => t.end === 1.8) && l.endName);
      assert.deepEqual(l.chips.map((t) => [t.start, t.end]), [[1.8, 4.8]]);
      assertLookTexts(spec, ratio);
      assert.ok(spec.texts.length <= 12);
    }));

test("kaydirma: one photo and no AI shot is too little: its one-photo film, never a split", () =>
  withGate(true, () => {
    const spec = build(cutById("kaydirma"), { photos: ["photo-0.jpg"], ai: [null, null, null] });
    assert.equal(spec.duration, cutDuration(cutById("kaydirma")));
    assert.ok(spec.scenes.every((s) => s.mode === "photo" || s.mode === "cutout"));
    assert.deepEqual(cutShortfall(cutById("kaydirma"), { photos: ["photo-0.jpg"], ai: [null, null, null] }), { need: "images", count: 2 });
    // two photos, no AI: still the split
    const two = build(cutById("kaydirma"), { ai: [null, null, null] });
    assert.deepEqual(two.scenes.find((x) => x.mode === "split").images, ["photo-0.jpg", "photo-1.jpg"]);
  }));

for (const ratio of RATIOS)
  test(`vitrin ${ratio}: with a price list the collage is not cut for a price scene and carries a pill in each cell`, () =>
    withGate(true, () => {
      const spec = build(cutById("vitrin"), { ratio, price: "199 / 249 / 299 / 349" });
      assert.deepEqual(specProblems(spec), []);
      const s = spec.scenes[1];
      // 2.7 s of collage, then (no cut-out here) its last picture full frame: nothing stands frozen.
      assert.deepEqual([s.start, s.mode, spec.scenes[2].start, spec.scenes[2].mode, spec.scenes[2].image], [1.2, "grid", 3.9, "photo", s.images[3]]);
      assert.equal(s.images.length, 4);
      // With a price per cell the cells come in half a second apart, each with its price.
      assert.equal(s.gridStagger, 0.5);
      const [w, h] = ratio.split(":").map(Number);
      const cells = gridCells(4, s.gridGap, w / h);
      const pills = spec.texts.filter((t) => t.fill === "#101010");
      assert.deepEqual(pills.map((t) => t.text), ["199", "249", "299", "349"]);
      pills.forEach((t, i) => {
        const c = cells[i];
        assert.ok(t.x > c.x && t.x < c.x + c.w, `x of pill ${i}`);
        assert.ok(t.y > c.y && t.y < c.y + c.h, `y of pill ${i}`);
        // In with its cell, out with the collage.
        assert.ok(t.start >= 1.2 + i * 0.5 && t.start < 3.2 && t.end === 3.9 && t.size >= 0.045);
      });
      // With a cut-out the product takes the rest of the slot (no price scene without a hero price).
      const staged = build(cutById("vitrin"), { ratio, price: "199 / 249 / 299 / 349", cutouts: ["cutout.png"] });
      assert.deepEqual(specProblems(staged), []);
      assert.deepEqual(staged.scenes.slice(1, 4).map((x) => [x.start, x.mode]), [[1.2, "grid"], [3.9, "cutout"], [5.4, "photo"]]);
      for (const t of staged.texts.filter((x) => x.fill === "#101010")) assert.equal(t.end, 3.9);
      // Several prices: no single price line, no hero, no chip, no plate over the pills.
      assert.ok(!spec.texts.some((t) => t.text.includes("/")));
      assert.ok(!spec.texts.some((t) => t.start === 1.8));
      assert.ok(spec.texts.length <= 12);
    }));

for (const ratio of RATIOS)
  test(`vitrin ${ratio}: hook, collage with the name on the crossing, price scene, four pictures full frame, end card (LOOK V2 13)`, () =>
    withGate(true, () => {
      const vitrin = cutById("vitrin");
      const spec = build(vitrin, { ratio, cutouts: ["cutout.png"], photos: ["p1", "p2", "p3", "p4"] });
      assert.deepEqual(specProblems(spec), []);
      assert.ok(!spec.texts.some((t) => t.fill === "#101010"));
      const l = ladderOf(spec, vitrin, { name: "Lavanta Yağı", price: "349 TL" });
      assert.ok(l.hero && l.hero.font === "impact" && l.endPrice);
      // (0.3 s into its scene)
      assert.equal(l.hero.start, 3.3);
      assert.deepEqual(
        spec.scenes.map((s) => [s.start, s.mode]),
        [[0, "cutout"], [1.2, "grid"], [3, "cutout"], [5.4, "photo"], [6, "photo"], [6.6, "photo"], [7.2, "photo"], [7.5, "cutout"]],
      );
      const grid = spec.scenes[1];
      // Bright tiles on a pale ground.
      assert.equal(grid.shade, undefined);
      assert.ok(luminance(grid.background.top) >= 0.7 && grid.background.top === grid.background.bottom);
      assert.deepEqual([grid.gridGap, grid.gridCorner, grid.gridStagger], [0.03, 0.06, 0.07]);
      // The four pictures of the collage, full frame, on hard cuts, never closer than 1.08 of the shape's zoom.
      assert.deepEqual(spec.scenes.slice(3, 7).map((s) => s.image), grid.images);
      for (const s of spec.scenes.slice(3, 7)) {
        assert.equal(s.transition.kind, "cut");
        assert.ok(s.keys[0].scale !== s.keys.at(-1).scale, "it moves");
      }
      // The name on a plate over the crossing of the gutters: it covers the seam instead of crossing it.
      const [w, h] = ratio.split(":").map(Number);
      const cells = gridCells(4, grid.gridGap, w / h);
      const plate = spec.texts.find((t) => t.start === 1.8 && t.fill);
      assert.ok(plate, "plate");
      assert.deepEqual([plate.text, plate.font, plate.animation, plate.end], ["LAVANTA YAĞI", "impact", "pop", 3]);
      const b = boxOf(plate, ratioLayout(ratio));
      const crossX = (cells[0].x + cells[0].w + cells[1].x) / 2, crossY = (cells[0].y + cells[0].h + cells[2].y) / 2;
      // With the price on a pill under it (a chip top-right lay on the bottle of that cell): the pair is centred on the crossing.
      const tag = spec.texts.find((t) => t.start === 1.8 && t.fill && t.text === "349 TL");
      assert.ok(tag && tag.end === 3 && tag.x === plate.x && tag.y > plate.y, "the price under the name");
      const tb = boxOf(tag, ratioLayout(ratio));
      assert.ok(Math.abs((plate.x ?? 0.5) - crossX) < 1e-3 && Math.abs((plate.y - b.h / 2 + tag.y + tb.h / 2) / 2 - crossY) < 0.01, `${plate.x} ${plate.y}`);
      // The pair covers the crossing and reaches into all four cells.
      assert.ok(b.w / 2 > cells[1].x - crossX && plate.y - b.h / 2 < crossY && tag.y + tb.h / 2 > crossY, `${b.w} x ${b.h}`);
      assert.equal(b.lines, 1);
      // No chip over the collage; the chip over the four solos.
      assert.deepEqual(l.chips.filter((t) => t !== tag).map((t) => [t.start, t.end]).sort(), [[5.4, 7.5]]);
    }));

test("vitrin: cells repeat the pool when there are 3 distinct images, fewer falls back", () =>
  withGate(true, () => {
    const three = build(cutById("vitrin"), { photos: ["a.jpg"], ai: ["b.jpg", "c.jpg", null] });
    const grid = three.scenes.find((s) => s.mode === "grid");
    assert.equal(new Set(grid.images).size, 3);
    const two = build(cutById("vitrin"), { photos: ["a.jpg"], ai: ["b.jpg", null, null] });
    assert.ok(!two.scenes.some((s) => s.mode === "grid"));
  }));

test("karusel v2: the new field only on the carousel scenes, the scenes otherwise identical to the old spec", () => {
  const old = build(KARUSEL_CUT);
  const v2 = withGate(true, () => build(KARUSEL_CUT));
  assert.equal(old.scenes[0].carouselVersion, undefined);
  assert.deepEqual(v2.scenes.filter((s) => s.layout === "carousel").map((s) => s.carouselVersion), [2]);
  assert.deepEqual(specProblems(v2), []);
  // Proof: with the field stripped the v2 scenes equal the old ones (the old spec renders as before).
  const stripped = structuredClone(v2.scenes);
  for (const s of stripped) delete s.carouselVersion;
  assert.deepEqual(stripped, old.scenes);
  assert.equal(v2.scenes[0].images.length, 7);
  assert.equal(v2.scenes[0].step, 60 / 84);
});

test("the old price is struck in every cut that has one; fiyat keeps it on the old binary's six texts too", () => {
  const fiyat = cutById("fiyat");
  // The Eski fiyat field and the call line show for every editorial video.
  assert.deepEqual(usedTextFields(null, true), ["name", "price", "oldPrice", "cta"]);
  const spec = build(fiyat, { oldPrice: "449 TL" });
  assert.deepEqual(specProblems(spec), []);
  const w = cutWindows(fiyat);
  const [price, old] = ["349 TL", "449 TL"].map((x) => spec.texts.find((t) => t.text === x && t.start < w.end));
  assert.equal(old.strike, true);
  assert.ok(old.y < price.y && old.size < price.size, "above the price, smaller");
  assert.deepEqual([old.start, old.end], w.price);
  assert.equal(spec.texts.filter((t) => t.strike).length, 1);
  assert.ok(spec.texts.length <= 6);
  assert.ok(!build(fiyat).texts.some((t) => t.strike));
  // The other cuts: the sixth text is the chip on the old binary, the old price joins on the next build.
  assert.ok(!build(SIGNATURE, { oldPrice: "449 TL" }).texts.some((t) => t.strike));
  withGate(true, () => {
    const texts = build(SIGNATURE, { oldPrice: "449 TL" }).texts;
    assert.ok(texts.filter((t) => t.strike && t.text === "449 TL").length >= 1);
    // The saving, worded from the two prices: round((1 - 349 / 449) * 100) = 22.
    assert.ok(texts.some((t) => t.text === "%22 İNDİRİM"));
  });
});

test("brand logo: multi-scene editorial spec only, valid, top-left (LOOK V2 8.5)", () => {
  const base = build(SIGNATURE);
  assert.equal(withLogo(base, null).logo, undefined);
  withGate(true, () => {
    // `logo: true` tells the builder the corner is taken: its stacks start under the logo.
    const made = build(SIGNATURE, { logo: true });
    const out = withLogo(made, "file:///brand/logo.png");
    assert.deepEqual(out.logo, { uri: "file:///brand/logo.png", corner: "tl", size: 0.11, opacity: 1 });
    assert.deepEqual(specProblems(out), []);
    assert.equal(withLogo({ ...made, scenes: undefined }, "file:///l.png").logo, undefined);
    assert.equal(withLogo(made, "").logo, undefined);
    // A spec built without it has its name where the logo goes: no logo, never a logo on the name.
    assert.equal(withLogo(build(SIGNATURE), "file:///brand/logo.png").logo, undefined);
  });
});

test("seasonal packs: particles only with the Sprint 4 native build", () => {
  for (const pack of SEASON_PACKS) {
    const base = build(cutById(pack.cut), { palette: pack.palette });
    assert.equal(dressSpec(base, pack, "tr").particles, undefined, pack.id);
    withGate(true, () => {
      const out = dressSpec(base, pack, "tr");
      // Half as many, larger: confetti, not sensor noise (LOOK V2 14).
      assert.deepEqual(out.particles, { ...pack.particles, count: Math.round(pack.particles.count / 2), size: 1.4 }, pack.id);
      assert.deepEqual(specProblems(out), [], pack.id);
    });
  }
});

test("a batch never offers the before/after or grid cuts (no second image)", () => {
  assert.ok(BATCH_CUTS.every((c) => !c.needs));
});

test("wiring: gate from native, logo on single and batch, cuts listed from availableCuts, no open markers", () => {
  assert.match(read("./product.ts"), /setSprint4Native\(native\?\.sprint4Features\?\.\(\) === true\)/);
  assert.match(read("../modules/karevia-editor/ios/KareviaProductModule.swift"), /Function\("sprint4Features"\)/);
  assert.match(read("../app/create.tsx"), /withLogo\(dressSpec\(/);
  assert.match(read("../app/create.tsx"), /brandLogoUri\(brandKit\)/);
  assert.match(read("../app/batch.tsx"), /withLogo\(buildEditorialSpec\(/);
  assert.match(read("../app/batch.tsx"), /brandLogoUri\(kit\)/);
  assert.match(read("./studio/editorial-panel.tsx"), /availableCuts\(\)\.map/);
  for (const f of [
    "../app/create.tsx",
    "../app/batch.tsx",
    "./product.ts",
    "./caption.ts",
    "./batch-cuts.ts",
    "./recipes/cuts/fiyat.ts",
  ])
    assert.doesNotMatch(read(f), /sprint4-integrate/, f);
});

test("vitrin: seller photos fill the cells first, a repeated photo gets one price", () =>
  withGate(true, () => {
    const four = build(cutById("vitrin"), { photos: ["p1", "p2", "p3", "p4"], price: "199 / 249 / 299 / 349" });
    assert.deepEqual(four.scenes.find((x) => x.mode === "grid").images, ["p1", "p2", "p3", "p4"]);
    const three = build(cutById("vitrin"), { photos: ["p1", "p2", "p3"], ai: [null, null, null], price: "199 / 249 / 299 / 349" });
    assert.equal(three.texts.filter((t) => /^\d{3}$/.test(t.text)).length, 3);
    // "99 TL / adet" stays one price line, not two pills
    const one = build(cutById("vitrin"), { photos: ["p1", "p2", "p3", "p4"], price: "99 TL / adet" });
    assert.ok(one.texts.some((t) => t.text === "99 TL / adet"));
  }));

test("the logo's corner is free in every cut and shape when the builder knows about it (photo card, split and grid cuts too)", () =>
  withGate(true, () => {
    for (const cut of EDITORIAL_CUTS)
      for (const ratio of RATIOS)
        for (const over of [{}, { oldPrice: "449 TL", cta: "Hemen sipariş ver", cutouts: ["cutout.png"] }]) {
          const spec = withLogo(build(cut, { ratio, logo: true, ...over }), "file:///l.png");
          assert.ok(spec.logo, `${cut.id} ${ratio}`);
          assert.deepEqual(specProblems(spec), [], `${cut.id} ${ratio}`);
        }
  }));

test("a cut this binary cannot render opens as the signature cut (sample kahve, links, drafts)", () => {
  // (kahve opens with kargo since LOOK V2: a one-photo product never opens on a grid)
  assert.equal(sampleProductById("kahve").cut, "kargo");
  assert.equal(renderableCutId("vitrin"), "signature");
  assert.equal(renderableCutId("kaydirma"), "signature");
  assert.equal(renderableCutId("karusel"), "karusel");
  assert.equal(renderableCutId(undefined), "signature");
  withGate(true, () => assert.equal(renderableCutId("vitrin"), "vitrin"));
  // startCutId (editorial-flow.ts) resolves the link's cut through renderableCutId.
  assert.match(read("../app/create.tsx"), /useState\(\(\) => startCutId\(params\)\)/);
  assert.match(read("../app/create.tsx"), /setCutId\(renderableCutId\(state\.editorialCut\)\)/);
});

test("the price line keeps a multi-price list whole (no cut mid-number)", () => {
  for (const price of ["199 / 249 / 299 / 349", "199 TL / 249 TL / 299 TL / 349 TL"])
    for (const ratio of RATIOS) {
      const spec = build(SIGNATURE, { price, ratio });
      assert.ok(spec.texts.some((t) => t.text === price), `${price} ${ratio}`);
      assert.ok(!spec.texts.some((t) => t.text !== price && price.startsWith(t.text) && t.text.length > 3), price);
    }
});

test("withLogo: one-frame flash letters do not count; a tall logo that reaches into the name drops out", () =>
  withGate(true, () => {
    // doruk's one-frame flash letters cover the frame on purpose
    assert.ok(withLogo(build(cutById("doruk"), { logo: true }), "file:///l.png").logo);
    // The stacks start under a square logo; one three times as tall meets the name.
    assert.equal(withLogo(build(cutById("neden"), { logo: true }), "file:///l.png", { width: 100, height: 300 }).logo, undefined);
  }));

test("off-centre titles stay inside the frame with an unevenly wrapped long name", () => {
  const name = "İŞĞÜÖÇ Doğal Lavanta Yağı Şişesi Çiçekli";
  for (const id of ["neden", "kargo", "karusel"])
    for (const ratio of RATIOS)
      for (const t of build(cutById(id), { name, ratio }).texts) {
        const x = t.x ?? 0.5, half = textWidth(t) / 2;
        assert.ok(x - half >= 0 && x + half <= 1, `${id} ${ratio} ${t.text} ${x}`);
      }
});

test("season hook: feed shapes keep it inside FEED_BAND at the feed type size", () => {
  const pack = SEASON_PACKS.find((p) => p.id === "yilbasi");
  for (const ratio of ["4:5", "1:1"]) {
    const spec = dressSpec(build(cutById("lookbook"), { ratio, reserve: 1 }), pack, "tr");
    const hook = spec.texts[spec.texts.length - 1];
    assert.equal(hook.text, pack.hook.tr);
    const layout = ratioLayout(ratio);
    assert.equal(hook.size, Math.round(0.06 * layout.text * 10000) / 10000);
    const half = textHalfHeight(estimateLines(hook.text, hook.size), hook.size, false, layout.tall);
    assert.ok(hook.y - half >= 0.08 - 1e-9, ratio);
  }
  const tall = dressSpec(build(cutById("lookbook"), { reserve: 1 }), pack, "tr");
  assert.equal(tall.texts[tall.texts.length - 1].y, 0.1);
  // The name's stack starts under the hook line (LOOK V2 5.4: 0.155 with a season line above).
  const name = tall.texts[0];
  assert.ok(name.start === 0 && name.y - boxOf(name, ratioLayout("9:16")).h / 2 >= 0.155 - 1e-3);
});

test("yorum: the photo card sits top-left with the price on its lower edge, inside the frame in every shape (LOOK V2 13)", () => {
  const yorum = cutById("yorum");
  for (const ratio of RATIOS) {
    const size = { width: 1200, height: 1500 };
    const spec = build(yorum, { ratio, cutouts: ["cutout.png"], sizes: { photos: [size, size] } });
    assert.deepEqual(specProblems(spec), [], ratio);
    assert.deepEqual(cutWindows(yorum).price, [5.6, 8.4]);
    assert.ok(spec.insets.length <= 2);
    const [ins] = spec.insets;
    assert.deepEqual([ins.uri, ins.start, ins.end, ins.rotation, ins.corner, ins.shadow], ["photo-0.jpg", 1.6, 5.6, -5, 0.08, 0.7]);
    const [w, h] = ratio.split(":").map(Number);
    const tall = ins.width * 1.25 * (w / h);
    const box = [ins.x - ins.width / 2, ins.x + ins.width / 2, ins.y - tall / 2, ins.y + tall / 2];
    if (ratio === "9:16") assert.ok(box[0] >= 0.07 && box[1] <= 0.45 && box[2] >= 0.1 && box[3] <= 0.36, box.join(" "));
    else assert.ok(box[0] >= 0 && box[1] <= 1 && box[2] >= 0.08 && box[3] <= 0.92, ratio + " " + box.join(" "));
    // The card says the price: the chip of its stretch sits on its lower edge. Never worded as a review.
    const chip = spec.texts.find((t) => t.text === "349 TL" && t.start === 1.6);
    assert.ok(chip && chip.fill && chip.end === 5.6, ratio);
    assert.ok(Math.abs(chip.y - (box[3] - 0.01)) < 1e-3 && chip.x > box[0] && chip.x < box[1], `${ratio} chip at ${chip.x} ${chip.y}`);
    // Only AI shots play under the card: it is never on top of its own picture.
    for (const sc of spec.scenes) if (sc.start >= 1.6 && sc.start < 5.6) assert.ok(AI.includes(sc.image), sc.image);
  }
});
