// LOOK V2, work package B (docs/look-v2/LOOK-V2.md sections 9-11, 18): one-photo films. With one or
// two sources the cut-out plays the cut's stage film (recipes/stage.ts) on grounds from the product's
// own colours; without a usable cut-out the frame kit plays. Six samples x 18 cuts x 3 shapes x 2 binaries.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { setSprint4Native } from "./native-gate.ts";
import { FEED_BAND, ratioLayout } from "./recipes/build.ts";
import { EDITORIAL_CUTS, buildEditorialSpec as buildRawSpec, cutById, cutDuration, cutShortfall, editorialRoute, posterTime } from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import { boxOf, contrast, cutLook, detailZoom, endAt, onGrid, palFromBands, photoZoom, scaleCap, standsOff } from "./recipes/look.ts";
import { REASONS_FILM, STAGE_FILMS, productBox, punchedBox, punches, stageGeo } from "./recipes/stage.ts";
import { frameSize, specProblems } from "./product-templates.ts";
import { SAMPLE_PRODUCTS, sampleSources } from "./sample-products.ts";

const RATIOS = ["9:16", "4:5", "1:1"];
const CTA = "Hemen sipariş ver";
/** A sample product as the editor passes it: one photo, two crops of it, its cut-out, sizes and colours. */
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
  cta: CTA,
  lang: "tr",
  look: p.look,
  ...sampleSources(p),
  ...over,
});
/** Runs `fn(spec, ctx)` over every sample x cut x shape x binary; `ctx.cut` is the cut really drawn. */
function matrix(fn, over = {}) {
  for (const s4 of [false, true]) {
    setSprint4Native(s4);
    try {
      for (const p of SAMPLE_PRODUCTS)
        for (const given of EDITORIAL_CUTS)
          for (const ratio of RATIOS) {
            const inp = input(p, { ratio, ...over });
            // (taki and mum: the photo leads, no cut-out stage: photo-first.test.mjs)
            if (editorialRoute(inp, given).route === "lead") continue;
            const cut = editorialRoute(inp, given).cut;
            fn(buildEditorialSpec(inp, given), { p, cut, ratio, s4, inp, tag: `${given.id} ${p.id} ${ratio} s4=${s4}` });
          }
    } finally {
      setSprint4Native(false);
    }
  }
}
const frameOf = (ratio, quality = "720p") => frameSize(ratio, quality);
/** What stands on the grounds: the cut-out. */
const standing = (p) => p.cutout;
const geoOf = (p, ratio, quality = "720p") => stageGeo({ cutoutSize: standing(p), frame: frameOf(ratio, quality) });
const sceneEnd = (spec, i) => spec.scenes[i + 1]?.start ?? spec.duration;
const groundId = (s) => (s.mode === "cutout" ? JSON.stringify([s.background.top, s.background.bottom, s.background.glow, s.background.split ?? 0]) : "photo");
const steady = (t) => t.end - t.start > 0.1;
const isDetail = (s) => (s.shots?.[0]?.zoom ?? 1) > 1.2;
const sameKey = (a, b) => ["x", "y", "scale", "rotation", "yaw"].every((k) => Math.abs(a[k] - b[k]) < 1e-6);

test("STAGE_FILMS: every cut has a film on its own half-beat grid that ends at the end card (10.6)", () => {
  assert.deepEqual(Object.keys(STAGE_FILMS).sort(), EDITORIAL_CUTS.map((c) => c.id).sort());
  for (const cut of EDITORIAL_CUTS) {
    const film = STAGE_FILMS[cut.id],
      e0 = endAt(cut);
    const starts = film.rows.map((r) => r[2]);
    assert.equal(starts[0], 0, cut.id);
    for (const [i, t] of starts.entries()) {
      // (the table's seconds are rounded to a millisecond: karusel's 1.429 is two beats at 84 bpm)
      assert.ok(Math.abs(onGrid(t, cut.bpm) - t) < 1e-3, `${cut.id} scene at ${t} off the grid`);
      if (i > 0) assert.ok(t > starts[i - 1], cut.id);
    }
    assert.ok(starts.at(-1) < e0, `${cut.id} last scene before the end card at ${e0}`);
    assert.ok(Math.abs(onGrid(film.price, cut.bpm, 1) - film.price) < 1e-3 || Math.abs(onGrid(film.price, cut.bpm) - film.price) < 1e-3, `${cut.id} price off the grid`);
    // The peak lands between 30 % and 56 % of the film (fiyat: on frame 0).
    const d = cutDuration(cut);
    if (cut.id !== "fiyat") assert.ok(film.price >= 0.3 * d - 1e-6 && film.price <= 0.565 * d, `${cut.id} price at ${film.price / d}`);
    assert.ok(film.rows.filter((r) => r[0] === "P").length === 1, cut.id);
  }
});

