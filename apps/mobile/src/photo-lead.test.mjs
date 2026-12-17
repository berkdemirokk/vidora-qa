// Round C (docs/redesign/ROUND-C.md): the photo-first ("lead") film plays real camera beats with named joins, and no end card
// puts its call pill over the product, in any cut and shape.
import assert from "node:assert/strict";
import test from "node:test";
import { setSprint4Native } from "./native-gate.ts";
import { ratioLayout } from "./recipes/build.ts";
import { EDITORIAL_CUTS, buildEditorialSpec, editorialRoute } from "./recipes/editorial.ts";
import { boxOf, contrast, cutLook, photoZoom } from "./recipes/look.ts";
import { END_SHARE, SAFE, leadBox } from "./recipes/photo-first.ts";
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
test("a tiny side mask can be just a lid, so both the lid and jar stay in the opening and closing frames", () => {
  const sample = SAMPLE_PRODUCTS.find(p => p.id === "krem");
  const cut = EDITORIAL_CUTS.find(c => c.id === "signature");
  for (const quality of ["720p", "1080p"]) for (const side of [-1, 1]) {
    const p = { ...sample, cutout: { width: 362, height: 449, x: 0.5 + side * 0.186, y: 0.485, fill: 0.39 } };
    const inp = { ...input(p, "9:16"), photos: ["jar.jpg"], price: "899", name: "Studio 14", oldPrice: "", quality };
    assert.equal(editorialRoute(inp, cut).route, "lead");
    const spec = buildEditorialSpec(inp, cut);
    const last = spec.scenes.at(-1);
    const labels = spec.texts.filter(t => t.start >= last.start);
    assert.ok(labels.some(t => t.text === inp.price) && labels.some(t => t.text === inp.cta));
    for (const scene of [spec.scenes[0], last]) {
      assert.equal(scene.mode, "photo");
      for (const key of scene.keys) {
        const b = leadBox({ uri: scene.image, size: p.photo }, frameSize("9:16", quality), key,
          { x: 0.5 + side * 0.007, y: 0.495 }, { w: 0.635, h: 0.30 });
        assert.ok(b.left >= 0.01 && b.right <= 0.99, JSON.stringify(b));
        if (scene === last) for (const t of labels) {
          const { h } = boxOf(t, ratioLayout("9:16"));
          assert.ok(t.y + h / 2 <= b.top || t.y - h / 2 >= b.bottom);
        }
      }
    }
  }
});

test("a genuinely off-centre product stays visible in a vertical crop of a wide original", () => {
  const sample = SAMPLE_PRODUCTS.find(p => p.id === "krem");
  const p = { ...sample, photo: { width: 3840, height: 2560 }, cutout: { width: 256, height: 410, x: 0.10, y: 0.5, fill: 0.55 } };
  const inp = { ...input(p, "9:16"), photos: ["wide.jpg"] };
  const cut = EDITORIAL_CUTS.find(c => c.id === "signature");
  assert.equal(editorialRoute(inp, cut).route, "lead");
  const { scenes } = buildEditorialSpec(inp, cut);
  for (const scene of [scenes[0], scenes.at(-1)]) {
    assert.equal(scene.mode, "photo");
    for (const key of scene.keys) {
      const b = leadBox({ uri: scene.image, size: p.photo }, frameSize("9:16", "720p"), key, p.cutout, { w: 0.125, h: 0.3 });
      assert.ok(b.left >= 0 && b.right <= 1, JSON.stringify(b));
    }
  }
});

