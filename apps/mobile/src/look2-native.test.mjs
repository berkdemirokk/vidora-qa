// LOOK V2, work package D (docs/look-v2/LOOK-V2.md 15, 16): the December build's native additions
// (text timing, shapes, shake, palette, fade), each behind its own capability name (native-gate.ts
// look2). Without a capability a film is the one of the builds before; with one, only its fields appear.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { look2, setLook2Native, setSprint4Native, textCap } from "./native-gate.ts";
import { EDITORIAL_CUTS, buildEditorialSpec as buildRawSpec, cutById, editorialRoute } from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import { FEED_BAND, ratioLayout } from "./recipes/build.ts";
import { boxOf, contrast } from "./recipes/look.ts";
import { punchedBox, stageGeo } from "./recipes/stage.ts";
import { LIMITS, MAX_SHAKES, MAX_SHAPES, buildSpec, frameSize, specProblems } from "./product-templates.ts";
import { EDITORIAL_SAMPLE } from "./editorial-flow.ts";
import { EDITORIAL_PHOTO, LAVENDER_CUTOUT, LAVENDER_LOOK, SAMPLE_PRODUCTS, sampleSources } from "./sample-products.ts";

const CAPS = ["textTiming", "shapes", "shake", "palette", "fade", "photo3d"];
const RATIOS = ["9:16", "4:5", "1:1"];
/** stok films whose Retail hook flip (scene 1) the 3D shot takes in (owner's call, docs/photo3d); set from the build, see the December test. */
const FLIP_LOST = []; // round A: stok's photo beat comes on the second scene, so the 3D shot (which takes a run that starts at the photo beat) leaves the hook's flip alone; before: canta, ayakkabi, krem, kahve 9:16 and more
/** A sample product as the editor passes it: one photo, so the cut plays its one-photo film. */
const input = (p, over = {}) => ({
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
  cta: "Hemen sipariş ver",
  lang: "tr",
  look: p.look,
  ...sampleSources(p),
  ...over,
});
/** The lavender set: three seller photos and three AI shots (a photo-led film). */
const lavender = (over = {}) => ({
  ai: EDITORIAL_SAMPLE.ai.map((n) => n + ".jpg"),
  photos: EDITORIAL_SAMPLE.photos.map((n) => n + ".jpg"),
  cutouts: ["lav-cutout.png", null, null],
  name: "Lavanta Yağı",
  price: "349 TL",
  oldPrice: "449 TL",
  palette: "blush",
  music: null,
  watermark: false,
  quality: "720p",
  cta: "Hemen sipariş ver",
  lang: "tr",
  look: LAVENDER_LOOK,
  sizes: { photos: EDITORIAL_SAMPLE.photos.map(() => EDITORIAL_PHOTO), cutout: LAVENDER_CUTOUT },
  ...over,
});
/** Runs `fn` with the Sprint 4 gate and the given LOOK V2 capabilities, then turns both off again. */
function withCaps(caps, fn, s4 = true) {
  setSprint4Native(s4);
  setLook2Native(caps);
  try {
    return fn();
  } finally {
    setSprint4Native(false);
    setLook2Native([]);
  }
}
const build = (inp, id) => buildEditorialSpec(inp, cutById(id));
/** Every sample x cut (9:16), plus one sample in the feed shapes and the lavender set. */
function films(fn) {
  for (const cut of EDITORIAL_CUTS) {
    for (const p of SAMPLE_PRODUCTS) if (editorialRoute(input(p), cutById(cut.id)).route !== "lead") fn(build(input(p), cut.id), `${cut.id} ${p.id}`, p);
    for (const ratio of RATIOS.slice(1)) fn(build(input(SAMPLE_PRODUCTS[0], { ratio }), cut.id), `${cut.id} ${SAMPLE_PRODUCTS[0].id} ${ratio}`, SAMPLE_PRODUCTS[0]);
    fn(build(lavender(), cut.id), `${cut.id} lavender`, null);
  }
}
/** The fields and values only a capability may put into a spec. */
const OWN = {
  textTiming: (s) => s.texts.some((t) => "enter" in t || "exitDuration" in t || "noShadow" in t || t.animation === "stamp") || s.texts.length > 12,
  shapes: (s) => "shapes" in s || s.scenes.some((sc) => sc.background && "panel" in sc.background),
  shake: (s) => "shakes" in s || s.texts.some((t) => "strikeIn" in t),
  fade: (s) => s.scenes.some((sc) => sc.transition.kind === "fade" || "bleed" in sc),
};