test("caps (10.2): the hero scale and the photo zoom of the sample sources", () => {
  const by = (id) => SAMPLE_PRODUCTS.find((p) => p.id === id);
  const s = (id, q) => scaleCap(by(id).cutout, frameOf("9:16", q));
  assert.equal(s("canta", "720p"), 0.3399);
  assert.equal(s("canta", "1080p"), 0.3399);
  assert.equal(s("taki", "720p"), 0.4042);
  assert.equal(s("taki", "1080p"), 0.2813);
  assert.equal(s("kahve", "720p"), 0.44);
  assert.equal(s("kahve", "1080p"), 0.44);
  assert.equal(photoZoom(by("canta").photo, frameOf("9:16", "720p")), 1.5);
  assert.equal(photoZoom(by("canta").photo, frameOf("9:16", "1080p")), 1.25);
  assert.equal(photoZoom(by("taki").photo, frameOf("9:16", "1080p")), 1.0742);
  // A marketplace photo: 1.17 at 720p, and no photo beat at 1080p.
  assert.equal(photoZoom({ width: 1000, height: 1000 }, frameOf("9:16", "720p")), 1.1719);
  assert.ok(photoZoom({ width: 1000, height: 1000 }, frameOf("9:16", "1080p")) < 1);
  // Unknown sizes: the renderer's own fit, an AI shot's zoom.
  assert.equal(scaleCap(null, frameOf("9:16")), 0.44);
  assert.equal(photoZoom(null, frameOf("9:16")), 1.3);
  // A cut-out too small for the frame: the pixel cap relaxes to 1.5, then the stage is given up.
  assert.equal(scaleCap({ width: 300, height: 300 }, frameOf("9:16", "1080p")), 0.2344);
  assert.equal(stageGeo({ cutoutSize: { width: 300, height: 300 }, frame: frameOf("9:16", "1080p") }), null);
  // The detail: 1.2 frame pixels per source pixel, scale and zoom together.
  assert.equal(detailZoom(0.34, by("canta").cutout, frameOf("9:16")), 1.5827);
});

test("punches (9.3, round A): a 3.5 % overshoot back in 4 frames, steps that climb 1.08, 1.15, 1.22", () => {
  assert.deepEqual(
    punches([0.5, 1]).map((s) => [s.t, s.zoom]),
    [[0.5, 1.115], [0.633, 1.08], [1, 1.185], [1.133, 1.15]],
  );
  assert.deepEqual(punches([1], true).map((s) => s.zoom), [1.08]);
  assert.equal(punches([1, 2, 3, 4, 5]).length, 6);
});

test("routing (10.1): one photo plays the stage film, three sources stay photo-led, no usable cut-out is the frame kit", () => {
  const canta = SAMPLE_PRODUCTS[0];
  for (const cut of EDITORIAL_CUTS) {
    const one = input(canta);
    assert.equal(editorialRoute(one, cut).route, "stage", cut.id);
    const spec = buildEditorialSpec(one, cut);
    // The cut's own tempo and length; never a grid, a carousel, a split or a card from one picture.
    const drawn = editorialRoute(one, cut).cut;
    assert.equal(spec.duration, cutDuration(drawn), cut.id);
    assert.ok(spec.scenes.every((s) => s.mode === "cutout" || s.mode === "photo" || s.mode === "depth"), cut.id);
    assert.equal(spec.insets, undefined, cut.id);
    assert.deepEqual(specProblems(spec), [], cut.id);
  }
  // The six plain films still say what the cut wants.
  for (const id of ["karusel", "lookbook"]) assert.equal(cutShortfall(cutById(id), input(canta))?.need ?? null, id === "karusel" ? "images" : null, id);
  assert.deepEqual(cutShortfall(cutById("karusel"), input(canta)), { need: "images", count: 3 });
  assert.deepEqual(cutShortfall(cutById("kanit"), input(canta)), { need: "shots", count: 2 });
  setSprint4Native(true);
  try {
    assert.deepEqual(cutShortfall(cutById("vitrin"), input(canta)), { need: "images", count: 3 });
    assert.deepEqual(cutShortfall(cutById("kaydirma"), input(canta)), { need: "images", count: 2 });
    assert.equal(editorialRoute(input(canta), cutById("vitrin")).cut.id, "vitrin");
  } finally {
    setSprint4Native(false);
  }
  // A cut that needs the next build plays as the signature cut's film on the old binary.
  assert.equal(editorialRoute(input(canta), cutById("vitrin")).cut.id, "signature");
  // Three seller photos of their own: the cut's shot list.
  assert.equal(editorialRoute(input(canta, { independent: 3 }), cutById("signature")).route, "photo");
  assert.equal(editorialRoute({ ...input(canta), independent: undefined }, cutById("signature")).route, "photo");
  // One photo and two AI shots are three sources; one photo and one AI shot are two.
  assert.equal(editorialRoute(input(canta, { ai: ["a.jpg", "b.jpg", null] }), cutById("signature")).route, "photo");
  assert.equal(editorialRoute(input(canta, { ai: ["a.jpg", null, null] }), cutById("signature")).route, "stage");
  // Two photos of their own: the stage film, and the photo beat shows the second one.
  const two = buildEditorialSpec(input(canta, { independent: 2 }), cutById("stok"));
  assert.equal(two.scenes.find((s) => s.mode === "photo" || s.mode === "depth").image, "canta-2.jpg");
  assert.equal(buildEditorialSpec(input(canta), cutById("stok")).scenes.find((s) => s.mode === "photo" || s.mode === "depth").image, "canta.jpg");
});

