// LOOK V2 "photo3d" (docs/photo3d/DESIGN.md): the gate, the scene choice, the parameters, specProblems.
import assert from "node:assert/strict";
import test from "node:test";
import { setLook2Native, setSprint4Native } from "./native-gate.ts";
import { EDITORIAL_CUTS, buildEditorialSpec, cutById } from "./recipes/editorial.ts";
import { fitFrame, shoot3d, shootStage3d, shotBox } from "./recipes/camera.ts";
import { ratioLayout } from "./recipes/build.ts";
import { boxOf, palFromPalette } from "./recipes/look.ts";
import { stageGeo } from "./recipes/stage.ts";
import { ratioHeight, specProblems } from "./product-templates.ts";
import { SAMPLE_PRODUCTS, sampleSources } from "./sample-products.ts";

const CAPS = ["textTiming", "shapes", "shake", "palette", "fade", "productCrop"];
const box = { x: 0.2, y: 0.25, w: 0.6, h: 0.5 };
const input = (p, over = {}) => {
  const src = sampleSources(p);
  return {
    ai: [null, null, null], photos: [p.id + ".jpg", p.id + "-2.jpg", p.id + "-3.jpg"], cutouts: [p.id + "-cutout.png", null, null],
    name: p.name.tr, price: p.price.tr, oldPrice: p.oldPrice.tr, palette: "blush", music: null, watermark: false, quality: "720p",
    cta: "Hemen sipariş ver", lang: "tr", look: p.look, ...src, sizes: { ...src.sizes, photos: [{ ...src.sizes.photos[0], box }, ...src.sizes.photos.slice(1)] }, ...over,
  };
};
function withCaps(caps, fn) {
  setSprint4Native(true);
  setLook2Native(caps);
  try { return fn(); } finally { setSprint4Native(false); setLook2Native([]); }
}
function films(caps, fn) {
  return withCaps(caps, () => {
    for (const cut of EDITORIAL_CUTS)
      for (const p of SAMPLE_PRODUCTS) {
        for (const ratio of ["9:16", "4:5", "1:1"]) fn(buildEditorialSpec(input(p, { ratio }), cutById(cut.id)), `${cut.id} ${p.id} ${ratio}`, cut);
      }
  });
}

const GAIN = ["canta", "ayakkabi", "krem", "kahve"];
const UNTRUSTED = ["taki", "mum"];
const win = (s, i) => [s.scenes[i].start, i + 1 < s.scenes.length ? s.scenes[i + 1].start : s.duration];

test("gate off: no shot3d; gate on: one shot at most, and the film is the same outside the shot and the scene it squeezed", () => {
  const off = new Map();
  films(CAPS, (s, tag) => off.set(tag, s));
  assert.equal([...off.values()].some((s) => JSON.stringify(s).includes("shot3d")), false);
  let shots = 0;
  films([...CAPS, "photo3d"], (s, tag) => {
    const was = off.get(tag);
    const i = s.scenes.findIndex((sc) => sc.shot3d);
    assert.ok(s.scenes.filter((sc) => sc.shot3d).length <= 1, tag);
    assert.deepEqual(specProblems(s), [], tag);
    if (i < 0) return assert.deepEqual(s, was, tag);
    shots++;
    const [a, b] = win(s, i);
    // the length, the end card, the hook, the scenes before the shot (the one right before may be squeezed) and after it
    assert.equal(s.duration, was.duration, tag);
    if (i < s.scenes.length - 1) assert.deepEqual(s.scenes[s.scenes.length - 1], was.scenes[was.scenes.length - 1], tag);
    if (i > 0) assert.deepEqual(s.scenes[0], was.scenes[0], tag);
    s.scenes.slice(0, Math.max(0, i - 1)).forEach((sc, j) => assert.deepEqual(sc, was.scenes[j], tag + " scene " + j));
    if (i > 0) {
      // (its keys and punches squeezed: same count)
      const strip = (x) => ({ ...x, keys: x.keys.length, shots: x.shots?.length });
      assert.deepEqual(strip(s.scenes[i - 1]), strip(was.scenes[i - 1]), tag + " scene before");
    }
    s.scenes.slice(i + 1).forEach((sc) => assert.deepEqual(sc, was.scenes.find((x) => x.start === sc.start), tag + " scene at " + sc.start));
    // the replaced scenes were cut-out scenes or the photo beat
    for (const x of was.scenes.filter((x) => x.start >= a - 1e-6 && x.start < b - 1e-6)) assert.ok(["cutout", "depth"].includes(x.mode), tag);
    // every text keeps its words and its start (the messages keep their order); one before the scene before the shot or after the shot is as it was
    assert.equal(s.texts.length, was.texts.length, tag);
    const from = i > 0 ? s.scenes[i - 1].start : a;
    s.texts.forEach((t, j) => {
      assert.deepEqual([t.text, t.start], [was.texts[j].text, was.texts[j].start], tag + " text " + j);
      assert.ok(t.end <= was.texts[j].end + 0.02, tag + " text " + j + " ends no later"); // (a scene start inside the shot is gone: its text keeps the last frame)
      if (was.texts[j].end <= from + 1e-3 || t.start >= b - 1e-3) assert.deepEqual(t, was.texts[j], tag + " text " + j);
    });
    const keep = (w) => w.start < from - 1e-6 || w.start >= b - 1e-6;
    assert.deepEqual(s.sweeps.filter(keep), was.sweeps.filter(keep), tag);
  });
  assert.ok(shots > 0, "some film plays a 3D shot");
});

