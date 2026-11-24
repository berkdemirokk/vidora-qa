// v2 sprint (WP2 + WP3): the intent of the recipe direction, measured on the
// built spec of every editorial cut: no static holds, per-cut motion bands,
// endings that keep gliding, distinct openings and closings, no wipe in
// sakin-luks, vignette <= 0.2, and an end lockup that is readable and clear of
// the product. The numbers are proxies of the ffmpeg targets in
// docs/superpowers/specs/2026-11-23-rakipleri-gecme-v2.md (mean frame
// difference needs a rendered video; this runs on the spec).
import assert from "node:assert/strict";
import test from "node:test";
import { setSprint4Native } from "./native-gate.ts";
import { EDITORIAL_CUTS, buildEditorialSpec as buildRawSpec, cutById, cutShotScenes, cutWindows } from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import { boxOf } from "./recipes/look.ts";
import { assertEndCard, assertLookTexts } from "./test-support/look-v2.mjs";
import { ratioLayout } from "./recipes/build.ts";
import { specProblems } from "./product-templates.ts";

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
const LONG = "Organik soğuk sıkım lavanta yağı, cam damlalıklı şişe 50 ml".slice(0, 60);
/** The finished video (LOOK V2: hook, price scene and end card laid over the cut's shots). */
const video = (over = {}, cut) => buildEditorialSpec({ ...BASE, ...over }, cut);
/**
 * This file directs the SHOT LISTS: `build` is the video with the cut's own shots as its scenes,
 * one per shot (cutShotScenes), which is how they play outside LOOK V2's three windows.
 */
const build = (over = {}, cut) => ({ ...video(over, cut), scenes: cutShotScenes({ ...BASE, ...over }, cut) });
// The karusel is a looping carousel (first frame = last frame by design, WP11 reworks it).
// The before/after and grid cuts (needs: sprint4) are one still scene each.
const DIRECTED = EDITORIAL_CUTS.filter((c) => c.id !== "karusel" && !c.needs);
const kind = (image) =>
  image === AI[0] ? "context" : image === AI[1] ? "hand" : image === AI[2] ? "macro" : "photo";

/**
 * Camera motion per second of a key segment: zoom change (ln) plus the pan in
 * frame fractions (offset x zoom); in depth mode the offsets are camera moves
 * (-1...1) that shift the picture only a little.
 */
const segRate = (a, b, mode) => {
  const dt = b.t - a.t;
  // Depth (KareviaProductModule drawDepthScene): the layers grow by only
  // about 0.5-0.6 of the dolly and the pan is at most ~0.03 of the frame.
  const pan = Math.hypot(b.x - a.x, b.y - a.y) * (mode === "depth" ? 0.03 : (a.scale + b.scale) / 2);
  const zoom = Math.abs(Math.log(b.scale / a.scale)) * (mode === "depth" ? 0.55 : 1);
  return (zoom + pan) / dt;
};
const shotRate = (scene) => {
  let path = 0;
  for (let i = 1; i < scene.keys.length; i++)
    path += segRate(scene.keys[i - 1], scene.keys[i], scene.mode) * (scene.keys[i].t - scene.keys[i - 1].t);
  return path / scene.keys.at(-1).t;
};
const lens = (spec) => spec.scenes.map((s, i) => (spec.scenes[i + 1]?.start ?? spec.duration) - s.start);
const meanRate = (spec) => {
  const l = lens(spec);
  return spec.scenes.reduce((sum, s, i) => sum + shotRate(s) * l[i], 0) / spec.duration;
};
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

test("no shot holds a static crop: every key segment moves, no settle hold", () => {
  for (const cut of DIRECTED) {
    const spec = build({}, cut);
    spec.scenes.forEach((s, i) => {
      for (let j = 1; j < s.keys.length; j++) {
        const dt = s.keys[j].t - s.keys[j - 1].t;
        // A 1 s window can never be a still: a segment over 0.4 s moves at 2 %/s at least.
        if (dt > 0.4)
          assert.ok(segRate(s.keys[j - 1], s.keys[j], s.mode) >= 0.02, `${cut.id} shot ${i} segment ${j}`);
      }
      if (s.mode === "cards" || i === spec.scenes.length - 1) return; // the closing glide has its own test
      assert.ok(shotRate(s) >= 0.045, `${cut.id} shot ${i} moves ${(shotRate(s) * 100).toFixed(1)} %/s`);
    });
  }
});