test("single photo picker shows three distinct real shots before any price is entered", () => {
  const own = {
    ai: [], photos: ["jar.jpg"], cutouts: [null], name: "", price: "",
    palette: "blush", music: null, watermark: false, quality: "720p",
  };
  const styles = new Set();
  for (const id of ["signature", "ritim", "sakin-luks"]) {
    const cut = cutById(id);
    const spec = buildEditorialSpec(own, cut);
    const at = posterTime(own, cut);
    const shot = spec.scenes.filter(s => s.start <= at).at(-1);
    assert.ok(at > 0 && at < spec.duration && shot.image === "jar.jpg", id);
    styles.add(shot.background?.top ?? shot.mode);
    assert.equal(posterTime({ ...own, price: "899" }, cut), STAGE_FILMS[id].price + 1);
  }
  assert.equal(styles.size, 3);
});

test("posters: a one-photo film shows its price a second after it lands; a photo-led video keeps the cut's own moment", () => {
  const canta = SAMPLE_PRODUCTS[0];
  for (const cut of EDITORIAL_CUTS) {
    const drawn = editorialRoute(input(canta), cut).cut;
    const at = posterTime(input(canta), cut);
    assert.equal(at, Math.min(STAGE_FILMS[drawn.id].price + 1, endAt(drawn) - 0.2), cut.id);
    const spec = buildEditorialSpec(input(canta), cut);
    // The hero price is on screen and its entrance (0.5 s) is over.
    assert.ok(spec.texts.some((t) => t.text === canta.price.tr && t.size >= 0.1 && t.start + 0.5 <= at + 1e-6 && t.end > at), cut.id);
    assert.equal(posterTime(input(canta, { independent: 3 }), cut), cut.poster, cut.id);
  }
  assert.match(fs.readFileSync(new URL("./gallery-posters.ts", import.meta.url), "utf8"), /at: posterTime\(material\.input, cut\)/);
});

test("frame kit (11): no cut-out, the whole photo as the cut-out, or one too small: the photo is a card on the grounds, no text on the picture", () => {
  const canta = SAMPLE_PRODUCTS[0];
  const kits = {
    "no cut-out": { cutouts: [null, null, null] },
    "whole photo": { sizes: { photos: [canta.photo], cutout: { width: 1270, height: 1590 } } },
    "tiny cut-out": { sizes: { photos: [canta.photo], cutout: { width: 110, height: 100 } } },
  };
  for (const s4 of [false, true]) {
    setSprint4Native(s4);
    try {
      for (const [name, over] of Object.entries(kits))
        for (const cut of EDITORIAL_CUTS)
          for (const ratio of RATIOS) {
            const inp = input(canta, { ratio, ...over });
            const tag = `${name} ${cut.id} ${ratio} s4=${s4}`;
            assert.equal(editorialRoute(inp, cut).route, "kit", tag);
            const spec = buildEditorialSpec(inp, cut);
            assert.deepEqual(specProblems(spec), [], tag);
            // The photo plays the cut's stage film as a card (cut-out scenes of the photo itself), and once full frame.
            assert.ok(spec.scenes.every((s) => (s.mode === "cutout" || s.mode === "photo" || s.mode === "depth") && s.image === "canta.jpg"), tag);
            assert.ok(spec.scenes.filter((s) => s.mode === "cutout").length >= 3, tag);
            // No dim and no card over the picture: nothing darkens the photo, no inset.
            assert.ok(spec.scenes.every((s) => s.shade === undefined) && spec.insets === undefined, tag);
            // Over the full-frame photo: pills only (the chip); the card keeps clear of every text of its scene.
            const layout = ratioLayout(ratio), g = stageGeo({ cutoutSize: inp.sizes.photos[0], frame: frameOf(ratio) });
            spec.scenes.forEach((s, i) => {
              const end = sceneEnd(spec, i);
              const on = spec.texts.filter((t) => steady(t) && t.start < end - 1e-6 && t.end > s.start + 1e-6);
              if (s.mode === "photo" || s.mode === "depth") return on.forEach((t) => assert.ok(t.fill, `${tag} plain "${t.text}" over the photo`));
              if (isDetail(s)) return;
              const zoom = Math.max(1, ...(s.shots ?? []).map((x) => x.zoom));
              const rest = s.keys.slice(i === spec.scenes.length - 1 || s.keys[0].y > s.keys[1].y + 0.05 ? 1 : 0).map((k) => punchedBox(k, g, zoom));
              const box = { top: Math.min(...rest.map((b) => b.top)), bottom: Math.max(...rest.map((b) => b.bottom)), left: Math.min(...rest.map((b) => b.left)), right: Math.max(...rest.map((b) => b.right)) };
              for (const t of on) {
                const b = boxOf(t, layout), x = t.x ?? 0.5;
                const h = t.fill ? b.h : Math.min(b.h, (0.8 * b.lines * t.size * frameOf(ratio).width) / frameOf(ratio).height);
                const meets = box.top < t.y + h / 2 - 2e-3 && box.bottom > t.y - h / 2 + 2e-3 && box.left < x + b.w / 2 && box.right > x - b.w / 2;
                assert.ok(!meets, `${tag} scene ${i}: "${t.text}" on the card`);
              }
            });
            assert.ok(spec.texts.length <= (s4 ? 12 : 6), tag);
            assert.deepEqual([spec.shadow, spec.shadowStyle], [true, "contact"], tag);
          }
    } finally {
      setSprint4Native(false);
    }
  }
});