test("1080p ring keeps the largest sharp photo instead of shrinking into a thumbnail", () => {
  const p = SAMPLE_PRODUCTS.find(p => p.id === "taki");
  const frame = frameSize("9:16", "1080p");
  const w = p.cutout.width / p.photo.width, h = p.cutout.height / p.photo.height;
  for (const native of [false, true]) {
    setSprint4Native(native);
    try {
      for (const cut of EDITORIAL_CUTS) {
        const spec = buildEditorialSpec({ ...input(p, "9:16"), quality: "1080p", cta: "Hemen al" }, cut);
        const last = spec.scenes.at(-1);
        assert.equal(last.mode, "photo", cut.id);
        assert.ok(last.keys.at(-1).scale * h >= 0.34, cut.id);
        const labels = spec.texts.filter(t => t.start >= last.start);
        assert.ok(labels.some(t => t.text === p.price.tr) && labels.some(t => t.text === "Hemen al"));
        for (const key of last.keys) {
          assert.ok(key.scale * 1.03 <= photoZoom(p.photo, frame) + 0.0001);
          const product = leadBox({ uri: last.image, size: p.photo }, frame, key, p.cutout, { w, h });
          for (const t of labels) {
            const box = boxOf(t, ratioLayout("9:16"));
            assert.ok(t.y + box.h / 2 <= product.top || t.y - box.h / 2 >= product.bottom, cut.id);
          }
        }
      }
    } finally {
      setSprint4Native(false);
    }
  }
});

test("a framed closing shot keeps one button and readable type on its solid ground", () => {
  const inp = {
    name: "Leather handbag collection 2027", price: "12.349,90 TL", oldPrice: "15.990,90 TL",
    cta: "Send a message to order", ai: [], photos: ["a.jpg"], cutouts: ["a.png"], independent: 1,
    quality: "720p", palette: "blush", ratio: "9:16", logo: true,
    sizes: { photos: [{ width: 4032, height: 3024 }], cutout: { width: 942, height: 829, fill: 0.96, x: 0.32, y: 0.67 } },
  };
  setSprint4Native(true);
  try {
    const spec = buildEditorialSpec(inp, EDITORIAL_CUTS.find(c => c.id === "signature"));
    const shot = spec.scenes.at(-1);
    assert.equal(shot.mode, "cutout");
    const labels = spec.texts.filter(t => t.start >= shot.start);
    assert.deepEqual(labels.filter(t => t.fill).map(t => t.text), [inp.cta]);
    assert.ok(labels.some(t => t.text === inp.price) && labels.some(t => t.text === inp.name));
    for (const t of labels) {
      assert.ok(contrast(t.color, t.fill || shot.background.top) >= 4.5);
      if (t.fill) assert.ok(contrast(t.fill, shot.background.top) >= 3);
    }
  } finally {
    setSprint4Native(false);
  }
});

test("a second real photo and its framing survive a two-photo lead edit", () => {
  const inp = {
    ...input(SAMPLE_PRODUCTS[0], "9:16"), independent: 2,
    photos: ["main.jpg", "other.jpg"], cutouts: ["mask.png", null],
    sizes: { photos: [{ width: 4032, height: 3024 }, null], cutout: { width: 590, height: 740, fill: 0.96, x: 0.35, y: 0.54 } },
  };
  for (const cut of EDITORIAL_CUTS) {
    if (editorialRoute(inp, cut).route !== "lead") continue;
    const spec = buildEditorialSpec(inp, cut);
    assert.deepEqual(specProblems(spec), [], cut.id);
    assert.ok(spec.scenes.some(s => s.image === "other.jpg" && s.mode === "photo"), cut.id);
    assert.equal(spec.scenes.at(-1).image, "main.jpg");
  }
});

test("two chosen photos survive every cut with and without a usable mask", () => {
  for (const native of [false, true]) {
    setSprint4Native(native);
    try {
      for (const cut of EDITORIAL_CUTS)
        for (const fill of [null, 0.68, 0.96])
          for (const detail of [null, { width: 240, height: 320 }, { width: 3024, height: 4032 }]) {
            const mask = fill ? { width: 740, height: 980, fill, x: 0.5, y: 0.5 } : null;
            const spec = buildEditorialSpec({
              ...input(SAMPLE_PRODUCTS[0], "9:16"), independent: 2,
              photos: ["first.jpg", "detail.jpg"], cutouts: [mask ? "first.png" : null, null],
              sizes: { photos: [{ width: 3024, height: 4032 }, detail], cutout: mask },
              ...(cut.id === "neden" ? { lines: ["Soft", "Light", "Compact"] } : {}),
            }, cut);
            const tag = [cut.id, native, fill, detail?.width].join(" ");
            assert.deepEqual(specProblems(spec), [], tag);
            const images = spec.scenes.flatMap(s => [s.image, ...(s.images ?? [])]);
            assert.ok(images.includes("first.jpg") || images.includes("first.png"), tag);
            assert.ok(images.includes("detail.jpg"), tag);
            if (cut.id === "neden" && native && fill) {
              for (const line of ["Soft", "Light", "Compact"])
                assert.ok(spec.texts.some(t => t.text.toLowerCase().includes(line.toLowerCase())), tag);
            }
          }
    } finally {
      setSprint4Native(false);
    }
  }
});