test("gate: look2 needs the Sprint 4 build and the capability's name; textCap is 6, 12, 24", () => {
  assert.equal(textCap(), 6);
  assert.equal(look2("textTiming"), false);
  withCaps(CAPS, () => assert.equal(look2("textTiming"), false), false);
  withCaps([], () => assert.equal(textCap(), 12));
  withCaps(["shapes"], () => {
    assert.equal(look2("shapes"), true);
    assert.equal(look2("fade"), false);
    assert.equal(textCap(), 12);
  });
  withCaps(CAPS, () => assert.equal(textCap(), 24));
  // A native module that answers nonsense turns nothing on.
  for (const bad of [null, undefined, "textTiming", [1, null]]) withCaps(bad, () => CAPS.forEach((c) => assert.equal(look2(c), false)));
  assert.equal(LIMITS.maxTexts, 24);
});

test("no capability: the spec has none of the December fields, and the capabilities change nothing without Sprint 4", () => {
  for (const s4 of [false, true]) {
    const plain = [];
    withCaps([], () => films((spec, tag) => {
      for (const [cap, has] of Object.entries(OWN)) assert.equal(has(spec), false, `${tag}: ${cap} field with no capability (s4=${s4})`);
      plain.push(JSON.stringify(spec));
    }), s4);
    if (s4) continue;
    // The 1.2.0 binary reports no look2Features; even a wrong report cannot reach it.
    let i = 0;
    withCaps(CAPS, () => films((spec, tag) => assert.equal(JSON.stringify(spec), plain[i++], tag)), false);
  }
});

test("each capability alone puts only its own fields into a spec", () => {
  for (const cap of Object.keys(OWN)) {
    let used = false;
    withCaps([cap], () => films((spec, tag) => {
      assert.deepEqual(specProblems(spec), [], `${tag} with ${cap}`);
      for (const [other, has] of Object.entries(OWN)) if (other !== cap) assert.equal(has(spec), false, `${tag}: ${other} field with only ${cap}`);
      used = used || OWN[cap](spec);
    }));
    // (shapes alone: a shape carries dark type only where that type has no shadow, so it waits for textTiming)
    assert.equal(used, cap !== "shapes", `${cap} is used by some film`);
  }
  withCaps(["textTiming", "shapes"], () => {
    let used = false;
    films((spec) => (used = used || OWN.shapes(spec)));
    assert.ok(used, "shapes with textTiming");
  });
});

const luma = (hex) => contrast(hex, "#000000");
const sceneEnd = (spec, s) => spec.scenes[spec.scenes.indexOf(s) + 1]?.start ?? spec.duration;
/** The shape a text stands on: one alive with it whose box holds the text's centre. */
const carrier = (spec, t) =>
  (spec.shapes ?? []).find((sh) => {
    const hw = spec.ratio === "1:1" ? 1 : spec.ratio === "4:5" ? 1.25 : 16 / 9;
    const h = sh.kind === "disc" ? sh.width / hw : sh.height;
    return sh.start <= t.start + 1e-6 && sh.end >= t.end - 1e-6 && Math.abs((t.x ?? 0.5) - sh.x) <= sh.width / 2 && Math.abs(t.y - sh.y) <= h / 2;
  });