test("stage films: valid specs on the beat grid, hard cuts but the named accents, the table's price and chip times", () => {
  matrix((spec, { cut, tag, s4 }) => {
    assert.deepEqual(specProblems(spec), [], tag);
    const film = STAGE_FILMS[cut.id],
      e0 = endAt(cut);
    assert.equal(spec.duration, cutDuration(cut), tag);
    assert.equal(spec.scenes.at(-1).start, e0, tag);
    assert.ok(spec.scenes.length <= 16, tag);
    for (const [i, s] of spec.scenes.entries()) {
      assert.ok(Math.abs(onGrid(s.start, cut.bpm) - s.start) < 1e-3, `${tag} scene ${i} at ${s.start}`);
      // 9.1, round A: the joins are the table's named ones (all 1.2.0): never a dissolve between two scenes, a whip always with a direction.
      const last = i === spec.scenes.length - 1;
      assert.ok(["cut", "push", "wipe", "zoom", "blur", "flash", "whip"].includes(s.transition.kind) || (last && s.transition.kind === "fade"), `${tag} scene ${i} join ${s.transition.kind}`);
      if (s.transition.kind === "whip") assert.ok(["left", "right", "up", "down"].includes(s.transition.direction), tag);
    }
    // (neden's reasons film has its own joins)
    if (cut.id !== "neden" || !s4) assert.ok(spec.scenes.some((s) => s.transition.kind !== "cut"), `${tag} all hard cuts`);
    assert.equal(spec.scenes[0].transition.kind, "cut", tag);
    // The hero price lands when the table says, the chip starts when it says.
    const texts = spec.texts.filter(steady);
    const hero = texts.find((t) => t.text === spec.texts.find((x) => x.size >= 0.1 && /\d/.test(x.text) && x.start < e0)?.text && t.size >= 0.1 && t.start < e0);
    assert.ok(hero, `${tag} hero`);
    // The table's time, or 0.3 s into its scene when that is earlier (on frame 0 with no old price to read first).
    const sceneAt = spec.scenes.filter((s) => s.start <= hero.start + 1e-6).at(-1).start;
    assert.ok(hero.start <= film.price + 1e-3 && hero.start - sceneAt <= onGrid(0.3, cut.bpm) + 1e-3, `${tag} hero at ${hero.start}, table ${film.price}`);
    const chips = texts.filter((t) => t.text === hero.text && t.size <= 0.05 && t.fill && t.start < e0);
    if (film.chip !== undefined) {
      assert.ok(chips.some((t) => Math.abs(t.start - film.chip) < 1e-3), `${tag} chip at ${chips.map((t) => t.start)}, table ${film.chip}`);
    }
    // Stage look: neutral grade, contact shadow, no grain, no vignette (3.2).
    assert.equal(spec.shadow, true, tag);
    assert.equal(spec.shadowStyle, "contact", tag);
    assert.deepEqual(spec.grade, { warmth: 0, saturation: 0, contrast: 0.04, fade: 0, blackPoint: 0, match: 0, sharpen: 0.7 }, tag);
    assert.deepEqual([spec.look.grain, spec.look.vignette, spec.look.parallax], [0, 0, 0.5], tag);
    assert.ok(spec.sweeps.length >= 2 && spec.sweeps.length <= 6, tag);
    assert.ok(spec.texts.length <= (s4 ? 12 : 6), tag);
  });
});