// The texts on screen in shot scene i that touch its product box at the end of the push (the cut-out's aspect gives the height).
const layouts = {};
function overShot(s, i, pid, ratio) {
  const sc = s.scenes[i];
  const [a, b] = win(s, i);
  const layout = (layouts[ratio] ??= ratioLayout(ratio));
  const cut = sampleSources(SAMPLE_PRODUCTS.find((p) => p.id === pid)).sizes.cutout;
  const half = sc.shot3d.size / sc.shot3d.push / 2;
  const halfH = sc.shot3d.size / sc.shot3d.push / (cut.width / cut.height) / ratioHeight(ratio) / 2;
  return s.texts.filter((t) => {
    if (t.start >= b - 1e-3 || t.end <= a + 1e-3) return false;
    const bx = boxOf(t, layout);
    const x = t.x ?? 0.5;
    return !(x + bx.w / 2 <= 0.5 - half + 0.004 || x - bx.w / 2 >= 0.5 + half - 0.004 || t.y + bx.h / 2 <= sc.shot3d.y - halfH + 0.004 || t.y - bx.h / 2 >= sc.shot3d.y + halfH - 0.004);
  });
}

test("photo-first films (an untrusted cut-out: taki, mum) play the shot only where no text lies over its product; the trusted one-photo stage films play it in at least 90 % of their films", () => {
  const per = {};
  films([...CAPS, "photo3d"], (s, tag) => {
    const p = tag.split(" ")[1];
    const n = s.scenes.filter((sc) => sc.shot3d).length;
    assert.ok(n <= 1, tag);
    per[p] = (per[p] ?? 0) + n;
  });
  const all = GAIN.reduce((a, p) => a + per[p], 0);
  assert.ok(all >= 0.9 * GAIN.length * 54, `${all} of ${GAIN.length * 54}: ${JSON.stringify(per)}`);
  // real input has no subject box on the photo: the default framing, and the end card's texts decide
  const free = {};
  withCaps([...CAPS, "photo3d"], () => {
    for (const cut of EDITORIAL_CUTS)
      for (const p of SAMPLE_PRODUCTS.filter((x) => UNTRUSTED.includes(x.id)))
        for (const ratio of ["9:16", "4:5", "1:1"]) {
          const s = buildEditorialSpec(input(p, { ratio, sizes: sampleSources(p).sizes }), cutById(cut.id));
          const i = s.scenes.findIndex((sc) => sc.shot3d);
          if (i < 0) continue;
          free[p.id] = (free[p.id] ?? 0) + 1;
          assert.deepEqual(overShot(s, i, p.id, ratio).map((t) => t.text), [], `${cut.id} ${p.id} ${ratio}`);
        }
  });
  // (round C: the lead films play 0.6-1.2 s beats and a fitted photo end card; the shot needs a 2 s depth scene, so they no longer play it)
  // lead films (taki, mum) intentionally skip photo3d: no film of either may carry a 3D shot
  for (const p of UNTRUSTED) assert.equal(free[p] ?? 0, 0, p + " " + free[p]);
});

