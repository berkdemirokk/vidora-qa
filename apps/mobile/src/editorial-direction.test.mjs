// v2 sprint (WP2 + WP3): the intent of the recipe direction, measured on the
// built spec of every editorial cut: no static holds, per-cut motion bands,
// endings that keep gliding, distinct openings and closings, no wipe in
// sakin-luks, vignette <= 0.2, and an end lockup that is readable and clear of
// the product. The numbers are proxies of the ffmpeg targets in
// docs/superpowers/specs/2026-11-23-rakipleri-gecme-v2.md (mean frame
// difference needs a rendered video; this runs on the spec).
import assert from "node:assert/strict";
import test from "node:test";
import { EDITORIAL_CUTS, buildEditorialSpec, cutById } from "./recipes/editorial.ts";
import { estimateLines, ratioLayout, textHalfHeight } from "./recipes/build.ts";
import { specProblems } from "./product-templates.ts";
import { shotPlacement } from "./cloud-rules.ts";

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
const build = (over = {}, cut) => buildEditorialSpec({ ...BASE, ...over }, cut);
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
      assert.ok(spec.duration - last.start >= 1.4 && spec.duration - last.start <= 1.8, `${cut.id} closes in about 1.6 s`);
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
    l.forEach((len, i) => {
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
  assert.ok(spec.leaks.every((l) => l.strength <= 0.65));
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

/**
 * Where the product sits in the AI shots after WP1: the placed rect of
 * cloud-rules shotPlacement (one source of truth; a tall product, the
 * tallest case), its top edge on the 9:16 image. A frame shows the image at
 * `scale` x (1.778 / frame height in widths) around the crop point.
 */
const topOf = (style) => {
  const p = shotPlacement(style, 0, { width: 400, height: 1000 });
  return p.y - p.scale / 2;
};
const PRODUCT_TOP = { context: topOf("shot-context"), hand: topOf("shot-hand") };
const FRAME_H = { "9:16": 16 / 9, "4:5": 1.25, "1:1": 1 };
// Depth keys are camera offsets: the image stays centred (y 0.5).
const productTopInFrame = (key, ratio, mode, source) =>
  0.5 + (PRODUCT_TOP[source] - (mode === "depth" ? 0.5 : key.y)) * ((16 / 9) * key.scale) / FRAME_H[ratio];
const box = (t, layout) => {
  const lines = estimateLines(t.text, t.size, t.font, t.tracking);
  const half = textHalfHeight(lines, t.size, false, layout.tall);
  return { top: t.y - half, bottom: t.y + half, lines };
};

test("end lockup: title-size name over a small price line, readable cap height, ends with the video", () => {
  for (const cut of EDITORIAL_CUTS.filter((c) => c.end))
    for (const ratio of RATIOS) {
      const spec = build({ ratio }, cut);
      const [name, price] = spec.texts.filter((t) => t.end === spec.duration && !(t.size > 0.2));
      assert.equal(name.text, "Lavanta Yağı", `${cut.id} ${ratio}`);
      assert.equal(price.text, "349 TL");
      // The WP3 cap height holds for names up to 20 characters (longer ones wrap to two lines and shrink).
      const mid = build({ ratio, name: "Organik Lavanta Yağı" }, cut).texts.find((t) => t.end === spec.duration && !(t.size > 0.2));
      assert.ok((mid.size * 0.7) / FRAME_H[ratio] >= 0.04, `${cut.id} ${ratio} 20-character cap height`);
      // Cap height (about 0.7 of the size, a width fraction) in frame heights.
      const cap = (name.size * 0.7 * 1) / FRAME_H[ratio];
      assert.ok(cap >= 0.04, `${cut.id} ${ratio} cap height ${(cap * 100).toFixed(1)} %`);
      assert.ok(price.size >= 0.037 && price.size <= name.size * 0.5 && price.y > name.y, `${cut.id} ${ratio} price line: readable (>= 40 px at 1080), at most half the name`);
      // On screen for at least 1.2 s of the closing shot.
      assert.ok(spec.duration - name.start >= 1.2, `${cut.id} lockup length`);
    }
});

test("end lockup: in the top band, name and price do not overlap, clear of the product at both ends of the closing glide (all shapes, long Turkish names)", () => {
  for (const cut of EDITORIAL_CUTS.filter((c) => c.end))
    for (const ratio of RATIOS)
      for (const name of ["Lavanta Yağı", LONG, "Çok Uzun Bir Lavanta Yağı Hediye Seti Özel Üretim Şişe"]) {
        const spec = build({ ratio, name, price: "1.249,90 TL" }, cut);
        assert.deepEqual(specProblems(spec), [], `${cut.id} ${ratio}`);
        const layout = ratioLayout(ratio);
        const [n, p] = spec.texts.filter((t) => t.end === spec.duration && !(t.size > 0.2));
        const nb = box(n, layout),
          pb = box(p, layout);
        const tag = `${cut.id} ${ratio} "${name.slice(0, 12)}"`;
        assert.ok(nb.lines <= 2 && pb.lines === 1, tag);
        assert.ok(nb.bottom <= pb.top + 1e-9, `${tag} name over price`);
        assert.ok(nb.top >= layout.top - 1e-9 && pb.bottom <= layout.bottom, `${tag} inside the band`);
        // Top band: the lower half of the frame stays with the product.
        assert.ok(pb.bottom <= 0.36, `${tag} lockup bottom ${pb.bottom.toFixed(3)}`);
        // The closing AI shot leaves the band empty at both ends of its glide.
        const last = spec.scenes.at(-1);
        assert.ok(["context", "hand"].includes(kind(last.image)), tag);
        for (const k of [last.keys[0], last.keys.at(-1)])
          assert.ok(
            productTopInFrame(k, ratio, last.mode, kind(last.image)) - pb.bottom >= 0.02,
            `${tag} product top ${productTopInFrame(k, ratio, last.mode, kind(last.image)).toFixed(3)} vs lockup ${pb.bottom.toFixed(3)}`,
          );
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