test("grounds (3.2): flat, from the product, never the neighbour's, never the product's own colour; four or more per film", () => {
  const counts = { retail: [], quiet: [], social: [], few: [] };
  matrix((spec, { p, cut, tag, ratio, s4 }) => {
    const pal = palFromBands(p.look);
    const ids = spec.scenes.map(groundId);
    ids.forEach((id, i) => i > 0 && assert.notEqual(id, ids[i - 1], `${tag} scenes ${i - 1} and ${i} share a ground`));
    for (const s of spec.scenes.filter((x) => x.mode === "cutout")) {
      const bg = s.background;
      assert.equal(bg.floor, false, tag);
      assert.equal(bg.image, "", tag);
      const pool = bg.top !== bg.bottom && !bg.split;
      // Flat, a hard split, or Quiet's pool (hook and end card).
      if (!pool && !bg.split) assert.ok(bg.top === bg.bottom && bg.top === bg.glow, `${tag} ground not flat`);
      if (pool) assert.equal(cutLook(cut.id).family, "quiet", tag);
      // Rule 1: 1.6:1 or more against the product's own colour.
      for (const c of pool ? [bg.top] : [bg.top, bg.bottom]) assert.ok(contrast(c, pal.mid) >= 1.6, `${tag} product on ${c}`);
    }
    // The coffee bag never stands on cream.
    if (p.id === "kahve") assert.ok(spec.scenes.every((s) => s.mode !== "cutout" || (s.background.top !== pal.cream && s.background.bottom !== pal.cream)), tag);
    // Three palettes offer less: only three grounds carry the coffee bag (never cream, never light), the
    // candle's neutral palette has cream as its price colour, so its tag cannot stand on cream or light,
    // and the tan bag's light, tone and accent are its own hue (the hue guard: cream and the dark roles carry it).
    if (ratio === "9:16" && s4) counts[p.id === "kahve" || p.id === "mum" || p.id === "canta" ? "few" : cutLook(cut.id).family].push(new Set(ids).size);
    // Cut-out set-ups (ground + keys + shot zooms): one prepare pass each, at most 8.
    const setups = new Set(spec.scenes.filter((s) => s.mode === "cutout").map((s) => JSON.stringify([s.background, s.keys.map((k) => [k.x, k.y, k.scale]), (s.shots ?? []).map((x) => x.zoom)])));
    assert.ok(setups.size <= 8, `${tag} ${setups.size} set-ups`);
  });
  // Retail and Social films show four grounds or more (the photo beat is one); Quiet three or more
  // before the December build (its hook and end card share the pool).
  assert.ok(Math.min(...counts.retail) >= 4, `retail ${Math.min(...counts.retail)}`);
  assert.ok(Math.min(...counts.social) >= 4, `social ${Math.min(...counts.social)}`);
  assert.ok(Math.min(...counts.quiet) >= 3, `quiet ${Math.min(...counts.quiet)}`);
  assert.ok(Math.min(...counts.few) >= 3, `kahve, mum, canta ${Math.min(...counts.few)}`);
});

test("sharpness (10.2): no cut-out key above its caps, no photo above its zoom, the detail inside 1.2 px per px", () => {
  for (const quality of ["720p", "1080p"])
    matrix(
      (spec, { p, ratio, tag }) => {
        const frame = frameOf(ratio, quality);
        const size = standing(p);
        const hero = scaleCap(size, frame),
          big = scaleCap(size, frame, 0.895, 0.9);
        const zF = photoZoom(p.photo, frame);
        for (const s of spec.scenes) {
          const top = Math.max(...s.keys.map((k) => k.scale));
          if (s.mode === "depth") assert.ok(top <= Math.max(1, zF / 1.06) + 1e-6, `${tag} ${quality} depth dolly ${top}, cap ${zF}`);
          else if (s.mode === "photo") assert.ok(top <= Math.max(1, zF) + 1e-6, `${tag} ${quality} photo at ${top}, cap ${zF}`);
          else {
            assert.ok(top <= big + 1e-6, `${tag} ${quality} cut-out at ${top}, cap ${big}`);
            // The renderer's own fit (0.9 W on the widest key) never rescales a scene: match cuts stay matched.
            assert.ok((top * frame.height * size.width) / size.height <= 0.9 * frame.width + 1e-6, `${tag} ${quality} wider than 0.9 W`);
            for (const shot of s.shots ?? []) assert.ok(shot.zoom <= Math.max(1.16, detailZoom(top, size, frame)) + 1e-6, `${tag} ${quality} zoom ${shot.zoom}`);
            if (!s.shots?.length) assert.ok(top <= Math.max(hero, big) + 1e-6, tag);
          }
        }
      },
      { quality },
    );
});