test("stage film shot: the cut-out scene became a depth scene of the photo, no cut-out fields, its box clears the texts", () => {
  films([...CAPS, "photo3d"], (s, tag) => {
    const i = s.scenes.findIndex((sc) => sc.shot3d);
    const [, pid, ratio] = tag.split(" ");
    if (i < 0) return;
    // the product's box at the end of the push (1 / push) against every text on screen in the scene, any film
    assert.deepEqual(overShot(s, i, pid, ratio).map((t) => t.text), [], tag);
    if (!GAIN.includes(pid)) return;
    const sc = s.scenes[i];
    const [a, b] = win(s, i);
    assert.equal(sc.mode, "depth", tag);
    assert.ok(i > 0 && i < s.scenes.length - 1, tag + " not the hook, not the end card");
    assert.ok(b - a >= 2 - 1e-6 && b - a <= 5 + 1e-6, tag);
    for (const f of ["background", "shots", "bleed", "productCrop", "mask"]) assert.equal(sc[f], undefined, tag + " " + f);
    assert.ok(sc.keys.length >= 2 && sc.keys.every((k) => k.opacity === 1 && Math.abs(k.x) <= 1 && Math.abs(k.y) <= 1 && k.scale >= 1 && k.scale <= 1.4), tag);
    assert.ok(sc.shot3d.size >= 0.3 && sc.shot3d.size <= 0.85 && sc.shot3d.y >= 0.3 && sc.shot3d.y <= 0.7, tag);
    for (const t of s.texts.filter((x) => x.start < b - 1e-3 && x.end > a + 1e-3)) assert.ok(!!t.fill, tag + " a plate over the photo: " + t.text);
  });
});

test("shot3d scene: depth, own cut-out, not calm, 2...5 s, arc 12...16, push by length", () => {
  films([...CAPS, "photo3d"], (s, tag) => {
    s.scenes.forEach((sc, i) => {
      if (!sc.shot3d) return;
      const len = (i + 1 < s.scenes.length ? s.scenes[i + 1].start : s.duration) - sc.start;
      assert.equal(sc.mode, "depth", tag);
      assert.ok(sc.shot3d.cutout.endsWith("-cutout.png") && sc.image.replace(".jpg", "") === sc.shot3d.cutout.replace("-cutout.png", ""), tag);
      assert.ok(len >= 2 - 1e-6 && len <= 5 + 1e-6, tag);
      assert.ok(Math.abs(sc.shot3d.arc) >= 12 && Math.abs(sc.shot3d.arc) <= 16, tag);
      assert.equal(sc.shot3d.push, len >= 3 - 1e-6 ? 0.84 : 0.88, tag);
    });
  });
});

const dscene = (start, image = "a.jpg") => ({ start, image, mode: "depth", keys: [], transition: { kind: "cut", duration: 0 } });
const opts = (over = {}) => ({ duration: 12, ratio: "9:16", frameWidth: 720, cutoutOf: (u) => (u === "a.jpg" ? "a-cut.png" : null), ...over });

test("scene choice: longest, earliest on a tie, never calm, none without a cut-out", () => {
  const flags = (sc, o) => shoot3d(sc, opts(o)).map((x) => !!x.shot3d);
  const sc = [dscene(0), dscene(3, "b.jpg"), dscene(5), dscene(9, "b.jpg")];
  assert.deepEqual(flags(sc), [false, false, true, false]);
  assert.deepEqual(flags([dscene(0), dscene(4)], { duration: 8 }), [true, false]); // tie: the earliest
  assert.deepEqual(flags(sc, { calm: new Set([5]) }), [true, false, false, false]);
  assert.deepEqual(flags(sc, { cutoutOf: () => null }), [false, false, false, false]);
  assert.deepEqual(flags([dscene(0), dscene(1.5)], { duration: 3 }), [false, false]); // too short
  assert.deepEqual(flags([{ ...dscene(0), mode: "photo" }], { duration: 4 }), [false]);
});