test("all capabilities: valid specs inside the limits; dark plain type has no shadow; type reads on its shape or its ground", () => {
  withCaps(CAPS, () => films((spec, tag, sample) => {
    assert.deepEqual(specProblems(spec), [], tag);
    assert.ok(spec.texts.length <= 24 && (spec.shapes?.length ?? 0) <= MAX_SHAPES && (spec.shakes?.length ?? 0) <= MAX_SHAKES, tag);
    assert.ok(spec.scenes.length <= 16, `${tag}: ${spec.scenes.length} scenes`);
    const setups = new Set(spec.scenes.filter((s) => s.mode === "cutout").map((s) => JSON.stringify([s.background, s.keys.map((k) => [k.x, k.y, k.scale]), (s.shots ?? []).map((x) => x.zoom), s.bleed])));
    assert.ok(setups.size <= 8, `${tag}: ${setups.size} cut-out set-ups`);
    for (const t of spec.texts) {
      if (t.animation === "pop") assert.equal(t.enter, 0.27, `${tag} ${t.text}`);
      if (t.animation === "stamp") assert.equal(t.enter, 0.13, `${tag} ${t.text}`);
      // (struck from its first frames: an old price never reads as the price)
      if (t.strike) assert.equal(t.strikeIn, 0.1, `${tag} ${t.text}`);
      if (t.fill || t.end - t.start <= 0.1) continue;
      // Dark plain type: only without the renderer's drop shadow (5.3).
      if (luma(t.color) < 4) assert.equal(t.noShadow, true, `${tag}: dark plain "${t.text}" keeps its shadow`);
      const on = carrier(spec, t);
      if (on) {
        assert.ok(contrast(t.color, on.color) >= 4.5, `${tag}: "${t.text}" ${t.color} on its shape ${on.color}`);
        continue;
      }
      // One-photo films: a plain text reads on the ground of every stage scene it stands on (the palette flip).
      if (!sample) continue;
      for (const s of spec.scenes) {
        if (s.mode !== "cutout" || s.start >= t.end - 1e-6 || sceneEnd(spec, s) <= t.start + 1e-6) continue;
        if (s.transition.kind === "fade" && t.end - s.start <= 0.3) continue;
        assert.ok(contrast(t.color, s.background.top) >= 4.5, `${tag}: "${t.text}" ${t.color} on ${s.background.top} at ${s.start}`);
      }
    }
    // A shape lives with the text it carries.
    for (const sh of spec.shapes ?? [])
      assert.ok(spec.texts.some((t) => !t.fill && carrier(spec, t) === sh), `${tag}: a ${sh.kind} with no text on it`);
    // A shake is the hit of a stamp.
    for (const k of spec.shakes ?? [])
      assert.ok(spec.texts.some((t) => t.animation === "stamp" && Math.abs(t.start + 0.133 - k.t) < 1e-3), `${tag}: shake at ${k.t} with no stamp`);
  }));
});

