// Sample products (Örnek ürünler): files, deep link, every cut on one photo + its derived frames,
// the cut shortfall note, localized kaydirma labels, the fiyat price beat, Home and licences.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { SAMPLE_PRODUCTS, sampleProductById } from "./sample-products.ts";
import { editorialStart } from "./editorial-flow.ts";
import { specProblems } from "./product-templates.ts";
import {
  buildEditorialSpec,
  cutById,
  cutDuration,
  cutShortfall,
  EDITORIAL_CUTS,
} from "./recipes/editorial.ts";
import { DICTS } from "./i18n/index.ts";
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

test("a cut short of material says so (never silently the signature cut)", () => {
  assert.deepEqual(cutShortfall(cutById("kaydirma"), input({ photos: ["a.jpg"] })), { need: "images", count: 2 });
  assert.deepEqual(cutShortfall(cutById("karusel"), input({ photos: ["a.jpg", "b.jpg"] })), { need: "images", count: 3 });
  assert.deepEqual(cutShortfall(cutById("vitrin"), input({ photos: ["a.jpg"] })), { need: "images", count: 3 });
  assert.deepEqual(cutShortfall(cutById("kanit"), input()), { need: "shots", count: 2 });
  assert.equal(cutShortfall(cutById("signature"), input({ photos: ["a.jpg"] })), null);
  assert.match(read("./studio/editorial-panel.tsx"), /testID="editorial-cut-short"/);
  assert.match(read("../app/create.tsx"), /short=\{cutShortfall\(/);
});

test("kaydirma labels follow the language; the default stays Turkish", () => {
  const cut = cutById("kaydirma");
  const words = (labels) =>
    buildEditorialSpec(input({ labels }), cut)
      .texts.filter((t) => t.size === 0.052)
      .map((t) => t.text);
  assert.deepEqual(words(undefined), ["ÖNCE", "SONRA"]);
  for (const [before, after] of [
    ["VORHER", "NACHHER"],
    ["ANTES", "DESPUÉS"],
    ["AVANT", "APRÈS"],
    ["PRIMA", "DOPO"],
    ["ANTES", "DEPOIS"],
    ["BEFORE", "AFTER"],
  ])
    assert.deepEqual(words({ before, after }), [before, after]);
  assert.match(read("../app/create.tsx"), /labels: cutLabels\(t\),/);
  assert.match(read("./cut-ux.ts"), /before: t\("ÖNCE", "BEFORE"\),\s*after: t\("SONRA", "AFTER"\),/);
  assert.deepEqual(
    ["de", "es", "fr", "it", "pt-BR"].map((l) => [DICTS[l]["ÖNCE"], DICTS[l]["SONRA"]]),
    [
      ["VORHER", "NACHHER"],
      ["ANTES", "DESPUÉS"],
      ["AVANT", "APRÈS"],
      ["PRIMA", "DOPO"],
      ["ANTES", "DEPOIS"],
    ],
  );
});

test("fiyat: the struck old price stays next to the new price through the price beat (>= 3 s)", () => {
  const spec = buildEditorialSpec(input(), cutById("fiyat"));
  const price = spec.texts.find((t) => t.text === "1.249 TL" && !t.lockup);
  const old = spec.texts.find((t) => t.text === "1.499 TL");
  assert.ok(old.strike);
  assert.equal(old.start, price.start);
  assert.ok(old.end - old.start >= 3 && price.end - price.start >= 3, `${old.end - old.start} s`);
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
  assert.match(src, /const GALLERY_REVISION = 9;/);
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
