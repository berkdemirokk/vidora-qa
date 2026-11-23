// Sprint 4 integration: the Sprint 4 native gate, the before/after (kaydirma) and grid (vitrin)
// cuts, karusel v2, the struck old price, the brand logo and the seasonal particles.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  EDITORIAL_CUTS,
  SIGNATURE,
  availableCuts,
  buildEditorialSpec,
  cutById,
  renderableCutId,
} from "./recipes/editorial.ts";
import { sampleProductById } from "./sample-products.ts";
import { textHalfHeight, estimateLines, ratioLayout } from "./recipes/build.ts";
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
  test(`kaydirma ${ratio}: split scene, ÖNCE right, SONRA left, caution at the bottom`, () =>
    withGate(true, () => {
      const spec = build(cutById("kaydirma"), { ratio });
      assert.deepEqual(specProblems(spec), []);
      assert.equal(spec.scenes.length, 1);
      const [s] = spec.scenes;
      assert.equal(s.mode, "split");
      // before/after = the seller's own two photos, never an AI shot
      assert.deepEqual(s.images, ["photo-0.jpg", "photo-1.jpg"]);
      assert.equal(s.image, "photo-0.jpg");
      assert.equal(s.dividerTo, 0.5);
      assert.ok(s.dividerAt + s.dividerDuration <= spec.duration);
      const by = Object.fromEntries(spec.texts.map((t) => [t.text, t]));
      assert.ok(by["ÖNCE"].x > 0.5 && by["SONRA"].x < 0.5);
      // SONRA (left) is revealed once the divider has passed its centre: x(t) = to * inOut(p).
      const inOut = (q) => (q < 0.5 ? 2 * q * q : 1 - 2 * (1 - q) * (1 - q));
      const at = (t) => s.dividerTo * inOut(Math.min(1, Math.max(0, (t - s.dividerAt) / s.dividerDuration)));
      assert.ok(at(by["SONRA"].start) >= by["SONRA"].x - 0.01, "SONRA starts after its side is revealed");
      assert.ok(at(spec.duration) <= by["ÖNCE"].x - 0.2, "ÖNCE side is never covered");
      const note = by[REKLAM_KURULU_NOTE];
      assert.ok(note, "caution line");
      assert.equal(note.text, "Görseller temsilidir; sonuçlar kişiden kişiye değişebilir.");
      assert.ok(note.size >= 0.02 && note.size <= 0.03 && note.y >= 0.85);
      assert.ok(spec.texts.length <= 6);
      for (const t of spec.texts) assert.ok(t.end <= spec.duration + 1e-9);
    }));

test("kaydirma: one photo and no AI shot is too little (signature cut)", () =>
  withGate(true, () => {
    const spec = build(cutById("kaydirma"), { photos: ["photo-0.jpg"], ai: [null, null, null] });
    assert.deepEqual(spec, build(SIGNATURE, { photos: ["photo-0.jpg"], ai: [null, null, null] }));
    // two photos, no AI: still a before/after
    const two = build(cutById("kaydirma"), { ai: [null, null, null] });
    assert.deepEqual(two.scenes[0].images, ["photo-0.jpg", "photo-1.jpg"]);
  }));

for (const ratio of RATIOS)
  test(`vitrin ${ratio}: 2x2 grid with a price pill inside each cell`, () =>
    withGate(true, () => {
      const spec = build(cutById("vitrin"), { ratio, price: "199 / 249 / 299 / 349" });
      assert.deepEqual(specProblems(spec), []);
      const [s] = spec.scenes;
      assert.equal(s.mode, "grid");
      assert.equal(s.images.length, 4);
      assert.equal(s.gridStagger, 0.3);
      const [w, h] = ratio.split(":").map(Number);
      const cells = gridCells(4, s.gridGap, w / h);
      const pills = spec.texts.filter((t) => t.fill === "#101010");
      assert.deepEqual(pills.map((t) => t.text), ["199", "249", "299", "349"]);
      pills.forEach((t, i) => {
        const c = cells[i];
        assert.ok(t.x > c.x && t.x < c.x + c.w, `x of pill ${i}`);
        assert.ok(t.y > c.y && t.y < c.y + c.h, `y of pill ${i}`);
        assert.ok(t.start >= i * 0.3 && t.end <= spec.duration);
      });
      // Several prices: no single price line.
      assert.ok(!spec.texts.some((t) => t.text.includes("/")));
      assert.ok(spec.texts.length <= 6);
    }));

test("vitrin: one price stays the price line, no pills", () =>
  withGate(true, () => {
    const spec = build(cutById("vitrin"));
    assert.deepEqual(specProblems(spec), []);
    assert.deepEqual(spec.texts.map((t) => t.text), ["Lavanta Yağı", "349 TL"]);
    assert.ok(spec.texts.every((t) => t.fill === ""));
  }));

test("vitrin: cells repeat the pool when there are 3 distinct images, fewer falls back", () =>
  withGate(true, () => {
    const three = build(cutById("vitrin"), { photos: ["a.jpg"], ai: ["b.jpg", "c.jpg", null] });
    assert.equal(three.scenes[0].mode, "grid");
    assert.equal(new Set(three.scenes[0].images).size, 3);
    const two = build(cutById("vitrin"), { photos: ["a.jpg"], ai: ["b.jpg", null, null] });
    assert.notEqual(two.scenes[0].mode, "grid");
  }));