test("scene choice: a scene whose text lies over the product box is passed over for the next longest", () => {
  const sc = [dscene(0), dscene(4.5)];
  const t = (start, end, y) => ({ text: "229 TL", start, end, y, size: 0.06, weight: "heavy", color: "#FFFFFF", fill: "#000000", animation: "cut", exit: "cut", font: "modern", tracking: 0 });
  const o = (texts) => opts({ duration: 8, texts, layout: ratioLayout("9:16"), aspect: 1 });
  assert.deepEqual(shoot3d(sc, o([])).map((x) => !!x.shot3d), [true, false]);
  assert.deepEqual(shoot3d(sc, o([t(0, 4, 0.54)])).map((x) => !!x.shot3d), [false, true]); // over the product's middle
  assert.deepEqual(shoot3d(sc, o([t(0, 4, 0.08)])).map((x) => !!x.shot3d), [true, false]); // high above it
  assert.deepEqual(shoot3d(sc, o([t(0, 8, 0.54)])).map((x) => !!x.shot3d), [false, false]);
});

test("arc sign alternates with shift; push 0.84 / 0.88; defaults without a box", () => {
  const a = shoot3d([dscene(0)], opts({ duration: 4, shift: 0 }))[0].shot3d;
  const b = shoot3d([dscene(0)], opts({ duration: 4, shift: 1 }))[0].shot3d;
  const c = shoot3d([dscene(0)], opts({ duration: 2.5 }))[0].shot3d;
  assert.equal(a.arc, 16);
  assert.equal(b.arc, -16);
  assert.equal(a.push, 0.84);
  assert.equal(c.push, 0.88);
  assert.equal(c.arc, 13);
  assert.deepEqual([a.size, a.y, a.focus, a.shadow, a.sweep, a.ease], [0.58, 0.54, 0.6, 0.35, 0.4, "inOut"]);
});

test("framing: the box under the photo's cover fill (hand-computed) and the sharpness cap", () => {
  // 9:16 frame (1 x 1.7778), photo 1000x1000: cover scale = 1.7778/1000; box x 0.25..0.75, y 0.2..0.6
  const f = shotBox({ x: 0.25, y: 0.2, w: 0.5, h: 0.4 }, { width: 1000, height: 1000 }, "9:16");
  assert.ok(Math.abs(f.w - 0.5 * 1.7778) < 1e-3);
  assert.ok(Math.abs(f.cx - 0.5) < 1e-9);
  assert.ok(Math.abs(f.cy - (0.5 + (0.4 - 0.5) * 1)) < 1e-3); // 0.4
  const s = shoot3d([dscene(0)], opts({ duration: 4, boxOf: () => ({ x: 0.25, y: 0.2, w: 0.5, h: 0.4 }), sizeOf: () => ({ width: 1000, height: 1000 }) }))[0].shot3d;
  // round 5 big framing, square cut-out: end width 0.5 * 1.7778 = 0.889, size 0.889 * 0.84 = 0.7467, base at 0.7 of the height at the end
  assert.ok(Math.abs(s.size - 0.7467) < 1e-3, String(s.size)); // cap 1.5*500*0.84/720 = 0.875
  assert.ok(Math.abs(s.y - 0.45) < 1e-3);
  // a small, soft photo: cap 1.5*100*0.86/720 = 0.18 < 0.3 -> no shot
  const soft = shoot3d([dscene(0)], opts({ duration: 4, boxOf: () => ({ x: 0.25, y: 0.2, w: 0.5, h: 0.4 }), sizeOf: () => ({ width: 200, height: 200 }) }));
  assert.equal(soft[0].shot3d, undefined);
});