test("moves (9.2): every scene before the end card moves, with linear, out or back; a hook is a finished poster on frame 0", () => {
  matrix((spec, { p, ratio, cut, tag }) => {
    const g = geoOf(p, ratio);
    for (const [i, s] of spec.scenes.entries()) {
      const last = i === spec.scenes.length - 1;
      assert.ok(s.keys.length >= 2 && s.keys.length <= 12, `${tag} scene ${i} keys`);
      s.keys.forEach((k, j) => j > 0 && assert.ok(k.t > s.keys[j - 1].t, `${tag} scene ${i} key times`));
      assert.ok(s.keys.at(-1).t <= sceneEnd(spec, i) - s.start + 1e-6, `${tag} scene ${i} key after the scene`);
      assert.ok(s.keys.some((k) => !sameKey(k, s.keys[0])), `${tag} scene ${i} does not move`);
      if (last) {
        // The end card settles in 0.4 s and then stands still to the last frame (8.2).
        // (then it grows from 0.88 to its full size to the last frame: no frozen end hold)
        const settle = s.keys.at(-1).t > 0.4 ? s.keys.at(-2) : s.keys.at(-1);
        assert.equal(settle.t, 0.4, tag);
        assert.equal(s.keys.at(-1).rotation, 0, tag);
      } else assert.ok(Math.abs(s.keys.at(-1).t - (sceneEnd(spec, i) - s.start)) < 1e-3, `${tag} scene ${i} holds still at its end`);
      assert.ok((s.shots?.length ?? 0) <= 8, tag);
    }
    // Frame 0: the whole product inside the frame, a text on screen with `cut`.
    const first = spec.scenes[0];
    assert.equal(first.mode, "cutout", tag);
    if (cut.id !== "kutu") {
      const b = productBox(first.keys[0], g);
      assert.ok(b.left >= 0 && b.right <= 1 && b.top >= 0 && b.bottom <= 1, `${tag} product off frame 0`);
    }
    assert.ok(spec.texts.some((t) => t.start === 0 && t.animation === "cut" && steady(t)), `${tag} no word on frame 0`);
  });
});

test("match cuts (9.1): a colour flip and the end card start in the pose the scene before left", () => {
  matrix((spec, { cut, tag }) => {
    const film = STAGE_FILMS[cut.id];
    spec.scenes.forEach((s, i) => {
      const row = film.rows.find((r) => Math.abs(onGrid(r[2], cut.bpm) - s.start) < 1e-6);
      const prev = spec.scenes[i - 1];
      const end = i === spec.scenes.length - 1;
      if (!(end || row?.[0] === "M") || !prev || prev.mode !== "cutout") return;
      // pop opens every scene with a pop-in: the matched pose is where it lands.
      const at = cut.id === "pop" && !end ? s.keys[1] : s.keys[0];
      assert.ok(sameKey(at, prev.keys.at(-1)), `${tag} scene ${i} starts off the pose before`);
    });
  });
});

test("zones (5.4): the product keeps clear of every text, texts stay in the safe frame", () => {
  matrix((spec, { p, ratio, tag }) => {
    const g = geoOf(p, ratio),
      layout = ratioLayout(ratio);
    const texts = spec.texts.filter(steady).map((t) => {
      const b = boxOf(t, layout),
        x = t.x ?? 0.5,
        frame = frameOf(ratio);
      // A pill box is its fill; the ink of a plain text is about 0.8 em a line (the layout estimate is the looser line box).
      const h = t.fill ? b.h : Math.min(b.h, (0.8 * b.lines * t.size * frame.width) / frame.height);
      return { t, left: x - b.w / 2, right: x + b.w / 2, top: t.y - h / 2, bottom: t.y + h / 2 };
    });
    for (const b of texts) {
      const [top, bottom, side] = layout.box ? [FEED_BAND.top, FEED_BAND.bottom, FEED_BAND.side] : [0.09, 0.8, 0.07];
      // (the band holds a tilted sticker's level box: its corners pass the edge by its turn)
      const level = b.t.rotation ? boxOf({ ...b.t, rotation: 0 }, layout).h / 2 : (b.bottom - b.top) / 2;
      assert.ok(b.t.y - level >= top - 0.012 && b.t.y + level <= bottom + 0.012, `${tag} ${b.t.text} y ${b.t.y - level}..${b.t.y + level}`);
      // (a tilted tag's corners may pass the side margin by its turn)
      assert.ok(b.left >= side - 0.03 && b.right <= 1 - side + 0.03, `${tag} ${b.t.text} x ${b.left}..${b.right}`);
    }
    spec.scenes.forEach((s, i) => {
      if (s.mode !== "cutout" || isDetail(s)) return;
      const end = sceneEnd(spec, i);
      const zoom = Math.max(1, ...(s.shots ?? []).map((x) => x.zoom));
      // The rest poses (an arrival from below the zone, and the end card's match-cut pose, are on their way in),
      // as a punch draws them (the camera's focus stays inside the frame: punchedBox).
      const boxes = s.keys.slice(i === spec.scenes.length - 1 || s.keys[0].y > s.keys[1].y + 0.05 ? 1 : 0).map((k) => punchedBox(k, g, zoom));
      const box = { top: Math.min(...boxes.map((b) => b.top)), bottom: Math.max(...boxes.map((b) => b.bottom)), left: Math.min(...boxes.map((b) => b.left)), right: Math.max(...boxes.map((b) => b.right)) };
      assert.ok(box.left >= -1e-3 && box.right <= 1 + 1e-3, `${tag} scene ${i} product cut by the frame ${box.left}..${box.right}`);
      // (a tall product may stand down to 0.86: its base may enter the platform's zone, a text may not)
      assert.ok(box.bottom <= (layout.box ? 0.96 : 0.86) + 1e-3, `${tag} scene ${i} product down to ${box.bottom}`);
      for (const b of texts) {
        if (b.t.end <= s.start + 1e-6 || b.t.start >= end - 1e-6) continue;
        const meets = box.top < b.bottom - 2e-3 && box.bottom > b.top + 2e-3 && box.left < b.right && box.right > b.left;
        assert.ok(!meets, `${tag} scene ${i}: product ${box.top.toFixed(3)}..${box.bottom.toFixed(3)} meets "${b.t.text}" ${b.top.toFixed(3)}..${b.bottom.toFixed(3)}`);
      }
    });
  });
});