test("karusel v2: the new field only, everything else identical to the old spec", () => {
  const old = build(KARUSEL_CUT);
  const v2 = withGate(true, () => build(KARUSEL_CUT));
  assert.equal(old.scenes[0].carouselVersion, undefined);
  assert.equal(v2.scenes[0].carouselVersion, 2);
  assert.deepEqual(specProblems(v2), []);
  // Proof: with the field stripped the v2 spec equals the old one (the old spec renders as before).
  const stripped = structuredClone(v2);
  delete stripped.scenes[0].carouselVersion;
  assert.deepEqual(stripped, old);
  assert.equal(v2.scenes[0].images.length, 7);
  assert.equal(v2.scenes[0].step, 60 / 84);
});

test("fiyat strikes the old price under the price line; the field shows only for this cut", () => {
  const fiyat = cutById("fiyat");
  assert.deepEqual(usedTextFields(null, true, !!fiyat.strike), ["name", "price", "oldPrice"]);
  assert.deepEqual(usedTextFields(null, true, !!SIGNATURE.strike), ["name", "price"]);
  const spec = build(fiyat, { oldPrice: "449 TL" });
  assert.deepEqual(specProblems(spec), []);
  const [price, old] = ["349 TL", "449 TL"].map((x) => spec.texts.find((t) => t.text === x));
  assert.equal(old.strike, true);
  assert.ok(old.y > price.y && old.size < price.size);
  assert.equal(spec.texts.filter((t) => t.strike).length, 1);
  assert.ok(!build(fiyat).texts.some((t) => t.strike));
  assert.ok(!build(SIGNATURE, { oldPrice: "449 TL" }).texts.some((t) => t.strike));
});

test("brand logo: multi-scene editorial spec only, valid, bottom-left", () => {
  const base = build(SIGNATURE);
  assert.equal(withLogo(base, null).logo, undefined);
  withGate(true, () => {
    const out = withLogo(base, "file:///brand/logo.png");
    assert.deepEqual(out.logo, { uri: "file:///brand/logo.png", corner: "bl", size: 0.18, opacity: 1 });
    assert.deepEqual(specProblems(out), []);
    assert.equal(withLogo({ ...base, scenes: undefined }, "file:///l.png").logo, undefined);
    assert.equal(withLogo(base, "").logo, undefined);
  });
});

test("seasonal packs: particles only with the Sprint 4 native build", () => {
  for (const pack of SEASON_PACKS) {
    const base = build(cutById(pack.cut), { palette: pack.palette });
    assert.equal(dressSpec(base, pack, "tr").particles, undefined, pack.id);
    withGate(true, () => {
      const out = dressSpec(base, pack, "tr");
      assert.deepEqual(out.particles, pack.particles, pack.id);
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
    assert.deepEqual(four.scenes[0].images, ["p1", "p2", "p3", "p4"]);
    const three = build(cutById("vitrin"), { photos: ["p1", "p2", "p3"], ai: [null, null, null], price: "199 / 249 / 299 / 349" });
    assert.equal(three.texts.filter((t) => /^\d{3}$/.test(t.text)).length, 3);
    // "99 TL / adet" stays one price line, not two pills
    const one = build(cutById("vitrin"), { photos: ["p1", "p2", "p3", "p4"], price: "99 TL / adet" });
    assert.ok(one.texts.some((t) => t.text === "99 TL / adet"));
  }));

test("withLogo skips cuts whose bottom-left corner is used", () =>
  withGate(true, () => {
    for (const id of ["kanit", "kaydirma", "vitrin"])
      assert.equal(withLogo(build(cutById(id)), "file:///l.png").logo, undefined, id);
  }));

test("a cut this binary cannot render opens as the signature cut (sample kahve, links, drafts)", () => {
  assert.equal(sampleProductById("kahve").cut, "vitrin");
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

test("withLogo: no logo where a feed shape re-bands the title into its corner; 9:16 keeps it", () =>
  withGate(true, () => {
    for (const id of ["neden", "kargo"]) {
      assert.ok(withLogo(build(cutById(id), { ratio: "9:16" }), "file:///l.png").logo, id);
      for (const ratio of ["4:5", "1:1"])
        assert.equal(withLogo(build(cutById(id), { ratio }), "file:///l.png").logo, undefined, `${id} ${ratio}`);
    }
    // doruk's one-frame flash letters do not count
    assert.ok(withLogo(build(cutById("doruk")), "file:///l.png").logo);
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
    const spec = dressSpec(build(cutById("lookbook"), { ratio }), pack, "tr");
    const hook = spec.texts[spec.texts.length - 1];
    const layout = ratioLayout(ratio);
    assert.equal(hook.size, Math.round(0.06 * layout.text * 10000) / 10000);
    const half = textHalfHeight(estimateLines(hook.text, hook.size), hook.size, false, layout.tall);
    assert.ok(hook.y - half >= 0.08 - 1e-9, ratio);
  }
  const tall = dressSpec(build(cutById("lookbook")), pack, "tr");
  assert.equal(tall.texts[tall.texts.length - 1].y, 0.1);
});

test("yorum 1:1: the 9:16 photo card stays below the end lockup; 9:16 and 4:5 unchanged", () => {
  const card = (ratio) => build(cutById("yorum"), { ratio }).insets[0];
  assert.equal(card("9:16").width, 0.42);
  assert.equal(card("4:5").width, 0.42);
  const sq = card("1:1");
  assert.ok(sq.y - (sq.width * 16) / 9 / 2 > 0.31, `top ${sq.y - (sq.width * 16) / 9 / 2}`);
  assert.ok(sq.y + (sq.width * 16) / 9 / 2 <= 0.966);
});
