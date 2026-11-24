// Sample products (Örnek ürünler): files, deep link, every cut on one photo + its derived frames,
// the cut shortfall note, localized kaydirma labels, the fiyat price beat, Home and licences.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { SAMPLE_PRODUCTS, sampleProductById, sampleSources } from "./sample-products.ts";
import { editorialStart } from "./editorial-flow.ts";
import { specProblems } from "./product-templates.ts";
import {
  buildEditorialSpec as buildRawSpec,
  cutById,
  cutDuration,
  cutShortfall,
  editorialRoute,
  EDITORIAL_CUTS,
} from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import { setSprint4Native } from "./native-gate.ts";

// The split, grid and carousel-v2 cuts exist only with the sprint-4 native build.
setSprint4Native(true);

const dir = new URL("../assets/samples/", import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
const PHOTOS = ["p-main.jpg", "p-tight.jpg", "p-detail.jpg"];
const input = (over = {}) => ({
  ai: [null, null, null],
  photos: PHOTOS,
  cutouts: ["cut.png", null, null],
  name: "Deri Çanta",
  price: "1.249 TL",
  oldPrice: "1.499 TL",
  palette: "blush",
  music: null,
  watermark: false,
  quality: "720p",
  ...over,
});

test("six products, unique ids, sample=1 is not one of them", () => {
  assert.deepEqual(
    SAMPLE_PRODUCTS.map((p) => p.id),
    ["canta", "ayakkabi", "krem", "kahve", "taki", "mum"],
  );
  assert.equal(sampleProductById("1"), null);
  assert.equal(sampleProductById(undefined), null);
  for (const p of SAMPLE_PRODUCTS) {
    assert.ok(p.name.tr && p.name.en && p.price.tr.includes("TL"), p.id);
    assert.ok(EDITORIAL_CUTS.some((c) => c.id === p.cut), p.id + " cut");
  }
});

test("assets: photo + 2 derived frames under 400 KB, cut-out PNG with the catalogue's size", () => {
  for (const p of SAMPLE_PRODUCTS) {
    for (const f of [`${p.id}.jpg`, `${p.id}-2.jpg`, `${p.id}-3.jpg`]) {
      const size = fs.statSync(new URL(f, dir)).size;
      assert.ok(size > 20_000 && size < 400_000, `${f} ${size}`);
    }
    const png = fs.readFileSync(new URL(`${p.id}-cutout.png`, dir));
    assert.equal(png.readUInt32BE(16), p.cutout.width, p.id + " width");
    assert.equal(png.readUInt32BE(20), p.cutout.height, p.id + " height");
    assert.equal(png[25], 6, p.id + " is RGBA");
  }
});

test("deep link: a product id opens the editorial video on the sample; sample=1 keeps the lavender set", () => {
  assert.deepEqual(editorialStart({ sample: "krem", cut: "karusel" }, false), {
    editorial: true,
    sample: true,
    shots: false,
  });
  assert.deepEqual(editorialStart({ sample: "1" }, false), { editorial: false, sample: false, shots: false });
  assert.deepEqual(editorialStart({ sample: "1", editorial: "1" }, false), { editorial: true, sample: true, shots: false });
  assert.equal(editorialStart({ sample: "krem", draft: "x" }, false).editorial, false);
});

test("one photo + its two derived frames: every cut without an inset card renders as itself, in every shape", () => {
  for (const cut of EDITORIAL_CUTS) {
    if (cut.inset) {
      assert.deepEqual(cutShortfall(cut, input()), { need: "shots", count: 2 }, cut.id);
      continue;
    }
    assert.equal(cutShortfall(cut, input()), null, cut.id);
    for (const ratio of ["9:16", "4:5", "1:1"]) {
      const spec = buildEditorialSpec(input({ ratio }), cut);
      assert.deepEqual(specProblems(spec), [], `${cut.id} ${ratio}`);
      assert.equal(spec.duration, cutDuration(cut), `${cut.id} ${ratio} is not the signature cut`);
    }
  }
  for (const p of SAMPLE_PRODUCTS) assert.equal(cutShortfall(cutById(p.cut), input()), null, p.id);
});

test("LOOK V2: a sample is one photo; its default cut is a one-photo film of its own, with the file sizes it ships", () => {
  // krem no longer opens on a carousel of one jar, kahve no longer on a grid of one bag (LOOK-V2 10.1).
  assert.deepEqual(
    SAMPLE_PRODUCTS.map((p) => p.cut),
    // (canta opens in Retail and krem in Quiet, the families of their targets)
    ["stok", "pop", "sakin-luks", "kargo", "signature", "detay"],
  );
  for (const p of SAMPLE_PRODUCTS) {
    const sources = sampleSources(p);
    assert.equal(sources.independent, 1, p.id);
    // The sizes the caps are computed from are the bundled files' own.
    const png = fs.readFileSync(new URL(p.id + "-cutout.png", dir));
    assert.deepEqual(sources.sizes.cutout, { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }, p.id);
    const jpg = fs.readFileSync(new URL(p.id + ".jpg", dir));
    let at = 2;
    while (at < jpg.length && !(jpg[at] === 0xff && (jpg[at + 1] === 0xc0 || jpg[at + 1] === 0xc2))) at += 2 + jpg.readUInt16BE(at + 2);
    assert.deepEqual(sources.sizes.photos[0], { width: jpg.readUInt16BE(at + 7), height: jpg.readUInt16BE(at + 5) }, p.id);
    const inp = input({ ...sources, look: p.look });
    // (taki and mum: the cut-out cannot stand on a ground, so the photo plays as a card: the frame kit)
    assert.equal(editorialRoute(inp, cutById(p.cut)).route, p.card ? "kit" : "stage", p.id);
    assert.equal(editorialRoute(inp, cutById(p.cut)).cut.id, p.cut, p.id);
    // Every cut on a sample: its own length, no grid, carousel, split or card.
    for (const cut of EDITORIAL_CUTS) {
      const spec = buildEditorialSpec(inp, cut);
      assert.ok(spec.scenes.every((s) => s.mode === "cutout" || s.mode === "photo"), `${p.id} ${cut.id}`);
    }
  }
  // The editor, the posters and the previewer pass them.
  assert.match(read("../app/create.tsx"), /setDerived\(files\.slice\(1\)\)/);
  assert.match(read("../app/create.tsx"), /\.\.\.editorialSources,/);
  assert.match(read("./gallery-posters.ts"), /\.\.\.sampleSources\(product\),/);
});

test("a cut short of material says so (never silently the signature cut)", () => {
  assert.deepEqual(cutShortfall(cutById("kaydirma"), input({ photos: ["a.jpg"] })), { need: "images", count: 2 });
  assert.deepEqual(cutShortfall(cutById("karusel"), input({ photos: ["a.jpg", "b.jpg"] })), { need: "images", count: 3 });
  assert.deepEqual(cutShortfall(cutById("vitrin"), input({ photos: ["a.jpg"] })), { need: "images", count: 3 });
  assert.deepEqual(cutShortfall(cutById("kanit"), input()), { need: "shots", count: 2 });
  assert.equal(cutShortfall(cutById("signature"), input({ photos: ["a.jpg"] })), null);
  assert.match(read("./studio/editorial-panel.tsx"), /testID="editorial-cut-short"/);
  assert.match(read("../app/create.tsx"), /short=\{cutShortfall\(/);
});

test("the saving line follows the language (pattern labels.discount); the default stays Turkish", () => {
  setSprint4Native(true);
  try {
    const cut = cutById("signature");
    const saving = (labels) =>
      buildEditorialSpec(input({ labels }), cut)
        .texts.filter((t) => /\d/.test(t.text) && /%/.test(t.text))
        .map((t) => t.text);
    // 1.249 TL after 1.499 TL: round((1 - 1249 / 1499) * 100) = 17.
    assert.deepEqual(saving(undefined), ["%17 İNDİRİM"]);
    assert.deepEqual(saving({ discount: "{0}% off" }), ["17% OFF"]);
    assert.deepEqual(saving({ discount: "-{0} %" }), ["-17 %"]);
  } finally {
    setSprint4Native(false);
  }
});

test("fiyat: the struck old price opens the price scene, the price lands 0.3 s later, both stay to its end", () => {
  const spec = buildEditorialSpec(input(), cutById("fiyat"));
  const price = spec.texts.find((t) => t.text === "1.249 TL" && t.size >= 0.15);
  const old = spec.texts.find((t) => t.text === "1.499 TL");
  assert.ok(old.strike);
  assert.ok(old.start < price.start && price.start - old.start <= 1, "the old price is read first");
  assert.equal(old.end, price.end);
  // (with full material the price scene is 2 s: the pictures are the film, and the chip carries the price on)
  assert.ok(old.end - old.start >= 1.6 && price.end - price.start >= 1.4, `${price.end - price.start} s`);
});

test("Home: the Örnek ürünler row, one Örnekle dene in the hero, testIDs per product", () => {
  const row = read("./studio/sample-products-row.tsx");
  assert.match(row, /testID="sample-products"/);
  assert.match(row, /"sample-product-" \+ product\.id/);
  assert.doesNotMatch(row, /Örnekle dene/);
  const home = read("../app/(tabs)/(studio)/index.tsx");
  assert.match(home, /<SampleProductsRow onSample=\{openSampleProduct\} \/>/);
  assert.match(home, /params: \{ sample: product\.id, editorial: "1", cut: product\.cut \}/);
  assert.match(home, /testID="sample-try"/);
});

test("gallery posters go round the lavender set and the six products; inset cuts stay on the lavender set", () => {
  const src = read("./gallery-posters.ts");
  assert.match(src, /const GALLERY_REVISION = 13;/);
  assert.match(src, /null, "canta", "ayakkabi", "krem", "kahve", "taki", "mum"/);
  assert.match(src, /if \(cut\.inset\) return null;/);
});

test("licences: six sample photos with author, licence and source URL", () => {
  const src = read("./licenses.ts");
  const urls = src.match(/https:\/\/(unsplash|www\.pexels)\.com\/photo[^\s"]*/g) ?? [];
  assert.equal(urls.length, 6);
  for (const a of ["Irene Kredenets", "Valentin Ivantsov", "pmv chamara", "With Mahdy", "Peaky Frames", "Katrin Bolovtsova"])
    assert.match(src, new RegExp("Photo by " + a));
  assert.match(src, /license: "Unsplash License"/);
  assert.match(src, /license: "Pexels License"/);
  assert.match(read("./license-texts.ts"), /unsplash: \{/);
  assert.match(read("./license-texts.ts"), /pexels: \{/);
});

test("draft restore brings the brand logo back", () => {
  assert.match(read("../app/create.tsx"), /logo: kit\.logo/);
});

test("the workstation page is called Video Stüdyosu / Video Studio", () => {
  const src = read("../app/engine.tsx");
  assert.match(src, /title=\{t\("Video Stüdyosu", "Video Studio"\)\}/);
  assert.doesNotMatch(src, /AI Video Studio/);
});