test("specProblems: bad shot3d values, wrong mode, counts", () => {
  const base = withCaps([...CAPS, "photo3d"], () => {
    for (const p of SAMPLE_PRODUCTS) {
      const s = buildEditorialSpec(input(p), cutById("signature"));
      if (s.scenes.some((x) => x.shot3d)) return s;
    }
    return null;
  });
  assert.ok(base, "a sample film with a shot");
  const i = base.scenes.findIndex((x) => x.shot3d);
  const set = (f) => ({ ...base, scenes: base.scenes.map((x, j) => (j === i ? f(x) : x)) });
  const withShot = (o) => set((x) => ({ ...x, shot3d: { ...x.shot3d, ...o } }));
  assert.deepEqual(specProblems(base), []);
  for (const bad of [{ arc: 3 }, { arc: 17 }, { arc: NaN }, { push: 0.7 }, { push: 1.1 }, { ease: "x" }, { size: 0.2 }, { size: 0.9 }, { y: 0.2 }, { y: 0.8 }, { focus: 1.1 }, { shadow: 0.7 }, { sweep: -0.1 }, { cutout: "" }])
    assert.ok(specProblems(withShot(bad)).includes("scene " + i + " shot3d"), JSON.stringify(bad));
  assert.ok(specProblems(set((x) => ({ ...x, mode: "photo" }))).includes("scene " + i + " shot3d"));
  const other = base.scenes.findIndex((x) => x.image !== base.scenes[i].image);
  const two = { ...base, scenes: base.scenes.map((x, j) => (j === i || j === other ? { ...x, mode: "depth", shot3d: base.scenes[i].shot3d } : x)) };
  assert.ok(specProblems(two).includes("shot3d count"));
  const three = { ...base, scenes: base.scenes.map((x) => ({ ...x, mode: "depth", shot3d: base.scenes[i].shot3d })) };
  assert.ok(specProblems(three).includes("shot3d count"));
});

// The scene choice and the plates of shootStage3d on a hand-made film (a 800 x 600 cut-out, 9:16).
const layout916 = ratioLayout("9:16");
const geo = stageGeo({ cutoutSize: { width: 800, height: 600 }, frame: { width: 720, height: 1280 } });
const pal = palFromPalette("blush");
const key = (scale = 0.25, y = 0.5, o = {}) => ({ t: 0, x: 0.5, y, scale, rotation: 0, opacity: 1, yaw: 0, ease: "linear", ...o });
const keys2 = (scale, y, o) => [key(scale, y, o), { ...key(scale, y, o), t: 1 }];
const cscene = (start, o = {}) => ({ start, image: "c.png", mode: "cutout", keys: keys2(), transition: { kind: "wipe", duration: 0.25 }, background: { top: "#111111", bottom: "#111111", glow: "#111111", floor: false, image: "", imageX: 0, imageWidth: 1 }, ...o });
const word = (text, start, end, y, o = {}) => ({ text, start, end, y, size: 0.06, weight: "heavy", color: "#FFFFFF", fill: "", animation: "cut", exit: "cut", font: "modern", tracking: 0, noShadow: true, ...o });
const stage = (scenes, texts, codes, o = {}, shapes = []) =>
  shootStage3d(scenes, texts, shapes, { layout: layout916, shift: 0, codes, geo, photo: "p.jpg", cutout: "c.png", cutoutPx: { width: 800, height: 600 }, photoPx: { width: 1280, height: 1600 }, pal, ...o });
const film3 = [cscene(0), cscene(2), cscene(4.5)];
const HNE = ["H", "N", "E"];

test("shootStage3d: the mid scene turns into the shot; plain type becomes a plate; the fallback is a depth move", () => {
  const out = stage(film3, [word("ESKI 99 TL", 2, 4.48, 0.2, { strike: true }), word("KARGO", 2.05, 4.4, 0.74)], HNE);
  assert.ok(out);
  assert.equal(out.index, 1);
  const sc = out.scenes[1];
  assert.deepEqual([sc.mode, sc.image, sc.start, sc.transition.kind], ["depth", "p.jpg", 2, "wipe"]);
  assert.equal(sc.background, undefined);
  assert.equal(sc.shot3d.cutout, "c.png");
  assert.ok(Math.abs(sc.shot3d.size - 0.8096) < 1e-3 && Math.abs(sc.shot3d.y - 0.5059) < 1e-3, JSON.stringify(sc.shot3d));
  assert.equal(sc.shot3d.push, 0.88);
  assert.equal(sc.shot3d.arc, 13);
  assert.equal(sc.keys[sc.keys.length - 1].t, 2.5);
  assert.deepEqual(out.scenes.filter((_, i) => i !== 1), [film3[0], film3[2]]);
  const [old, cargo] = out.texts;
  assert.deepEqual([old.fill, old.color, old.strike, old.noShadow], [pal.cream, pal.ink, true, undefined]);
  assert.deepEqual([cargo.fill, cargo.color, cargo.noShadow], [pal.ink, pal.cream, undefined]);
  assert.ok(cargo.size <= 0.06 && old.size <= 0.06);
});