test("zones (5.4) with every capability: texts in the safe frame, the product clear of them (the seal sits on its corner)", () => {
  withCaps(CAPS, () => {
    for (const cut of EDITORIAL_CUTS)
      for (const p of SAMPLE_PRODUCTS.filter((x) => editorialRoute(input(x), cutById(cut.id)).route !== "lead"))
        for (const ratio of RATIOS) {
          const spec = build(input(p, { ratio }), cut.id), tag = `${cut.id} ${p.id} ${ratio}`;
          const layout = ratioLayout(ratio), frame = frameSize(ratio, "720p");
          const g = stageGeo({ cutoutSize: p.cutout, frame });
          const disc = (spec.shapes ?? []).find((s) => s.kind === "disc");
          const texts = spec.texts.filter((t) => t.end - t.start > 0.1).map((t) => {
            const b = boxOf(t, layout), x = t.x ?? 0.5;
            const h = t.fill ? b.h : Math.min(b.h, (0.8 * b.lines * t.size * frame.width) / frame.height);
            return { t, left: x - b.w / 2, right: x + b.w / 2, top: t.y - h / 2, bottom: t.y + h / 2 };
          });
          const [top, bottom, side] = layout.box ? [FEED_BAND.top, FEED_BAND.bottom, FEED_BAND.side] : [0.09, 0.8, 0.07];
          for (const b of texts) {
            const level = b.t.rotation ? boxOf({ ...b.t, rotation: 0 }, layout).h / 2 : (b.bottom - b.top) / 2;
            assert.ok(b.t.y - level >= top - 0.012 && b.t.y + level <= bottom + 0.012, `${tag} "${b.t.text}" y ${b.t.y - level}..${b.t.y + level}`);
            assert.ok(b.left >= side - 0.03 && b.right <= 1 - side + 0.03, `${tag} "${b.t.text}" x ${b.left}..${b.right}`);
          }
          // A shape stays in the frame's height (the band is wider than the frame on purpose).
          for (const sh of spec.shapes ?? []) assert.ok(sh.y > top && sh.y < bottom, `${tag} shape at y ${sh.y}`);
          spec.scenes.forEach((s, i) => {
            if (s.mode !== "cutout" || (s.shots?.[0]?.zoom ?? 1) > 1.2) return;
            const end = spec.scenes[i + 1]?.start ?? spec.duration;
            const zoom = Math.max(1, ...(s.shots ?? []).map((x) => x.zoom));
            // (the end card: its rest pose; before it the match-cut pose is on its way in, held through a dissolve)
            const boxes = (i === spec.scenes.length - 1 ? s.keys.slice(-1) : s.keys.slice(s.keys[0].y > s.keys[1].y + 0.05 ? 1 : 0)).map((k) => punchedBox(k, g, zoom));
            const box = { top: Math.min(...boxes.map((b) => b.top)), bottom: Math.max(...boxes.map((b) => b.bottom)), left: Math.min(...boxes.map((b) => b.left)), right: Math.max(...boxes.map((b) => b.right)) };
            if (!s.bleed) assert.ok(box.left >= -1e-3 && box.right <= 1 + 1e-3, `${tag} scene ${i} product cut by the frame ${box.left}..${box.right}`);
            // (a tall product may stand down to 0.86)
            assert.ok(box.bottom <= (layout.box ? 0.96 : 0.86) + 1e-3, `${tag} scene ${i} product down to ${box.bottom}`);
            for (const b of texts) {
              if (b.t.end <= s.start + 1e-6 || b.t.start >= end - 1e-6 || (disc && carrier(spec, b.t) === disc)) continue;
              // (a text that fades out over the dissolve into the end card belongs to the scene before)
              if (b.t.exit === "fade" && b.t.end - s.start <= 0.3) continue;
              const meets = box.top < b.bottom - 2e-3 && box.bottom > b.top + 2e-3 && box.left < b.right && box.right > b.left;
              assert.ok(!meets, `${tag} scene ${i}: product ${box.top.toFixed(3)}..${box.bottom.toFixed(3)} meets "${b.t.text}" ${b.top.toFixed(3)}..${b.bottom.toFixed(3)}`);
            }
          });
        }
  });
});

