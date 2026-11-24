// Run with: node --test apps/mobile/src/*.test.mjs
// Small gaps closed on 2026-11-23: the strike price kept whole, the brand kit matching its logo
// file, the logo's real aspect in withLogo, sample products in seven languages, a sample link's own cut.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { kitForFiles, parseBrandKit, serializeBrandKit } from "./brand-kit.ts";
import { startCutId } from "./editorial-flow.ts";
import { DICTS } from "./i18n/index.ts";
import { LANGS } from "./i18n/lang.ts";
import { setSprint4Native, withLogo } from "./native-gate.ts";
import { specProblems, textHeight, textWidth } from "./product-templates.ts";
import { buildEditorialSpec as buildRawSpec, cutById, renderableCutId, SIGNATURE } from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import {
  SAMPLE_PRODUCTS,
  isSampleProductCopy,
  sampleProductName,
  sampleProductPrices,
} from "./sample-products.ts";

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
const RATIOS = ["9:16", "4:5", "1:1"];
const BASE = {
  ai: [null, null, null],
  photos: ["p-main.jpg", "p-tight.jpg", "p-detail.jpg"],
  cutouts: ["cut.png", null, null],
  name: "Lavanta Yağı",
  price: "349 TL",
  palette: "ivory",
  music: null,
  watermark: false,
  quality: "720p",
};
const build = (cut, over = {}) => buildEditorialSpec({ ...BASE, ...over }, cut);
const withGate = (on, fn) => {
  setSprint4Native(on);
  try {
    return fn();
  } finally {
    setSprint4Native(false);
  }
};

test("1. the strike price stays whole (no cut at 20 characters)", () => {
  const oldPrice = "1.499 TL yerine 1.249 TL"; // 24 characters: a 20 cut ended at "1.24"
  for (const ratio of RATIOS) {
    const spec = build(cutById("fiyat"), { price: "1.249 TL", oldPrice, ratio });
    const struck = spec.texts.filter((t) => t.strike);
    assert.deepEqual(struck.map((t) => t.text), [oldPrice], ratio);
    assert.deepEqual(specProblems(spec), [], ratio);
  }
});