test("shootStage3d: no shot for a price beat, a reason, a photo beat, a short or long scene, a calm one, an invisible product", () => {
  for (const code of ["P", "W", "E", "H"]) assert.equal(stage(film3, [], ["H", code, "E"]), null, code);
  assert.ok(stage(film3, [], ["H", "D", "E"]), "a detail is a candidate");
  assert.equal(stage([cscene(0), cscene(2), cscene(3.5)], [], HNE), null); // 1.5 s
  assert.equal(stage([cscene(0), cscene(2), cscene(8)], [], HNE), null); // 6 s
  assert.equal(stage(film3, [], HNE, { calm: new Set([2]) }), null);
  assert.equal(stage(film3, [], HNE, { cutout: "other.png" }), null);
  assert.equal(stage([cscene(0), cscene(2, { keys: keys2(0.25, 0.5, { opacity: 0 }) }), cscene(4.5)], [], HNE), null);
});

test("shootStage3d: skips a scene whose text would touch the product, whose plain text lives past it, or that has a shape under it", () => {
  assert.equal(stage(film3, [word("OVER", 2, 4.4, 0.5)], HNE), null); // y 0.5 = the product's middle
  // plain, from before the run: it ends where the run starts (kept 0.5 s at least), else no run
  assert.equal(stage(film3, [word("HELD", 0, 4.4, 0.2)], HNE).texts[0].end, 2);
  assert.equal(stage(film3, [word("LATE", 1.7, 4.4, 0.2)], HNE), null);
  assert.equal(stage(film3, [word("PAST", 2.2, 6, 0.2)], HNE), null); // plain, living past the run
  assert.ok(stage(film3, [word("PILL", 0, 4.4, 0.2, { fill: "#000000" })], HNE)); // a pill reads on any picture
  const shape = { kind: "rect", x: 0.5, y: 0.2, width: 0.5, height: 0.1, rotation: 0, color: "#FF0000", start: 2, end: 4, animation: "cut" };
  assert.equal(stage(film3, [], HNE, {}, [shape]), null);
  const early = stage(film3, [], HNE, {}, [{ ...shape, start: 0.5 }]); // a shape from before ends where the run starts
  assert.equal(early.shapes[0].end, 2);
  // the product off the middle line, or too high
  assert.equal(stage([cscene(0), cscene(2, { keys: keys2(0.25, 0.5, { x: 0.7 }) }), cscene(4.5)], [], HNE), null);
  assert.equal(stage([cscene(0), cscene(2, { keys: keys2(0.25, 0.25) }), cscene(4.5)], [], HNE), null);
});

test("shootStage3d: fewest cut-out seconds replaced wins, then the fewest characters, then the earliest; size 0.3...0.8, below it skipped", () => {
  const five = [cscene(0), cscene(2), cscene(4.5), cscene(7), cscene(9.5)];
  const codes = ["H", "N", "C", "S", "E"];
  assert.equal(stage(five, [word("AAAAAAAA", 2, 4.4, 0.2), word("BB", 4.5, 6.9, 0.2), word("CCCC", 7, 9.4, 0.2)], codes).index, 2);
  assert.equal(stage(five, [], codes).index, 1); // same text, same length: the earliest
  assert.equal(stage([cscene(0), cscene(2), cscene(4.5), cscene(7.5), cscene(11)], [], codes).index, 1); // the shortest
  assert.equal(stage(film3, [], HNE, { cutoutPx: { width: 100, height: 75 } }), null); // too soft for the push
  assert.equal(stage([cscene(0), cscene(2, { keys: keys2(0.07) }), cscene(4.5)], [], HNE), null); // too small (0.17 W)
  assert.equal(stage([cscene(0), cscene(2, { keys: keys2(0.1) }), cscene(4.5)], [], HNE).scenes[1].shot3d.size, 0.8096); // narrow (0.24 W) in a square-aspect film: the big framing (round 5)
  assert.equal(stage([cscene(0), cscene(2, { keys: keys2(0.4) }), cscene(4.5)], [], HNE).scenes[1].shot3d.size, 0.8096); // round 5: the big framing wins (end width 0.92 W), the stood width only if the big box meets a text
  const d = stage(film3, [], HNE, { cutoutPx: null }).scenes[1].shot3d;
  assert.deepEqual([d.size, d.y], [0.58, 0.54]);
});