test("the December films: Retail flips its palette over a panel, Quiet floods to a light price, Social seals its saving", () => {
  // (the December looks themselves: with "photo3d" the flip of a Retail hook may play the 3D shot, photo3d.test.mjs)
  withCaps(CAPS.filter((c) => c !== "photo3d"), () => {
    const canta = SAMPLE_PRODUCTS.find((p) => p.id === "canta"), krem = SAMPLE_PRODUCTS.find((p) => p.id === "krem"), shoe = SAMPLE_PRODUCTS.find((p) => p.id === "ayakkabi");
    // Retail (stok): light hook over a panel, the flip at its half, a band under plain digits, a block on the end card.
    const stok = build(input(canta), "stok");
    const [h, m] = stok.scenes;
    // (the tan bag's light tones are its own hue: its panel is the dark role under cream, and the flip inverts the two)
    assert.ok(h.background.panel > 0 && m.background.panel === h.background.panel && m.background.bottom !== m.background.top, "the panel stays through the flip");
    assert.deepEqual([m.background.top, m.background.bottom], [h.background.bottom, h.background.top], "the two colours change places");
    assert.ok(luma(h.background.top) > luma(m.background.top), "light, then dark");
    assert.deepEqual(m.keys[0], { ...h.keys.at(-1), t: 0, ease: "linear" }, "a match cut");
    const names = stok.texts.filter((t) => t.text === "ÇANTA");
    assert.equal(names.length, 2);
    assert.ok(names[0].end === m.start && names[1].start === m.start && names[1].animation === "cut" && names[0].color !== names[1].color, "the name's copy starts on the cut");
    const band = stok.shapes.find((s) => s.width > 1);
    const hero = stok.texts.find((t) => t.animation === "stamp");
    assert.ok(band && hero && band.start === hero.start && band.end === hero.end && band.y === hero.y && band.rotation === hero.rotation && band.animation === "stamp");
    assert.ok(hero.fitWidth === 0.74 && hero.fill === "" && hero.noShadow === true);
    assert.equal(stok.shakes.length, 1);
    const big = stok.texts.find((t) => t.strike && t.size > 0.1);
    assert.ok(big && big.end === hero.start && big.y === hero.y, "the old price at display size until the band lands on it");
    const end = stok.scenes.at(-1);
    // (the tan bag has two grounds, cream and its dark role: the card takes the one the scene before left free)
    assert.ok(end.background.panel > 0 && end.background.top !== end.background.bottom, "an end card over a panel");
    assert.ok(stok.shapes.some((s) => s.width === 0.56 && s.rotation === -3 && s.end === stok.duration), "the end block");
    // Quiet (signature): light cover, the price in dark type on a light ground reached by a dissolve.
    const sig = build(input(krem), "signature");
    assert.ok(luma(sig.scenes[0].background.top) > 10 && sig.scenes[0].background.glow !== sig.scenes[0].background.top);
    // No dissolve between two scenes (the renderer dissolves the scene layer only: two poses showed the
    // product twice); the price scene is reached by a cut and stands on a light ground.
    assert.ok(sig.scenes.slice(0, -1).every((s) => s.transition.kind !== "fade"));
    const slot = sig.texts.find((t) => t.text === krem.price.tr && t.size >= 0.1 && t.start < sig.scenes.at(-1).start);
    const priced = sig.scenes.filter((s) => s.start <= slot.start + 1e-6).at(-1);
    assert.ok(luma(priced.background.top) > 10 && slot.noShadow === true);
    // signature ends on a detail (the camera is close): a cut into the end card. sakin-luks ends on a turn:
    // a dissolve, the product holding its pose through it and the type cross-fading with the ground.
    assert.equal(sig.scenes.at(-1).transition.kind, "cut");
    const calm = build(input(krem), "sakin-luks"), card = calm.scenes.at(-1);
    assert.deepEqual(card.transition, { kind: "fade", duration: 0.27 });
    assert.deepEqual([card.keys[0].t, card.keys[1].t, card.keys[2].t], [0, 0.27, 0.67]);
    assert.deepEqual({ ...card.keys[1], t: 0 }, card.keys[0], "the pose holds through the dissolve");
    const out = calm.texts.filter((t) => Math.abs(t.end - (card.start + 0.27)) < 1e-6);
    assert.ok(out.length >= 1 && out.every((t) => t.exit === "fade" && t.exitDuration === 0.27), "what ends on the join fades out over it");
    const first = calm.texts.filter((t) => t.start === card.start);
    assert.ok(first.length >= 1 && first.every((t) => t.animation === "fade" && t.enter === 0.27), "the card's name fades in");
    assert.ok(!sig.shakes && !sig.shapes, "Quiet: no shake, no shape");
    // Social (ritim): the numeral stamps, the saving is a disc with two lines.
    const ritim = build(input(shoe), "ritim");
    const disc = ritim.shapes.find((s) => s.kind === "disc");
    assert.ok(disc && disc.rotation === -12 && ritim.texts.filter((t) => carrier(ritim, t) === disc).length === 2);
    assert.ok(ritim.texts.some((t) => t.animation === "stamp") && ritim.shakes.length === 1);
    // A photo-led film takes the timing, the hit and the shapes of its price scene and end card (the best
    // material must not get the older look); no dissolve, no panel.
    const full = build(lavender(), "stok");
    assert.ok(full.shapes.some((s) => s.kind === "rect" && s.width > 1 && s.animation === "stamp"), "the band under the price");
    assert.ok(full.shapes.some((s) => s.kind === "rect" && s.end === full.duration), "the block of the end card");
    assert.ok(full.scenes.every((s) => s.transition.kind !== "fade" && !s.background?.panel));
    assert.ok(full.texts.some((t) => t.enter === 0.27));
  });
  // The production set (all caps): every stok film that flips without "photo3d" still flips, except the ones whose flip the 3D shot takes in.
  const flips = (s) => {
    const [h, m] = s.scenes;
    // (scene 1 is the hook's second half on another ground: the palette turned)
    return m.mode === "cutout" && !!(h.background && m.background) && (m.background.top !== h.background.top || m.background.bottom !== h.background.bottom);
  };
  const was = withCaps(CAPS.filter((c) => c !== "photo3d"), () => SAMPLE_PRODUCTS.flatMap((p) => RATIOS.map((ratio) => flips(build(input(p, { ratio }), "stok")))));
  const lost = withCaps(CAPS, () =>
    SAMPLE_PRODUCTS.flatMap((p) => RATIOS.map((ratio) => ({ s: build(input(p, { ratio }), "stok"), tag: `${p.id} ${ratio}` }))).filter(({ s }, i) => was[i] && !flips(s)).map(({ s, tag }) => (s.scenes.some((x) => x.shot3d) ? tag : tag + " (no shot)")),
  );
  assert.ok(was.filter(Boolean).length >= 4, "the flip exists without photo3d");
  assert.deepEqual(lost, FLIP_LOST);
});