test("contrast (3.2 rule 5): every text reads on every ground in its window", () => {
  matrix((spec, { tag }) => {
    spec.scenes.forEach((s, i) => {
      if (s.mode !== "cutout") {
        // Over the photo: pills only.
        for (const t of spec.texts.filter(steady)) if (t.start < sceneEnd(spec, i) - 1e-6 && t.end > s.start + 1e-6) assert.ok(t.fill, `${tag} plain "${t.text}" over the photo`);
        return;
      }
      const bg = s.background;
      for (const t of spec.texts.filter(steady)) {
        if (t.start >= sceneEnd(spec, i) - 1e-6 || t.end <= s.start + 1e-6) continue;
        // The side of a split ground the text stands on; both for a centred one.
        const grounds = !bg.split ? [bg.top] : (t.x ?? 0.5) > 0.6 ? [bg.bottom] : (t.x ?? 0.5) < 0.4 ? [bg.top] : [bg.top, bg.bottom];
        for (const ground of grounds) {
          if (t.fill) {
            assert.ok(contrast(t.color, t.fill) >= 4.5, `${tag} "${t.text}" ${t.color} on its fill ${t.fill}`);
            assert.ok(standsOff(t.fill, ground), `${tag} pill "${t.text}" ${t.fill} on ${ground}`);
          } else {
            // 4.5:1; a mid ground that neither white nor black reaches it on (the coffee bag's tone) gets its best.
            const best = Math.max(contrast("#FFFFFF", ground), contrast("#000000", ground));
            assert.ok(contrast(t.color, ground) >= Math.min(4.5, 0.75 * best), `${tag} "${t.text}" ${t.color} on ${ground}`);
          }
          // No plain text above label size is dark on a light ground (5.3: the renderer's drop shadow).
          if (!t.fill && t.size > 0.07) assert.ok(contrast("#FFFFFF", ground) > contrast("#000000", ground), `${tag} dark "${t.text}" on ${ground}`);
        }
      }
    });
  });
});

test("ladder on stage films (6): words on screen, the price before the middle, a still end card", () => {
  matrix((spec, { cut, tag, s4, p }) => {
    const e0 = endAt(cut),
      d = spec.duration;
    const texts = spec.texts.filter(steady);
    // Wordless time: at most 20 % on the old binary and 10 % on the next; never over 1.5 s at a stretch.
    const edges = [...new Set([0, d, ...texts.flatMap((t) => [t.start, t.end])])].sort((a, b) => a - b);
    let empty = 0,
      run = 0,
      longest = 0;
    for (let i = 0; i + 1 < edges.length; i++) {
      const mid = (edges[i] + edges[i + 1]) / 2;
      const covered = texts.some((t) => t.start <= mid && mid < t.end);
      run = covered ? 0 : run + edges[i + 1] - edges[i];
      if (!covered) empty += edges[i + 1] - edges[i];
      longest = Math.max(longest, run);
    }
    assert.ok(empty <= (s4 ? 0.1 : 0.2) * d + 1e-6, `${tag} ${(empty / d).toFixed(2)} of the film without a word`);
    // (detay on the old binary: its first detail beat and the wait for the price, 2.0 s; the sixth text is its chip)
    assert.ok(longest <= (cut.id === "detay" && !s4 ? 2 : 1.5) + 1e-6, `${tag} ${longest.toFixed(2)} s without a word`);
    // A price on screen before 45 % of the film, and from the hero's landing to the last frame.
    const priced = texts.filter((t) => t.text === p.price.tr);
    assert.ok(Math.min(...priced.map((t) => t.start)) <= 0.45 * d, `${tag} first price at ${Math.min(...priced.map((t) => t.start))}`);
    // The end card: name, price and call line, all to the last frame; the last entrance 0.4 s in.
    const end = texts.filter((t) => t.start >= e0 - 1e-6);
    assert.ok(end.length >= 3, `${tag} end card texts`);
    for (const t of end) assert.equal(t.end, d, tag);
    assert.ok(Math.max(...end.map((t) => t.start)) <= e0 + 0.4 + 1e-6, tag);
    assert.ok(end.some((t) => t.text === CTA), tag);
    assert.ok(d - e0 >= 2.5 - 1e-6 && d - e0 <= 3.0 + 1e-6, `${tag} end card ${d - e0} s`);
    // Old binary: nothing it rejects or draws wrong.
    if (!s4) for (const t of spec.texts) assert.ok(t.rotation === undefined && t.fitWidth === undefined && (t.size <= 0.2 || !steady(t)), `${tag} ${t.text}`);
    // The old price (struck) is in the offer on the next build; the old binary's sixth text is the old price or the chip (6).
    const old = texts.some((t) => t.strike && t.text === p.oldPrice.tr);
    // (stok and kargo: their badge takes that place first)
    assert.ok(old || (!s4 && (!!cutLook(cut.id).badge || texts.some((t) => t.text === p.price.tr && t.size <= 0.05 && t.start < e0))), `${tag} old price`);
  });
});