test("the last shot keeps gliding at 5-10 %/s under the end lockup (a freeze is under about 5), in every shape", () => {
  for (const cut of DIRECTED)
    for (const ratio of RATIOS) {
      const spec = build({ ratio }, cut);
      const last = spec.scenes.at(-1);
      const rate = shotRate(last);
      assert.ok(rate >= 0.05 && rate <= 0.1, `${cut.id} ${ratio} closing ${(rate * 100).toFixed(1)} %/s`);
      // (a cut re-authored for LOOK V2 13 ends on the end card's own slot: as long as the card)
      if (cut.priceAt) assert.equal(last.start, cutWindows(cut).end, `${cut.id} closes on the end card's slot`);
      else assert.ok(spec.duration - last.start >= 1.4 && spec.duration - last.start <= 1.8, `${cut.id} closes in about 1.6 s`);
    }
});

test("opening and closing sources differ per cut; openings differ across cuts; the closing is no longer the hero everywhere", () => {
  const open = {},
    close = {};
  for (const cut of DIRECTED) {
    const spec = build({}, cut);
    open[cut.id] = kind(spec.scenes[0].image);
    close[cut.id] = kind(spec.scenes.at(-1).image);
    assert.notEqual(open[cut.id], close[cut.id], `${cut.id} opens and ends on ${open[cut.id]}`);
    assert.notEqual(spec.scenes[0].image, spec.scenes.at(-1).image, cut.id);
  }
  // The named openings.
  assert.equal(open.lookbook, "photo", "lookbook opens on the flat lay");
  assert.equal(open.detay, "macro", "detay opens on the macro");
  const kanit = build({}, cutById("kanit"));
  assert.equal(kanit.scenes[0].image, BASE.photos[0], "kanit opens on the original photo");
  assert.equal(kanit.insets[0].uri, BASE.photos[0]);
  assert.ok(kanit.insets[0].start >= kanit.scenes[1].start, "the proof card is not on top of its own full-frame photo");
  // Across all ten cuts (the karusel opens on its first card).
  const opens = EDITORIAL_CUTS.map((c) => build({}, c).scenes[0].image);
  const count = (xs, v) => xs.filter((x) => x === v).length;
  assert.ok(new Set(opens).size >= 4, `${new Set(opens).size} distinct openings`);
  // Sixteen cuts share four sources: five each at most (was three of ten).
  for (const o of new Set(opens)) assert.ok(count(opens, o) <= 5, `${o} opens ${count(opens, o)} cuts`);
  // Closings: two AI kinds share the nine directed cuts (was 8 of 9 on the context hero).
  const closes = Object.values(close);
  assert.ok(new Set(closes).size >= 2);
  // Fifteen directed cuts close on two kinds (the lockup test pins context / hand): eight each at most (was five of nine).
  for (const k of new Set(closes)) assert.ok(count(closes, k) <= 8, `${k} closes ${count(closes, k)} cuts`);
});

test("per-cut motion bands: sakin-luks stays calm, ritim / doruk / kutu / signature are energetic, kanit sits between", () => {
  const rate = Object.fromEntries(DIRECTED.map((c) => [c.id, meanRate(build({}, c))]));
  assert.ok(rate["sakin-luks"] >= 0.06 && rate["sakin-luks"] <= 0.13, `sakin-luks ${rate["sakin-luks"]}`);
  for (const id of ["ritim", "doruk", "kutu", "signature"]) {
    assert.ok(rate[id] >= 0.09, `${id} ${rate[id]}`);
    assert.ok(rate[id] > rate["sakin-luks"], `${id} busier than sakin-luks`);
  }
  assert.ok(rate.kanit >= 0.07 && rate.kanit < rate.ritim, `kanit ${rate.kanit} sits below ritim`);
  // sakin-luks is not forced to energetic: no hard-hitting transitions, no flash or whip.
  const calm = build({}, cutById("sakin-luks"));
  for (const s of calm.scenes) assert.ok(["cut", "blur"].includes(s.transition.kind), s.transition.kind);
});

test("pacing: median shot 0.8-1.2 s on kanit, kutu, ritim; no shot over 1.8 s; open and close at most 2 s (the signature keeps its 2 s title open)", () => {
  for (const id of ["kanit", "kutu", "ritim"]) {
    const m = median(lens(build({}, cutById(id))));
    assert.ok(m >= 0.8 && m <= 1.2, `${id} median ${m}`);
  }
  for (const cut of DIRECTED) {
    const l = lens(build({}, cut));
    // (the price scene's and the end card's own slots of a re-authored cut are as long as those scenes)
    const slots = cut.priceAt ? [cut.priceAt[0], cutWindows(cut).end] : [];
    l.forEach((len, i) => {
      if (slots.includes(cut.shots[i].start)) return;
      if (i === 0 || i === l.length - 1) assert.ok(len <= 2, `${cut.id} open/close ${len}`);
      else assert.ok(len <= 1.8, `${cut.id} shot ${i} ${len}`);
    });
    // The open is about 1.5 s on the re-timed cuts.
    if (["kutu", "ritim", "sakin-luks", "detay"].includes(cut.id)) assert.equal(l[0], 1.5, cut.id);
  }
});

