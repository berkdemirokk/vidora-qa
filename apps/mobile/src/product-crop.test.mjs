// look2("productCrop"): the photo-first card crops its photo round the product, only for a binary that
// reports the capability (Swift look2Features). Without it (1.2.0, December build) no field is sent.
import assert from "node:assert/strict";
import test from "node:test";
import { setLook2Native, setSprint4Native } from "./native-gate.ts";
import { EDITORIAL_CUTS, buildEditorialSpec, cutById, editorialRoute } from "./recipes/editorial.ts";
import { cardCrop } from "./recipes/photo-first.ts";
import { specProblems } from "./product-templates.ts";
import { SAMPLE_PRODUCTS, sampleSources } from "./sample-products.ts";

const OLD = ["textTiming", "shapes", "shake", "palette", "fade"];
const input = (p) => ({ ai: [null, null, null], photos: [p.id + ".jpg"], cutouts: [p.id + "-cutout.png"], name: p.name.tr, price: p.price.tr, oldPrice: p.oldPrice.tr, palette: "blush", ratio: "9:16", quality: "720p", ...sampleSources(p) });
function build(p, cut, caps, s4 = true) {
  setSprint4Native(s4);
  setLook2Native(caps);
  try {
    return buildEditorialSpec(input(p), cutById(cut));
  } finally {
    setSprint4Native(false);
    setLook2Native([]);
  }
}

test("productCrop: only with the capability, valid, and the card keeps today's film without it", () => {
  let sent = 0;
  for (const cut of EDITORIAL_CUTS) {
    for (const p of SAMPLE_PRODUCTS) {
      if (editorialRoute(input(p), cutById(cut.id)).route !== "lead") continue;
      for (const s4 of [false, true]) for (const caps of [[], OLD]) {
        const spec = build(p, cut.id, caps, s4);
        assert.ok(!spec.scenes.some((s) => "productCrop" in s), `${cut.id} ${p.id}: field without the capability`);
      }
      const on = build(p, cut.id, [...OLD, "productCrop"]);
      assert.deepEqual(specProblems(on), []);
      const crops = on.scenes.filter((s) => s.productCrop);
      sent += crops.length;
      for (const s of crops) assert.equal(s.mode, "cutout");
      // Same scenes and texts either way, only the card scenes differ.
      const off = build(p, cut.id, OLD);
      assert.equal(on.scenes.length, off.scenes.length);
      assert.deepEqual(on.texts, off.texts);
    }
  }
  assert.ok(sent > 0, "some film uses the crop");
});

test("cardCrop: centred on the subject, inside the picture, null when it would not crop", () => {
  const c = cardCrop({ x: 0.5, y: 0.6 }, { w: 0.45, h: 0.3 });
  assert.ok(c && c[0] >= 0 && c[1] >= 0 && c[0] + c[2] <= 1.0001 && c[1] + c[3] <= 1.0001);
  assert.deepEqual(cardCrop({ x: 0.1, y: 0.95 }, { w: 0.45, h: 0.45 }).slice(0, 2).map((v) => v >= 0), [true, true]);
  assert.equal(cardCrop({ x: 0.5, y: 0.5 }, { w: 1, h: 1 }), null);
});

test("specProblems rejects a bad productCrop", () => {
  const spec = build(SAMPLE_PRODUCTS.find((p) => p.id === "taki"), "kargo", [...OLD, "productCrop"]);
  const i = spec.scenes.findIndex((s) => s.productCrop);
  assert.ok(i >= 0);
  for (const bad of [[0, 0, 0.01, 1], [0.5, 0, 0.6, 1], [0, 0, 1], [NaN, 0, 1, 1]]) {
    const s = { ...spec, scenes: spec.scenes.map((sc, k) => (k === i ? { ...sc, productCrop: bad } : sc)) };
    assert.ok(specProblems(s).some((m) => m.includes("productCrop")), JSON.stringify(bad));
  }
});