test("2. brand kit: a logo whose file is gone is no logo; removing is stored at once", () => {
  const kit = { accent: "#D7263D", font: null, logo: "logo.png", logoSize: { width: 600, height: 200 } };
  assert.equal(kitForFiles(kit, true), kit);
  assert.deepEqual(kitForFiles(kit, false), { accent: "#D7263D", font: null, logo: null });
  // Nothing else in the kit: no kit at all.
  assert.equal(kitForFiles({ accent: null, font: null, logo: "logo.png" }, false), null);
  assert.equal(kitForFiles(null, false), null);
  const store = read("./brand-kit.ts");
  assert.match(store, /kitForFiles\(kit, !kit\.logo \|\| new File\(folder, kit\.logo\)\.exists\)/);
  // A kit from before logoSize (every 1.2.0 kit) is measured at load, so no caller checks a square.
  assert.match(store, /if \(!stored\?\.logo \|\| stored\.logoSize\) return stored;\s*const logoSize = await measureLogo\(/);
  // A failed copy never leaves the kit without its old file: copy, then drop, then rename.
  assert.match(store, /source\.copySync\(incoming\);\s*dropLogos\(\);\s*incoming\.moveSync\(/);
  assert.match(store, /saveBrandKit\(\{ \.\.\.\(stored \?\? EMPTY_BRAND_KIT\), logo: null \}\)/);
  const screen = read("../app/brand-kit.tsx");
  assert.match(screen, /edit\(\{ logo: null, logoSize: undefined \}\);\s*try \{\s*await removeBrandLogo\(\);/);
});

test("3a. brand kit: the logo's pixel size is stored with the logo only", () => {
  const kit = { accent: null, font: "modern", logo: "logo.png", logoSize: { width: 900, height: 300 } };
  assert.deepEqual(parseBrandKit(serializeBrandKit(kit)), kit);
  // A kit saved before the size was stored keeps working (no size).
  assert.deepEqual(parseBrandKit('{"accent":null,"font":"modern","logo":"logo.png"}'), {
    accent: null,
    font: "modern",
    logo: "logo.png",
  });
  for (const logoSize of [{ width: 0, height: 10 }, { width: "9", height: 9 }, { width: 9 }, null, 7])
    assert.equal(
      "logoSize" in parseBrandKit(JSON.stringify({ accent: null, font: null, logo: "logo.png", logoSize })),
      false,
    );
  assert.equal(serializeBrandKit({ ...kit, logo: null }).includes("logoSize"), false);
  assert.match(read("../app/brand-kit.tsx"), /Image\.getSize\(/);
  assert.match(read("../app/brand-kit.tsx"), /edit\(\{ logo: kit\.logo \?\? "logo\.png", logoSize \}\)/);
  assert.match(read("../app/create.tsx"), /logoUri, brandKit\?\.logoSize\)/);
  assert.match(read("../app/batch.tsx"), /logo, kit\?\.logoSize\)/);
});

test("3b. withLogo checks the logo's real box (top-left): a tall logo reaches lower, a wide one stays high", () =>
  withGate(true, () => {
    const base = build(SIGNATURE);
    const proto = base.texts[0];
    // One short text in the top-left corner, top edge at `edge` (frame heights).
    const at = (edge) => {
      const t = { ...proto, text: "AB", size: 0.04, fill: "", x: 0.12, start: 1, end: 3, y: 0.5 };
      assert.ok(t.x - textWidth(t) / 2 < 0.1, "inside the narrowest logo's width");
      return { ...base, texts: [{ ...t, y: edge + textHeight(t, "9:16") / 2 }] };
    };
    const uri = "file:///brand/logo.png";
    const tall = { width: 100, height: 300 };
    const wide = { width: 400, height: 100 };
    // 9:16, from 0.08 H down: the square logo ends at 0.142, the tall one at 0.266, the wide one at 0.095.
    const below = at(0.16);
    assert.ok(withLogo(below, uri).logo, "square (a kit without a size) is clear");
    assert.ok(withLogo(below, uri, { width: 512, height: 512 }).logo);
    assert.equal(withLogo(below, uri, tall).logo, undefined, "tall logo meets the text");
    const high = at(0.11);
    assert.equal(withLogo(high, uri).logo, undefined, "square meets the text");
    assert.ok(withLogo(high, uri, wide).logo, "a wide wordmark ends above it");
    // A broken size falls back to the square box.
    for (const bad of [null, undefined, { width: 0, height: 5 }, { width: 5, height: 0 }]) {
      assert.ok(withLogo(below, uri, bad).logo);
      assert.equal(withLogo(high, uri, bad).logo, undefined);
    }
    // The spec's logo entry itself never changes (Swift reads the PNG's own aspect).
    assert.deepEqual(withLogo(below, uri, wide).logo, { uri, corner: "tl", size: 0.11, opacity: 1 });
  }));

test("4. sample products: a name in each of the seven languages, TL in Turkish and $ elsewhere", () => {
  const OTHER = LANGS.filter((l) => l !== "tr" && l !== "en");
  for (const p of SAMPLE_PRODUCTS) {
    assert.equal(sampleProductName(p, "tr"), p.name.tr);
    assert.equal(sampleProductName(p, "en"), p.name.en);
    assert.match(sampleProductPrices(p, "tr").price, /^[\d.]+ TL$/);
    assert.match(sampleProductPrices(p, "tr").oldPrice, /^[\d.]+ TL$/);
    for (const lang of OTHER) {
      const name = sampleProductName(p, lang);
      assert.equal(name, DICTS[lang][p.name.tr], `${lang} ${p.id}: from the dictionary, not the English fallback`);
      assert.ok(name && name !== p.name.tr && name.length <= 20, `${lang} ${p.id}`);
    }
    for (const lang of LANGS.filter((l) => l !== "tr")) {
      // The app's sample money format outside Turkish (SAMPLE_COPY, the price placeholders).
      assert.deepEqual(sampleProductPrices(p, lang), { price: p.price.en, oldPrice: p.oldPrice.en }, lang);
      assert.match(sampleProductPrices(p, lang).price, /^\$\d+$/);
    }
    for (const lang of LANGS) {
      const name = sampleProductName(p, lang);
      const { price, oldPrice } = sampleProductPrices(p, lang);
      // Home's resume check knows the untouched sample in every language.
      assert.ok(isSampleProductCopy(name, price), `${lang} ${p.id}`);
      // The localized name renders in the product's own cut, every shape.
      withGate(true, () => {
        for (const ratio of RATIOS)
          assert.deepEqual(
            specProblems(build(cutById(p.cut), { name, price, oldPrice, ratio })),
            [],
            `${lang} ${p.id} ${ratio}`,
          );
      });
    }
  }
  assert.equal(isSampleProductCopy("Benim Çantam", "1.249 TL"), false);
  assert.equal(isSampleProductCopy("Ledertasche", "1.249 TL"), false, "another language's price");
  const row = read("./studio/sample-products-row.tsx");
  assert.match(row, /const name = sampleProductName\(product, lang\);/);
  assert.match(row, /accessibilityLabel=\{name \+ ", " \+ sampleProductPrices\(product, lang\)\.price\}/);
  assert.match(row, />\s*\{name\}\s*<\/Text>/);
  assert.match(read("../app/create.tsx"), /sampleProductName\(sampleProduct, lang\)/);
});

test("5. a sample link without a cut, or with an unknown one, opens the product's own cut", () => {
  for (const p of SAMPLE_PRODUCTS) {
    for (const cut of [undefined, "", "yok-boyle-kurgu"]) {
      assert.equal(startCutId({ sample: p.id, cut }), renderableCutId(p.cut), `${p.id} ${cut}`);
      withGate(true, () => assert.equal(startCutId({ sample: p.id, cut }), p.cut, `${p.id} ${cut}`));
    }
    // A cut the link names wins.
    assert.equal(startCutId({ sample: p.id, cut: "pop" }), "pop");
  }
  assert.equal(startCutId({ sample: "canta" }), "stok");
  assert.equal(startCutId({ sample: "ayakkabi" }), "pop");
  // kahve's own cut is kargo since LOOK V2 (a one-photo product never opens on a grid): the same on every binary.
  assert.equal(startCutId({ sample: "kahve" }), "kargo");
  withGate(true, () => assert.equal(startCutId({ sample: "kahve" }), "kargo"));
  assert.equal(startCutId({ sample: "krem" }), "sakin-luks");
  // sample=1 (lavender, the App Review path) and links without a sample: exactly renderableCutId(cut).
  for (const sample of ["1", undefined, "bilinmeyen"])
    for (const cut of [undefined, "pop", "vitrin", "yok-boyle-kurgu"]) {
      assert.equal(startCutId({ sample, cut }), renderableCutId(cut), `${sample} ${cut}`);
      withGate(true, () => assert.equal(startCutId({ sample, cut }), renderableCutId(cut)));
    }
  assert.match(read("../app/create.tsx"), /useState\(\(\) => startCutId\(params\)\)/);
});