// The photo beat (F) of the photo: a depth scene of p.jpg.
const fscene = (start) => ({ start, image: "p.jpg", mode: "depth", keys: [key(1, 0), { ...key(1, 0), t: 0.8 }], transition: { kind: "cut", duration: 0 } });

test("shootStage3d: the photo beat and the cut-out scene after it merge into one shot; the hook, the price and the end card stay", () => {
  const film = [cscene(0), fscene(2), cscene(2.8), cscene(4), cscene(6.5)];
  const out = stage(film, [word("PILL", 2.85, 3.9, 0.12, { fill: "#000000" })], ["H", "F", "D", "P", "E"]);
  assert.ok(out);
  assert.equal(out.scenes.length, 4);
  assert.deepEqual([out.scenes[1].start, out.scenes[1].image, out.scenes[1].mode, out.index], [2, "p.jpg", "depth", 1]);
  assert.equal(out.scenes[1].shot3d.push, 0.88);
  assert.deepEqual([out.scenes[0], out.scenes[2], out.scenes[3]], [film[0], film[3], film[4]]);
  // the cut-out scene after the beat alone would follow the same picture: the run takes the beat in
  assert.equal(stage([cscene(0), fscene(2), cscene(2.8), cscene(5), cscene(7)], [], ["H", "F", "N", "P", "E"]).scenes[1].start, 2);
});

test("shootStage3d: a run under 2 s takes the rest from the end of the cut-out scene before it, which keeps 1 s", () => {
  const film = [
    cscene(0),
    cscene(1.8, { keys: [key(0.25, 0.5), { ...key(0.25, 0.5), t: 1.2 }], shots: [{ t: 0.6, zoom: 1.05, focusX: 0, focusY: 0 }] }),
    fscene(3),
    cscene(3.6),
    cscene(4.8),
    cscene(7),
  ];
  const out = stage(film, [word("NAME", 1.8, 2.98, 0.2)], ["H", "S", "F", "X", "P", "E"]);
  assert.ok(out);
  assert.deepEqual(out.scenes.map((s) => s.start), [0, 1.8, 2.8, 4.8, 7]);
  assert.equal(out.scenes[2].shot3d.push, 0.88);
  assert.deepEqual(out.scenes[1].keys.map((k) => k.t), [0, 1]);
  assert.equal(out.scenes[1].shots[0].t, 0.5);
  assert.equal(out.texts[0].end, 2.8); // the scene's text ends with it
  // no 1 s left (a shape in it keeps it out of the run), or the scene before is the price: no shot
  const dot = { kind: "disc", x: 0.5, y: 0.2, width: 0.1, height: 0.1, rotation: 0, color: "#FF0000", start: 2.5, end: 2.9, animation: "cut" };
  assert.equal(stage([cscene(0), cscene(2.5), fscene(3), cscene(3.6), cscene(4.8), cscene(7)], [], ["H", "S", "F", "X", "P", "E"], {}, [dot]), null);
  assert.ok(stage([cscene(0), cscene(1.8), fscene(3), cscene(3.6), cscene(4.8), cscene(7)], [], ["H", "S", "F", "X", "P", "E"], {}, [{ ...dot, start: 1.8, end: 2.3 }]));
  assert.equal(stage(film, [], ["H", "P", "F", "X", "P", "E"]), null);
});

test("shootStage3d: a run that keeps the name's match cut (M) wins over one that takes it; stacked plates step apart", () => {
  const film = [cscene(0), cscene(1.5), fscene(2.5), cscene(3.5), cscene(4.5), cscene(7)];
  assert.equal(stage(film, [], ["H", "M", "F", "D", "P", "E"]).scenes[2].start, 2.5);
  // two lines of a name, plain, stacked tight: as plates the lower one steps down under the upper one
  const out = stage(film3, [word("UPPER", 2, 4.4, 0.1, { size: 0.09 }), word("LOWER", 2, 4.4, 0.16, { size: 0.09 })], HNE);
  assert.ok(out);
  const [u, l] = out.texts.map((t) => ({ t, b: boxOf(t, layout916, true) }));
  assert.ok(l.t.y - l.b.h / 2 >= u.t.y + u.b.h / 2 - 1e-9, JSON.stringify(out.texts));
  assert.ok(l.t.y > 0.16, "the lower plate moved down");
});