test("no wipe in sakin-luks; vignette is 0.2 at most in every cut and shape", () => {
  const calm = build({}, cutById("sakin-luks"));
  assert.ok(calm.scenes.every((s) => s.transition.kind !== "wipe"));
  for (const cut of EDITORIAL_CUTS)
    for (const ratio of RATIOS)
      assert.ok(build({ ratio }, cut).look.vignette <= 0.2, `${cut.id} ${ratio}`);
});

test("doruk: leak strength and saturation down, no negative fade", () => {
  const spec = build({}, cutById("doruk"));
  // (its tinted leaks went with the strobe letters)
  assert.ok((spec.leaks ?? []).every((l) => !l.color && l.strength <= 0.65));
  assert.ok(spec.grade.saturation <= 0.05);
  assert.ok(spec.grade.fade >= 0);
});

test("wide-shot crops leave x = 0.5: the signature context pushes come from the third lines", () => {
  const sig = cutById("signature");
  const wide = sig.shots.filter((s) => s.source === "context" && (s.mode ?? "photo") === "photo" && s.crop.scale >= 1.4);
  assert.ok(wide.length >= 3);
  for (const s of wide) assert.ok(Math.abs(s.crop.x - 0.5) >= 0.1 - 1e-9, `${s.start} x ${s.crop.x}`);
  assert.ok(wide.some((s) => s.crop.x < 0.4) && wide.some((s) => s.crop.x > 0.6), "left and right thirds");
  // Depth on the opening and closing AI shots (was one of 13).
  assert.ok(sig.shots.filter((s) => s.mode === "depth").length >= 3);
});

// MARK: End lockup

const FRAME_H = { "9:16": 16 / 9, "4:5": 1.25, "1:1": 1 };
test("end card: name, price and call line, readable, built in 0.6 s and then still, to the last frame (every cut and shape)", () => {
  for (const cut of EDITORIAL_CUTS.filter((c) => !c.needs))
    for (const ratio of RATIOS) {
      const tag = `${cut.id} ${ratio}`;
      const spec = video({ ratio, cutouts: ["cutout.png"], cta: "Hemen sipariş ver" }, cut);
      assert.deepEqual(specProblems(spec), [], tag);
      assertLookTexts(spec, tag);
      assertEndCard(spec, cut, true, tag);
      const e0 = cutWindows(cut).end;
      const end = spec.texts.filter((t) => t.start >= e0 - 1e-6);
      const [name, price, cta] = ["Lavanta Yağı", "349 TL", "Hemen sipariş ver"].map((x) =>
        end.find((t) => t.text.toLocaleUpperCase("tr") === x.toLocaleUpperCase("tr")),
      );
      assert.ok(name && price && cta, `${tag} name, price and call line`);
      // Cap height (about 0.7 of the size, a width fraction) in frame heights.
      const cap = (name.size * 0.7) / FRAME_H[ratio];
      assert.ok(cap >= 0.03, `${tag} cap height ${(cap * 100).toFixed(1)} %`);
      assert.ok(price.size >= 0.07, `${tag} price ${price.size}`);
      // Name +0, price +0.15, call line +0.4: the last entrance; the product has settled by +0.6.
      assert.deepEqual([name.start, price.start, cta.start].map((t) => Math.round((t - e0) * 100) / 100), [0, 0.15, 0.4], tag);
      const card = spec.scenes.at(-1);
      assert.equal(card.mode, "cutout", tag);
      // (the product settles by +0.6 and then only drifts to its full size: a last key at the scene's end)
      const settle = card.keys.at(-1).t > 0.6 ? card.keys.at(-2) : card.keys.at(-1);
      assert.ok(settle.t <= 0.6, `${tag} still after ${settle.t} s`);
      assert.ok(spec.duration - e0 >= 2.5 && spec.duration - e0 <= 3 + 1e-9, `${tag} ${spec.duration - e0} s long`);
      // The call pill's bottom edge stays above the platform's caption zone.
      const cb = boxOf(cta, ratioLayout(ratio));
      assert.ok(cta.y + cb.h / 2 <= (ratio === "9:16" ? 0.78 : 0.92) + 2e-3, `${tag} call pill bottom`);
    }
});