test("the hero price is the peak: 0.60 W or wider in 9:16, and the film stays whole without a price or a name", () => {
  matrix((spec, { cut, tag, ratio, p }) => {
    if (ratio !== "9:16") return;
    const e0 = endAt(cut);
    const hero = spec.texts.find((t) => t.text === p.price.tr && t.size >= 0.1 && t.start < e0);
    assert.ok(boxOf(hero, ratioLayout(ratio)).w >= 0.6 - 1e-6 || p.price.tr.length < 6, `${tag} hero ${boxOf(hero, ratioLayout(ratio)).w}`);
  });
  for (const over of [{ price: "", oldPrice: "" }, { name: "" }, { price: "Fiyat sorunuz", oldPrice: "" }, { cta: "" }, { name: "Çok Uzun Bir Ürün Adı Burada Duruyor Çünkü Satıcı Böyle Yazdı" }])
    matrix((spec, { tag, cut }) => {
      assert.deepEqual(specProblems(spec), [], `${tag} ${JSON.stringify(over)}`);
      assert.equal(spec.scenes.at(-1).start, endAt(cut), tag);
      if (over.price === "") assert.ok(!spec.texts.some((t) => /\d/.test(t.text) && t.text.includes("TL")), `${tag} a price without a price`);
    }, over);
});

test("a user's photo: the picked palette's colours, a brand accent, unknown sizes", () => {
  const canta = SAMPLE_PRODUCTS[0];
  for (const cut of EDITORIAL_CUTS)
    for (const ratio of RATIOS) {
      const inp = { ...input(canta, { ratio, brandAccent: "#1B6EF3" }), look: undefined, sizes: undefined, photos: ["own.jpg"], cutouts: ["own-cutout.png"], independent: undefined };
      assert.equal(editorialRoute(inp, cut).route, "stage");
      const spec = buildEditorialSpec(inp, cut);
      assert.deepEqual(specProblems(spec), [], `${cut.id} ${ratio}`);
      assert.ok(spec.scenes.filter((s) => s.mode === "cutout").length >= 4, cut.id);
    }
});

test("round A: no stage film is all hard cuts, and no two cuts share their join set", () => {
  const sets = new Map();
  for (const cut of EDITORIAL_CUTS) {
    const film = STAGE_FILMS[cut.id];
    const joins = film.rows.slice(1).map((r) => r[3] ?? "cut");
    assert.ok(joins.some((j) => j !== "cut"), `${cut.id} is all hard cuts`);
    assert.ok(joins.filter((j) => j !== "cut").length >= 2, `${cut.id} has under two joins`);
    for (const j of [...joins, film.end ?? "cut"]) assert.ok(["cut", "wipe", "flash", "push", "zoom", "blur", "whipL", "whipR", "whipU", "whipD"].includes(j), `${cut.id} ${j}`);
    const key = [...new Set([...joins, film.end ?? "cut"].filter((j) => j !== "cut"))].sort().join("+");
    assert.ok(!sets.has(key), `${cut.id} shares its join set (${key}) with ${sets.get(key)}`);
    sets.set(key, cut.id);
  }
  assert.equal(sets.size, EDITORIAL_CUTS.length);
  // The reasons film (neden's next build) is not all cuts either.
  assert.ok(REASONS_FILM.rows.slice(1).some((r) => r[3]));
  // Energetic cuts reach for the whip, the flash or the zoom; the calm Quiet films never whip.
  for (const id of ["pop", "ritim", "doruk", "fiyat", "stok", "kargo"]) assert.ok(STAGE_FILMS[id].rows.some((r) => r[3] === "flash" || r[3] === "zoom" || String(r[3]).startsWith("whip")), id);
  for (const cut of EDITORIAL_CUTS.filter((c) => cutLook(c.id).family === "quiet")) assert.ok(!STAGE_FILMS[cut.id].rows.some((r) => String(r[3]).startsWith("whip") || r[3] === "flash"), cut.id);
});