// Round 6: the biggest box that clears a text (shrunk toward the old framing's size, or moved up/down), instead of all-or-nothing.
test("fitFrame: the wanted box if it clears, else the biggest that does (shrunk first, then moved), never under the floor", () => {
  const want = { size: 0.8, y: 0.5 };
  assert.deepEqual(fitFrame(want, 0.5, () => true), want);
  // clears only at size <= 0.6: shrinks to the first step under it (steps of (0.8 - 0.5) / 8)
  const small = fitFrame(want, 0.5, (c) => c.size <= 0.6);
  assert.ok(small && small.size <= 0.6 && small.size > 0.5 && small.y === 0.5, JSON.stringify(small));
  // clears only below y 0.55: moved by the nearest shift at the wanted size
  assert.deepEqual(fitFrame(want, 0.5, (c) => c.y >= 0.55), { size: 0.8, y: 0.56 });
  // never under the floor, never outside y 0.3...0.7, none = null
  assert.equal(fitFrame(want, 0.7, (c) => c.size < 0.7), null);
  assert.equal(fitFrame(want, 0.5, (c) => c.y > 0.7), null);
  assert.equal(fitFrame({ size: 0.25, y: 0.5 }, 0.2, () => true), null); // too soft
  assert.deepEqual(fitFrame({ size: 0.4, y: 0.5 }, 0.9, () => true), { size: 0.4, y: 0.5 });
});

test("shoot3d: a text over the big box shrinks it instead of dropping to the old framing; no text, no change", () => {
  const sc = [dscene(0)];
  const t = (y) => ({ text: "229 TL", start: 0, end: 4, y, size: 0.06, weight: "heavy", color: "#FFFFFF", fill: "#000000", animation: "cut", exit: "cut", font: "modern", tracking: 0 });
  const o = (texts) => opts({ duration: 4, texts, layout: ratioLayout("9:16"), aspect: 1, boxOf: () => ({ x: 0.375, y: 0.2, w: 0.25, h: 0.4 }), sizeOf: () => ({ width: 2000, height: 2000 }) });
  const free = shoot3d(sc, o([]))[0].shot3d;
  assert.ok(Math.abs(free.size - 0.7467) < 1e-3);
  const hit = shoot3d(sc, o([t(0.35)]))[0].shot3d;
  assert.ok(hit, "a shot");
  // between the old framing (0.25 x 1.7778 = 0.444) and the big one
  assert.ok(hit.size < free.size - 0.01 && hit.size >= 0.444 - 1e-3, String(hit.size));
  assert.ok(hit.y >= 0.3 && hit.y <= 0.7);
});

test("shootStage3d: a text over the big box shrinks or moves it (round 6), the box never meets the text", () => {
  const free = stage(film3, [], HNE).scenes[1].shot3d;
  const hit = stage(film3, [word("OVER", 2, 4.4, 0.3)], HNE);
  assert.ok(hit, "a shot");
  const sh = hit.scenes[1].shot3d;
  assert.ok(sh.size <= free.size + 1e-9 && sh.size >= 0.3 && (sh.size < free.size || sh.y !== free.y), JSON.stringify([free, sh]));
});

test("shoot3d: the closing card plays the shot only when no other scene can", () => {
  const sc = [dscene(0), dscene(2.5), dscene(5)]; // 2.5 s, 2.5 s, 3 s (the card)
  assert.deepEqual(shoot3d(sc, opts({ duration: 8 })).map((x) => !!x.shot3d), [true, false, false]); // the card (3 s) is the longest, the first 2.5 s scene still wins
  assert.deepEqual(shoot3d([dscene(0), dscene(1)], opts({ duration: 4 })).map((x) => !!x.shot3d), [false, true]); // only the card is long enough
});
