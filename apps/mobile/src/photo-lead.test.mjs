// Round C (docs/redesign/ROUND-C.md): the photo-first ("lead") film plays real camera beats with named joins, and no end card
// puts its call pill over the product, in any cut and shape.
import assert from "node:assert/strict";
import test from "node:test";
import { setSprint4Native } from "./native-gate.ts";
import { ratioLayout } from "./recipes/build.ts";
import { EDITORIAL_CUTS, buildEditorialSpec, cutById, editorialRoute } from "./recipes/editorial.ts";
import { boxOf, cutLook } from "./recipes/look.ts";
import { leadBox } from "./recipes/photo-first.ts";
import { productBox, stageGeo } from "./recipes/stage.ts";
import { frameSize, specProblems } from "./product-templates.ts";
import { SAMPLE_PRODUCTS, sampleSources } from "./sample-products.ts";

const RATIOS = ["9:16", "4:5", "1:1"];
const CTA = "Hemen sipariş ver";
const input = (p, ratio) => ({
  ai: [null, null, null],
  photos: [p.id + ".jpg", p.id + "-2.jpg", p.id + "-3.jpg"],
  cutouts: [p.id + "-cutout.png", null, null],
  name: p.name.tr,
  price: p.price.tr,
  oldPrice: p.oldPrice.tr,
  palette: "blush",
  music: null,
  watermark: false,
  quality: "720p",
  cta: CTA,
  lang: "tr",
  look: p.look,
  ratio,
  ...sampleSources(p),
});
function films(fn) {
  for (const s4 of [false, true]) {
    setSprint4Native(s4);
    try {
      for (const p of SAMPLE_PRODUCTS)
        for (const cut of EDITORIAL_CUTS)
          for (const ratio of RATIOS) {
            const inp = input(p, ratio);
            const route = editorialRoute(inp, cut);
            fn({ spec: buildEditorialSpec(inp, cut), route: route.route, cut: route.cut, p, ratio, inp, tag: `${cut.id} ${p.id} ${ratio} s4=${s4}` });
          }
    } finally {
      setSprint4Native(false);
    }
  }
}
const join = (s) => s.transition.kind + (s.transition.direction ?? "");
const hit = (a, b) => a.left < b.right - 1e-6 && a.right > b.left + 1e-6 && a.top < b.bottom - 1e-6 && a.bottom > b.top + 1e-6;
const ctaBox = (spec, ratio) => {
  const t = spec.texts.find((x) => x.text === CTA);
  if (!t) return null;
  const b = boxOf(t, ratioLayout(ratio));
  const x = t.x ?? 0.5;
  return { left: x - b.w / 2, right: x + b.w / 2, top: t.y - b.h / 2, bottom: t.y + b.h / 2 };
};

test("lead films: real beats, named joins (never all cuts; Quiet blurs, pushes and wipes), at most one framed card", () => {
  let n = 0, cards = 0;
  films(({ spec, route, cut, ratio, tag }) => {
    if (route !== "lead") return;
    n++;
    assert.deepEqual(specProblems(spec), [], tag);
    const joins = spec.scenes.slice(1).map(join);
    assert.ok(!joins.every((j) => j === "cut0" || j === "cut"), `${tag}: all hard cuts`);
    assert.ok(new Set(joins).size >= 2, `${tag}: ${joins}`);
    const fam = cutLook(cut.id).family;
    if (fam === "quiet") for (const j of joins) assert.ok(/^(blur|push|wipe)$/.test(j), `${tag}: ${j} in a quiet cut`);
    else for (const j of joins) assert.ok(!/^(blur|push|wipe)$/.test(j), `${tag}: ${j} in an energetic cut`);
    assert.ok(spec.scenes.length <= 16, tag);
    assert.ok(spec.scenes.slice(0, -1).filter((s) => s.mode === "cutout").length <= 1, `${tag}: one card at most`);
    if (spec.scenes.at(-1).mode === "cutout") cards++;
    // Beats: 0.6-1.2 s (Quiet 1.0-1.5 s), the end card last.
    spec.scenes.slice(0, -1).forEach((s, i) => {
      const len = spec.scenes[i + 1].start - s.start;
      assert.ok(len >= 0.55 && len <= (fam === "quiet" ? 1.65 : 1.4), `${tag}: beat ${i} is ${len.toFixed(2)} s`);
    });
    // Every photo beat moves: a push, a pan or a roll.
    for (const s of spec.scenes.slice(0, -1).filter((x) => x.mode === "photo" || x.mode === "depth")) {
      const [a, b] = [s.keys[0], s.keys.at(-1)];
      const moved = b.scale / a.scale - 1 >= 0.08 || a.scale / b.scale - 1 >= 0.08 || Math.hypot(a.x - b.x, a.y - b.y) >= 0.04 || Math.abs(a.rotation - b.rotation) >= 2;
      assert.ok(moved, `${tag}: a still beat at ${s.start}`);
    }
    for (const l of spec.leaks ?? []) assert.equal(l.strength, 0.2, tag);
  });
  assert.ok(n >= 2 * 18 * 3, "the lead films were played");
  console.log(`end cards drawn as a framed card: ${cards} of ${n}`);
});

test("end card: the call pill never lies on the product (lead and stage films, every cut and shape)", () => {
  let lead = 0, stage = 0;
  films(({ spec, route, p, ratio, inp, tag }) => {
    const cta = ctaBox(spec, ratio);
    if (!cta) return;
    const last = spec.scenes.at(-1);
    const frame = frameSize(ratio, "720p");
    if (route === "lead") {
      const px = inp.sizes.photos[0], c = inp.sizes.cutout;
      const subject = c.x !== undefined ? { x: c.x, y: c.y } : { x: 0.5, y: 0.55 };
      const extent = { w: Math.min(1, c.width / px.width), h: Math.min(1, c.height / px.height) };
      // (a card end: the whole picture, as a card, is the product's box)
      const card = (k) => { const w = (k.scale * (px.width / px.height) * frame.height) / frame.width; return { left: k.x - w / 2, right: k.x + w / 2, top: k.y - k.scale / 2, bottom: k.y + k.scale / 2 }; };
      for (const k of last.keys.slice(1)) assert.ok(!hit(cta, last.mode === "cutout" ? card(k) : leadBox({ uri: last.image, size: px }, frame, k, subject, extent)), `${tag}: call on the product`);
      lead++;
    } else if (last.mode === "cutout") {
      const g = stageGeo({ cutoutSize: inp.sizes.cutout, frame });
      if (!g) return;
      for (const k of last.keys.slice(1)) assert.ok(!hit(cta, productBox(k, g)), `${tag}: call on the product`);
      stage++;
    }
  });
  assert.ok(lead > 100 && stage > 100, `${lead} lead, ${stage} stage films checked`);
});