test("an added low-resolution photo is not zoomed like an unknown source", () => {
  const cut = EDITORIAL_CUTS.find((c) => c.id === "signature");
  const film = (size) => buildEditorialSpec({
    ...input(SAMPLE_PRODUCTS[0], "9:16"), independent: 2,
    photos: ["main.jpg", "detail.jpg"], cutouts: [null, null],
    sizes: { photos: [{ width: 3000, height: 4000 }, size], cutout: null },
  }, cut);
  const zoom = (size) => Math.max(...film(size).scenes.filter(s => s.image === "detail.jpg").flatMap(s => s.keys.map(k => k.scale)));
  assert.ok(zoom(null) > 1);
  const small = { width: 240, height: 320 };
  assert.ok(zoom(small) > 0 && zoom(small) <= 1.5 * small.height / 1280);
  assert.deepEqual(specProblems(film(small)), []);
  assert.ok(zoom({ width: 3000, height: 4000 }) > 1);
});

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
  films(({ spec, route, cut, tag, inp }) => {
    if (route !== "lead") return;
    n++;
    inp = inp ?? { price: p.price.tr };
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
      // (round D: the hook beat holds its text 1.8 s, the price beat holds the price 1.2 s after it lands)
      const top = i === 0 ? (fam === "quiet" ? 2.6 : 2.3) : i === 1 && spec.texts.some((t) => t.text === inp.price && t.start > 0 && t.start < s.start + len) ? (fam === "quiet" ? 2.3 : 2.0) : fam === "quiet" ? 1.9 : 1.6;
      assert.ok(len >= 0.55 && len <= top, `${tag}: beat ${i} is ${len.toFixed(2)} s`);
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
  films(({ spec, route, ratio, inp, tag }) => {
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

const lead = (fn) => films((f) => { if (f.route === "lead") fn(f); });

test("round D: the hook text stays 1.8 s, the price stays readable 1.2 s after it lands, no whole-photo tint on the product", () => {
  let n = 0;
  lead(({ spec, p, tag }) => {
    const end = spec.scenes.at(-1).start;
    const hook = spec.texts.filter((t) => t.start === 0);
    assert.ok(hook.length > 0, tag + ": a hook");
    for (const t of hook) assert.ok(t.end - t.start >= 1.8 - 1e-6, `${tag}: hook "${t.text}" ${(t.end - t.start).toFixed(2)} s`);
    const hero = spec.texts.find((t) => t.text === p.price.tr && t.start > 0 && t.start < end - 1e-6);
    assert.ok(hero, tag + ": price beat");
    assert.ok(hero.end - hero.start >= 1.2 - 1e-6, `${tag}: price ${(hero.end - hero.start).toFixed(2)} s`);
    for (const sc of spec.scenes.slice(0, -1)) assert.equal(sc.shade, undefined, tag + ": a tinted beat");
    assert.ok(hero.fill && contrast(hero.color, hero.fill) >= 4.5, tag + ": readable price");
    assert.ok(!spec.shapes?.some(s => s.start < hero.end && s.end > hero.start), tag + ": no second panel under the price");
    n++;
  });
  assert.ok(n > 100, "" + n);
});

test("round D end card: nothing clipped, the product stays large, no framed thumbnail, call clear of it (every cut and shape)", () => {
  let n = 0, framed = 0, min = 1;
  lead(({ spec, ratio, p, inp, tag }) => {
    const last = spec.scenes.at(-1);
    if (last.mode === "cutout") framed++;
    const L = ratioLayout(ratio);
    // No two end-card boxes (name, old price, price pill, call) meet; boxOf is the real pill box (font size x line height + padding, rotation).
    const ends = spec.texts.filter((x) => x.start >= last.start - 1e-6).map((t) => {
      const b = boxOf(t, L), x = t.x ?? 0.5;
      return { t, l: x - b.w / 2, r: x + b.w / 2, top: t.y - b.h / 2, bot: t.y + b.h / 2 };
    });
    for (let i = 0; i < ends.length; i++)
      for (let j = i + 1; j < ends.length; j++) {
        const [a, b] = [ends[i], ends[j]];
        assert.ok(!(a.l < b.r - 1e-6 && a.r > b.l + 1e-6 && a.top < b.bot - 1e-6 && a.bot > b.top + 1e-6), `${tag}: "${a.t.text}" and "${b.t.text}" overlap`);
      }
    for (const t of spec.texts.filter((x) => x.start >= last.start - 1e-6)) {
      const b = boxOf(t, L), x = t.x ?? 0.5;
      assert.ok(t.y - b.h / 2 >= SAFE.top - 5e-3 && t.y + b.h / 2 <= SAFE.bottom + 5e-3, `${tag}: "${t.text}" clipped vertically (${(t.y - b.h / 2).toFixed(3)}..${(t.y + b.h / 2).toFixed(3)})`);
      assert.ok(x - b.w / 2 >= -1e-3 && x + b.w / 2 <= 1 + 1e-3, `${tag}: "${t.text}" clipped sideways`);
    }
    if (last.mode !== "photo" || !["taki", "mum"].includes(p.id)) return;
    const px = inp.sizes.photos[0], c = inp.sizes.cutout, frame = frameSize(ratio, "720p");
    const subject = c.x !== undefined ? { x: c.x, y: c.y } : { x: 0.5, y: 0.55 };
    const extent = { w: Math.min(1, c.width / px.width), h: Math.min(1, c.height / px.height) };
    const b = leadBox({ uri: last.image, size: px }, frame, last.keys[1], subject, extent);
    const share = b.bottom - b.top;
    min = Math.min(min, share);
    assert.ok(share >= 0.4, `${tag}: the product is ${share.toFixed(2)} of the frame height`);
    n++;
  });
  assert.equal(framed, 0, "no sample film falls back to the framed thumbnail");
  assert.ok(n >= 2 * 18 * 3 * 2 - 40 && min >= END_SHARE - 0.02, `${n} films, min share ${min}`);
  console.log(`round D: framed end cards ${framed}, min product share ${min.toFixed(3)} over ${n} ring/candle photo ends`);
});

test("all offer labels clear the product throughout the closing move", () => {
  const failures = [];
  lead(({ spec, inp, tag, ratio }) => {
    const last = spec.scenes.at(-1);
    if (last.mode !== "photo") return;
    const px = inp.sizes.photos[0], c = inp.sizes.cutout;
    const subject = c.x !== undefined ? { x: c.x, y: c.y } : { x: 0.5, y: 0.55 };
    const extent = { w: Math.min(1, c.width / px.width), h: Math.min(1, c.height / px.height) };
    const labels = spec.texts.filter(t => t.start >= last.start - 1e-6);
    assert.ok(labels.some(t => t.text === inp.price), tag);
    const boxes = labels.map(t => {
      const { w, h } = boxOf(t, ratioLayout(ratio));
      const x = t.x ?? 0.5;
      return { left: x - w / 2, right: x + w / 2, top: t.y - h / 2, bottom: t.y + h / 2 };
    });
    if (last.keys.some(k => boxes.some(b => hit(b, leadBox({ uri: last.image, size: px }, frameSize(ratio, "720p"), k, subject, extent))))) failures.push(tag);
  });
  assert.equal(failures.length, 0, failures.length + ": " + failures.slice(0, 6).join(", "));
});