test("validator: the new fields, their ranges, and where they belong", () => {
  const scene = (start, over = {}) => ({ start, image: "file:///tmp/a.png", mode: "cutout", keys: [], transition: { kind: "cut", duration: 0 }, ...over });
  const base = buildSpec({ template: "campaign", palette: "blush", product: "file:///tmp/a.png", headline: "A", price: "", badge: "", cta: "", quality: "720p", watermark: false, music: null });
  const spec = (over = {}, sc = {}) => ({ ...base, duration: 9, scenes: [scene(0), scene(4, sc)], ...over });
  const text = (over) => ({ text: "T", start: 0, end: 5, y: 0.5, size: 0.05, weight: "heavy", color: "#FFFFFF", fill: "", animation: "stamp", ...over });
  const shape = (over) => ({ kind: "rect", x: 0.5, y: 0.3, width: 1.3, height: 0.2, color: "#E55C19", start: 1, end: 5, animation: "stamp", ...over });
  const p = (over, sc) => specProblems(spec(over, sc));
  assert.deepEqual(p({ texts: [text({ enter: 0.13, exitDuration: 0.2, noShadow: true, strike: true, strikeIn: 0.2 })] }), []);
  for (const bad of [{ enter: -0.1 }, { enter: 1.1 }, { exitDuration: 3 }, { noShadow: 1 }, { strikeIn: 2.5 }])
    assert.equal(p({ texts: [text(bad)] }).length, 1, JSON.stringify(bad));
  assert.deepEqual(p({ shapes: [shape({}), shape({ kind: "disc", width: 0.27, rotation: -12, opacity: 0.28, corner: 0.5, animation: "pop", enter: 0.27 })] }), []);
  for (const bad of [{ kind: "star" }, { width: 0 }, { width: 2.1 }, { color: "gold" }, { animation: "spin" }, { end: 1 }, { end: 10 }, { corner: 0.6 }, { opacity: 2 }, { enter: 2 }])
    assert.deepEqual(p({ shapes: [shape(bad)] }), ["shapes"], JSON.stringify(bad));
  assert.deepEqual(p({ shapes: Array.from({ length: 13 }, () => shape({})) }), ["shapes"]);
  assert.deepEqual(specProblems({ ...base, shapes: [shape({})] }), ["shapes"], "multi-scene videos only");
  assert.deepEqual(p({ shakes: [{ t: 3.7, amount: 0.015 }] }), []);
  for (const bad of [{ t: -1, amount: 0.015 }, { t: 9, amount: 0.015 }, { t: 1, amount: 0.06 }])
    assert.deepEqual(p({ shakes: [bad] }), ["shakes"], JSON.stringify(bad));
  assert.deepEqual(p({ shakes: Array.from({ length: 9 }, (_, i) => ({ t: i * 0.5, amount: 0.01 })) }), ["shakes"]);
  const bg = { top: "#F3EBE7", bottom: "#C48262", glow: "#F3EBE7", floor: false, image: "", imageX: 0, imageWidth: 1 };
  assert.deepEqual(p({}, { background: { ...bg, panel: 0.6 }, transition: { kind: "fade", duration: 0.27 }, bleed: true }), []);
  assert.deepEqual(p({}, { background: { ...bg, panel: 1 } }), ["scene 1 background panel"]);
  assert.deepEqual(p({}, { mode: "photo", bleed: true }), ["scene 1 bleed"]);
});