test("end card: the texts clear each other and the product's box (all shapes, long Turkish names, both binaries' text caps)", () => {
  for (const s4 of [false, true]) {
    setSprint4Native(s4);
    try {
      for (const cut of EDITORIAL_CUTS.filter((c) => !c.needs || s4))
        for (const ratio of RATIOS)
          for (const name of ["Lavanta Yağı", LONG, "Çok Uzun Bir Lavanta Yağı Hediye Seti Özel Üretim Şişe"]) {
            const spec = video({ ratio, name, price: "1.249,90 TL", oldPrice: "1.499,90 TL", cutouts: ["cutout.png"], cta: "Hemen sipariş ver" }, cut);
            const tag = `${cut.id} ${ratio} s4=${s4} "${name.slice(0, 12)}"`;
            assert.deepEqual(specProblems(spec), [], tag);
            const layout = ratioLayout(ratio);
            const e0 = cutWindows(cut).end;
            const boxes = spec.texts
              .filter((t) => t.start >= e0 - 1e-6)
              .map((t) => {
                const b = boxOf(t, layout), x = t.x ?? 0.5;
                return { text: t.text, x0: x - b.w / 2, x1: x + b.w / 2, y0: t.y - b.h / 2, y1: t.y + b.h / 2, lines: b.lines };
              });
            assert.ok(boxes.length >= 3, tag);
            for (const b of boxes) assert.ok(b.lines <= 2, `${tag} ${b.text}`);
            boxes.forEach((a, i) =>
              boxes.slice(i + 1).forEach((b) => {
                const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
                assert.ok(ox <= 0.01 || oy <= 0.004, `${tag}: "${a.text}" on "${b.text}"`);
              }),
            );
            // The product's rest box (its last key) meets no text.
            const k = spec.scenes.at(-1).keys.at(-1);
            for (const b of boxes)
              assert.ok(b.y1 <= k.y - k.scale / 2 + 2e-3 || b.y0 >= k.y + k.scale / 2 - 2e-3, `${tag}: "${b.text}" on the product`);
            assert.ok(k.scale >= 0.12, `${tag} product ${k.scale}`);
          }
    } finally {
      setSprint4Native(false);
    }
  }
});

// MARK: Distinct frames, move variety, climax

const crop = (k) => ({ s: k.scale, x: k.x, y: k.y });
/** Two crops of one source are the same picture unless one differs enough. */
const alike = (a, b) => Math.abs(a.s - b.s) < 0.1 && Math.abs(a.x - b.x) < 0.05 && Math.abs(a.y - b.y) < 0.05;

test("first and last frames are distinct across the directed cuts (source and crop, not just the picture)", () => {
  for (const [name, pick] of [
    ["opening", (spec) => ({ scene: spec.scenes[0], key: spec.scenes[0].keys[0] })],
    ["closing", (spec) => ({ scene: spec.scenes.at(-1), key: spec.scenes.at(-1).keys[0] })],
  ]) {
    const frames = DIRECTED.map((cut) => {
      const { scene, key } = pick(build({}, cut));
      return { id: cut.id, kind: kind(scene.image), mode: scene.mode, ...crop(key) };
    });
    for (let i = 0; i < frames.length; i++)
      for (let j = i + 1; j < frames.length; j++) {
        const a = frames[i],
          b = frames[j];
        assert.ok(
          a.kind !== b.kind || a.mode !== b.mode || !alike(a, b),
          `${name}: ${a.id} and ${b.id} share ${a.kind} ${JSON.stringify(crop(a))}`,
        );
      }
  }
});

test("moves vary: at least a quarter of the shots are pulls or trucks, and every cut has a truck", () => {
  for (const cut of DIRECTED) {
    const spec = build({}, cut);
    let pulls = 0,
      trucks = 0,
      n = 0;
    for (const s of spec.scenes) {
      if (s.mode === "cards" || s.mode === "cutout") continue;
      n++;
      const a = s.keys[0],
        b = s.keys.at(-1);
      const ln = Math.log(b.scale / a.scale);
      const pan = Math.hypot(b.x - a.x, b.y - a.y) * (s.mode === "depth" ? 0.2 : (a.scale + b.scale) / 2);
      if (ln < -0.03) pulls++;
      else if (pan > Math.abs(ln) && s.mode !== "depth") trucks++;
    }
    assert.ok(trucks >= 1, `${cut.id} has no truck`);
    assert.ok((pulls + trucks) / n >= 0.25, `${cut.id}: ${pulls} pulls + ${trucks} trucks of ${n}`);
  }
});

test("kutu has a climax: two half-second shots in the last third, before the close", () => {
  const l = lens(build({}, cutById("kutu")));
  const lastThird = l.slice(Math.floor((l.length * 2) / 3), -1);
  assert.ok(lastThird.filter((x) => x <= 0.5).length >= 2, JSON.stringify(l));
});

test("thin material: the closing shot does not repeat the opening picture when another photo exists", () => {
  for (const cut of DIRECTED) {
    const spec = build({ ai: [null, null, null], photos: ["p0.jpg", "p1.jpg", "p2.jpg"] }, cut);
    assert.notEqual(spec.scenes[0].image, spec.scenes.at(-1).image, cut.id);
  }
});