test("Swift (as text): the records, the capability list, the cut-out key and the validator", () => {
  const swift = fs.readFileSync(new URL("../modules/karevia-editor/ios/KareviaProductModule.swift", import.meta.url), "utf8");
  assert.match(swift, /Function\("look2Features"\) \{ \(\) -> \[String\] in\s+return \["textTiming", "shapes", "shake", "palette", "fade", "productCrop", "photo3d"\]/);
  // Sprint 4's flag is untouched.
  assert.match(swift, /Function\("sprint4Features"\) \{ \(\) -> Bool in\s+return true/);
  for (const field of [
    "var enter: Double = 0.5",
    "var exitDuration: Double = 0",
    "var noShadow: Bool = false",
    "var strikeIn: Double = 0",
    "var panel: Double = 0",
    "var bleed: Bool = false",
    "var shapes: [ProductShapeSpec] = []",
    "var shakes: [ProductShakeSpec] = []",
    "var opacity: Double = 1",
    "var amount: Double = 0.015",
  ])
    assert.ok(swift.includes("@Field " + field), field);
  assert.match(swift, /spec\.texts\.count <= 24/);
  assert.match(swift, /spec\.shapes\.count <= 12, spec\.shakes\.count <= 8/);
  const key = swift.slice(swift.indexOf("static func cutoutKey"), swift.indexOf("static func prepareScenes"));
  assert.ok(key.includes("bg.panel") && key.includes("s.bleed"), "cutoutKey holds panel and bleed");
  assert.ok(key.includes("s.productCrop"), "cutoutKey holds the crop");
  assert.ok(swift.includes("@Field var productCrop: [Double]? = nil") && swift.includes("crop.count == 4"), "productCrop field and validator");
  assert.ok(swift.includes('case "stamp":') && swift.includes('kind == "fade"') && swift.includes("!text.noShadow"));
  assert.match(swift, /AsyncFunction\("productPalette"\) \{ \(source: URL\) async throws -> \[String\] in/);
  // A spec without the new fields takes the old paths: the defaults reproduce today's numbers.
  assert.ok(swift.includes("let fit: CGFloat = spec.bleed ? fitBleed : fitWide"));
  assert.ok(swift.includes("let fitWide: CGFloat = min(1, W * 0.9 / max(1, maxScale * H * aspect))"));
});
