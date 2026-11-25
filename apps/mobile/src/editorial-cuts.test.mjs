// The Editoryal shelf's five cuts (recipes/editorial.ts EDITORIAL_CUTS):
// the signature cut stays byte-identical, every cut builds a valid video in
// every shape with 3 / 1 / 0 AI shots and 1 / 4 / 8 seller photos.
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setSprint4Native } from "./native-gate.ts";
import {
  EDITORIAL_CUTS,
  SIGNATURE,
  buildEditorialSpec as buildRawSpec,
  cutById,
  cutDuration,
  cutShotScenes,
  cutWindows,
} from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import { FEED_BAND } from "./recipes/build.ts";
import { assertInBand, assertLadder, assertLookTexts, assertOnePhotoFilm, ladderOf, onePhoto } from "./test-support/look-v2.mjs";
import { MAX_SCENES, specProblems } from "./product-templates.ts";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const AI = ["ai-context.jpg", "ai-hand.jpg", "ai-macro.jpg"];
const photos = (n) => Array.from({ length: n }, (_, i) => `photo-${i}.jpg`);
const RATIOS = ["9:16", "4:5", "1:1"];
const BASE = {
  ai: AI,
  photos: photos(2),
  cutouts: [],
  name: "Lavanta Yağı",
  price: "349 TL",
  palette: "ivory",
  music: { uri: "song.m4a", volume: 0.8 },
  watermark: true,
  quality: "1080p",
};
const build = (over = {}, cut) => buildEditorialSpec({ ...BASE, ...over }, cut);
/** The cut's own shots as scenes, one per shot: how they play outside LOOK V2's hook, price scene and end card. */
const shots = (over = {}, cut) => cutShotScenes({ ...BASE, ...over }, cut);
const sha = (v) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const byId = (id) => EDITORIAL_CUTS.find((c) => c.id === id);
// The first five cuts share the title + end line shape; the five newer ones
// (recipes/cuts/*.ts) have their own tests (cuts-*.test.mjs).
const CLASSIC = EDITORIAL_CUTS.slice(0, 5);
const layout916 = (ratio) => ratio !== "9:16";

test("signature cut: output unchanged by the cut refactor (hash taken before it)", () => {
  // Every shape x AI set x 0/1/4/8 photos x short/long/no name, captured
  // before EditorialCut existed (docs/_snap/editorial-cuts/).
  // Re-pinned for editorial text shadow (titles 0.5, end line 1; only texts[*].shadow added).
  // Re-pinned in the v2 sprint (WP2 + WP3), see editorial.test.mjs: depth on the
  // opening and closing AI shots, 6-10 %/s pushes, a gliding closing hand shot,
  // vignette 0.2, end lockup (name + small price) instead of "name · price".
  // Re-pinned again in the sprint-1 fix pass (critic findings): the closing hand
  // shot is a photo-mode push and truck at 6.6 %/s (was a depth glide that renders
  // at half the proxy), the opening dolly 1.25, a truck and two pulls added, the
  // hand dolly 1.15, and the photo fill keeps the closing off the opening picture.
  // Re-pinned (sample-products sprint): the end lockup's price line is 0.052 of the width (was 0.04; about half the name's size, never under 0.037 after the feed-shape factor) and fiyat keeps its price + struck old price on screen until 4.5 s (was 1.5 s). Proof by diffing old/new builds over every cut x shape x 2 names: only the price text's size/y (and fiyat's end times) change.
  // Re-pinned deliberately: lockup flag + grade opt-ins + AI zoom rescale into 1.3 (the zoom path is rescaled, not clamped, with the drift grown to keep the %/s). Was 54dc3adc.
  // Re-pinned for LOOK V2, work package A (docs/look-v2/LOOK-V2.md): the hook (name plate on frame 0), the price
  // scene, the end card and the message ladder replace the title, the price line and the end lockup; no `lockup`,
  // no soft shadow, heavy faces only; the shots outside the three windows are unchanged (cutShotScenes). Was cf200a7a.
  const cases = [];
  for (const ratio of RATIOS)
    for (const ai of [
      AI,
      [AI[0], null, null],
      [null, AI[1], null],
      [null, null, AI[2]],
      [null, null, null],
    ])
      for (const n of [0, 1, 4, 8]) {
        if (n === 0 && !ai.some(Boolean)) continue;
        for (const name of [
          "Lavanta Yağı",
          "Organik soğuk sıkım lavanta yağı, cam damlalıklı şişe 50 ml",
          "",
        ])
          cases.push(
            // (the raw spec, as the renderer gets it)
            buildRawSpec({
              ...BASE,
              ai,
              photos: photos(n),
              ratio,
              name,
              price: name ? "349 TL" : "",
            }),
          );
      }
  assert.equal(cases.length, 171);
  // Re-pinned for LOOK V2, work package B: the cases with a photo and fewer than three sources (one photo with
  // no or one AI shot) are the signature cut's one-photo film now (the frame kit: no cut-out here). With the
  // route forced back to "photo" the set still hashed 395ce52d (checked once): the photo-led builds did not move.
  // Re-pinned for LOOK V2, work package C (12, F6): two framings of one picture in a row (the cases with few
  // photos, where one photo fills several shots) join with a hard cut, or are one shot when the scale hardly
  // changes. With that one rule switched off the set still hashed 14c42b24 (checked once): nothing else moved.
  // Re-pinned in run-50 fix (on purpose): without the timing gate Quiet's price is a cut, not a 0.5 s fade (it was caught half transparent). Was 45a3052a.
  // Re-pinned for the LOOK V2 fix pass (docs/look-v2/fix, on purpose; the hash is of the raw spec): a text that
  // ends on a scene start ends half a frame earlier, the price lands 0.25 s into its scene, the name is Playfair
  // capitals in a one-line plate over the opening picture (the stage hook in the feed shapes), the hue guard on
  // the grounds, the side-by-side end card for a tall product, and the one- and two-source cases play the
  // re-blocked films (the frame kit as a photo card). Was 7593c15f.
  assert.equal(
    sha(cases),
    "e657976bb707a4e0bd4066692333281017d05025ff4b6d71f822e5cc7bed05c8",
  );
  assert.deepEqual(build({}, SIGNATURE), build());
});

test("eighteen cuts, unique ids, unknown ids fall back to the signature cut", () => {
  assert.deepEqual(
    EDITORIAL_CUTS.map((c) => c.id),
    [
      "signature", "ritim", "sakin-luks", "detay", "lookbook",
      "karusel", "kutu", "doruk", "kanit", "pop",
      "renk", "neden", "fiyat", "stok", "kargo", "yorum",
      "kaydirma", "vitrin",
    ],
  );
  assert.equal(cutById(undefined), SIGNATURE);
  assert.equal(cutById("nope"), SIGNATURE);
  assert.equal(cutById("lookbook").id, "lookbook");
  for (const cut of EDITORIAL_CUTS) {
    const d = cutDuration(cut);
    assert.ok(d >= 10 && d <= 15, `${cut.id} ${d} s`);
    assert.ok(cut.shots.length <= MAX_SCENES, cut.id);
    cut.shots.forEach((s, i) => {
      assert.ok(s.end > s.start, `${cut.id} shot ${i}`);
      if (i) assert.equal(s.start, cut.shots[i - 1].end, `${cut.id} shot ${i}`);
    });
    assert.ok(cut.poster > 0 && cut.poster < d, `${cut.id} poster`);
    if (cut.title && cut.end)
      assert.ok(cut.title.end <= cut.end.start, `${cut.id} texts apart`);
  }
});

const AI_SETS = [
  ["3 AI", AI],
  ["1 AI", [AI[0], null, null]],
  ["0 AI", [null, null, null]],
];

for (const cut of CLASSIC)
  for (const [aiLabel, ai] of AI_SETS)
    for (const n of [1, 4, 8])
      for (const ratio of RATIOS)
        test(`${cut.id} x ${aiLabel} x ${n} photo(s) x ${ratio}`, () => {
          const built = build({ ai, photos: photos(n), ratio }, cut);
          assert.deepEqual(specProblems(built), []);
          assert.equal(built.duration, cutDuration(cut));
          assert.ok(built.scenes.length <= 16);
          assert.ok(new Set(built.scenes.map((s) => s.image)).size <= 16);
          // Cuts on the cut's half-beat grid.
          const half = 30 / cut.bpm;
          for (const s of built.scenes) {
            const q = s.start / half;
            assert.ok(
              Math.abs(q - Math.round(q)) < 1e-6,
              `${s.start} off grid`,
            );
          }
          // The cut's own shots.
          const spec = { scenes: shots({ ai, photos: photos(n), ratio }, cut) };
          assert.equal(spec.scenes.length, cut.shots.length);
          spec.scenes.forEach((s, i) => {
            const shot = cut.shots[i];
            assert.equal(s.start, shot.start);
            assert.equal(s.mode, shot.cards && s.images ? "cards" : (shot.mode ?? "photo"));
            assert.deepEqual(
              s.transition,
              shot.transition ?? { kind: "cut", duration: 0 },
              `scene ${i} transition`,
            );
            const len = shot.end - shot.start;
            assert.equal(s.keys[0].t, 0);
            assert.ok(Math.abs(s.keys.at(-1).t - len) < 1e-9, `scene ${i} end`);
            assert.equal(s.keys.at(-1).rotation, 0, `scene ${i} level`);
            for (const k of s.keys) {
              assert.ok(Math.abs(k.rotation) <= 8, `scene ${i} roll`);
              if (s.mode === "photo")
                assert.ok(k.scale >= 1 && k.scale <= 3, `scene ${i} zoom`);
              if (AI.includes(s.image) && n > 0)
                assert.ok(k.scale <= 1.3, `scene ${i} AI zoom`);
            }
            if (i === 0) return;
            // No two consecutive scenes alike.
            const prev = spec.scenes[i - 1];
            if (prev.image !== s.image || prev.mode !== s.mode) return;
            const a = prev.keys.at(-1),
              b = s.keys[0];
            const d =
              Math.abs(a.x - b.x) +
              Math.abs(a.y - b.y) +
              Math.abs(a.scale - b.scale);
            assert.ok(d > 0.15, `scenes ${i - 1}/${i} alike (${d.toFixed(3)})`);
          });
          // One or two sources: the cut's one-photo film (here the frame kit: BASE has no cut-out).
          const input = { ...BASE, ai, photos: photos(n), ratio };
          if (onePhoto(input, cut)) return assertOnePhotoFilm(built, input, cut, { name: "Lavanta Yağı", price: "349 TL" }, 6, ratio);
          // LOOK V2: the name on frame 0 for the length of the hook, the hero price, the end card; every
          // text heavy, within two lines and inside the frame's text band.
          const l = assertLadder(built, cut, { name: "Lavanta Yağı", price: "349 TL" }, 6, ratio);
          const w = cutWindows(cut);
          assert.deepEqual([l.hookName[0].start, l.hookName[0].end], [0, w.hook]);
          assert.deepEqual([l.hero.start, l.hero.end], [w.landing, w.price[1]]);
          if (layout916(ratio))
            for (const t of built.texts)
              assert.ok(t.y >= FEED_BAND.top && t.y <= FEED_BAND.bottom);
        });

test("every cut: long names stay within two lines, the price survives", () => {
  const name =
    "Organik soğuk sıkım lavanta yağı, cam damlalıklı şişe 50 ml".slice(0, 60);
  for (const cut of EDITORIAL_CUTS)
    for (const ratio of RATIOS) {
      const spec = build({ name, price: "1.249,90 TL", ratio }, cut);
      assert.deepEqual(specProblems(spec), [], `${cut.id} ${ratio}`);
      assertLookTexts(spec, `${cut.id} ${ratio}`);
      assertInBand(spec, `${cut.id} ${ratio}`);
      assert.ok(spec.texts.some((t) => t.text === "1.249,90 TL"), `${cut.id} ${ratio} price`);
    }
});

test("every cut: only AI shots (no seller photo) still builds", () => {
  for (const cut of EDITORIAL_CUTS)
    for (const ratio of RATIOS) {
      const spec = build({ photos: [], ratio }, cut);
      assert.deepEqual(specProblems(spec), [], `${cut.id} ${ratio}`);
      if (CLASSIC.includes(cut))
      assert.deepEqual(
        new Set(shots({ photos: [], ratio }, cut).map((s) => s.image)),
        new Set(AI),
        cut.id,
      );
    }
});

test("Ritim: median shot 0.8-1.2 s, a 1.5 s open, a dense 0.5 s climax, a 1.75 s close, two flashes on bar downbeats, cooler and crisper, one bold line", () => {
  const cut = byId("ritim");
  assert.equal(cut.bpm, 120);
  assert.ok(cut.shots.length >= 12 && cut.shots.length <= 14);
  const lens = cut.shots.map((s) => s.end - s.start).sort((a, b) => a - b);
  const median = lens[Math.floor(lens.length / 2)];
  assert.ok(median >= 0.8 && median <= 1.2, `median ${median}`);
  assert.equal(cut.shots[0].end, 1.5);
  assert.equal(cut.shots.at(-1).end - cut.shots.at(-1).start, 1.75);
  const climax = cut.shots.filter((s) => s.end - s.start === 0.5).length;
  assert.ok(climax >= 4 && climax <= 6, `${climax} climax shots`);
  const flashes = cut.shots.filter((s) => s.transition?.kind === "flash");
  assert.equal(flashes.length, 2);
  // 120 bpm, 4/4: a bar every 2 s.
  for (const s of flashes) assert.equal(s.start % 2, 0);
  assert.ok(cut.grade.warmth < SIGNATURE.grade.warmth);
  assert.ok(cut.grade.contrast > SIGNATURE.grade.contrast);
  assert.deepEqual(
    [cut.title.font, cut.title.weight, cut.title.start, cut.title.end],
    ["modern", "heavy", 0, 1.5],
  );
  // LOOK V2: the name in capitals in Manrope ExtraBold, a plate on frame 0.
  const title = build({}, cut).texts[0];
  assert.deepEqual([title.text, title.font, title.weight, title.start, title.end], ["LAVANTA YAĞI", "modern", "heavy", 0, 1.5]);
});

test("Sakin lüks: 0.9-1.8 s shots, slow push-ins, cuts and short blurs (no wipe), warm low-contrast faded grade, serif title", () => {
  const cut = byId("sakin-luks");
  assert.ok(cut.shots.length >= 10 && cut.shots.length <= 12);
  for (const s of cut.shots) {
    const len = s.end - s.start;
    assert.ok(len >= 0.9 - 1e-9 && len <= 1.8 + 1e-9, `${s.start}: ${len}`);
    assert.ok(
      ["blur", "zoom", undefined].includes(s.transition?.kind),
      `${s.start} no wipe`,
    );
    if (s.transition?.kind === "blur") assert.ok(s.transition.duration <= 0.4 + 1e-9);
    if ((s.mode ?? "photo") === "photo")
      assert.notEqual(s.motion.style ?? "drift", "drift", "no handheld");
  }
  assert.ok(cut.shots.filter((s) => s.transition).length >= 4);
  assert.ok(cut.grade.warmth >= SIGNATURE.grade.warmth);
  assert.ok(cut.grade.contrast < SIGNATURE.grade.contrast);
  assert.ok(cut.grade.fade > SIGNATURE.grade.fade);
  assert.ok(["elegant", "editorial"].includes(cut.title.font));
});

test("Ritim: two whips, left then right, 0.25 s, never on a flash", () => {
  const spec = { scenes: shots({}, byId("ritim")) };
  const whips = spec.scenes.filter((s) => s.transition.kind === "whip");
  assert.equal(whips.length, 2);
  assert.deepEqual(whips.map((s) => s.transition.direction), ["left", "right"]);
  for (const s of whips) assert.equal(s.transition.duration, 0.25);
  assert.equal(spec.scenes.filter((s) => s.transition.kind === "flash").length, 2);
});

test("Sakin lüks: one light leak inside the video; other cuts have none", () => {
  const spec = build({}, byId("sakin-luks"));
  assert.equal(spec.leaks.length, 1);
  assert.ok(spec.leaks[0].start >= 0 && spec.leaks[0].end <= spec.duration);
  // On the depth shot.
  const depth = shots({}, byId("sakin-luks")).filter((s) => s.mode === "depth");
  assert.equal(depth.length, 1);
  assert.equal(spec.leaks[0].start, depth[0].start);
  // A burn never repaints a designed ground: with stage scenes over its window the leak is left out.
  assert.equal("leaks" in build({ cutouts: ["cutout.png"] }, byId("sakin-luks")), false);
  for (const id of ["signature", "ritim", "detay", "lookbook", "karusel", "kutu", "kanit", "pop"])
    assert.equal("leaks" in build({}, byId(id)), false, id);
});

test("Lookbook: a cards scene of 2-3 seller photos with 2+ photos, a plain photo shot otherwise", () => {
  const cut = byId("lookbook");
  const shot = cut.shots.findIndex((s) => s.cards);
  for (const n of [2, 3, 8]) {
    const spec = build({ photos: photos(n) }, cut);
    const sc = spec.scenes[shot];
    assert.equal(sc.mode, "cards");
    assert.equal(sc.images.length, Math.min(3, n));
    assert.equal(new Set(sc.images).size, sc.images.length);
    assert.equal(sc.image, sc.images[0]);
    assert.ok(sc.images.every((u) => photos(n).includes(u)));
    assert.deepEqual(specProblems(spec), []);
  }
  for (const n of [0, 1]) {
    const spec = build({ photos: photos(n) }, cut);
    assert.equal(spec.scenes[shot].mode, "photo");
    assert.equal(spec.scenes[shot].images, undefined);
  }
});

test("Detay hikâyesi: macro-led, depth in the middle, a zoom into a macro", () => {
  const cut = byId("detay");
  assert.ok(cut.shots.length >= 11 && cut.shots.length <= 12);
  assert.ok(cut.shots.filter((s) => s.source === "macro").length >= 4);
  assert.equal(cut.shots[0].source, "macro");
  const depth = cut.shots.filter((s) => s.mode === "depth");
  assert.equal(depth.length, 1);
  const d = cutDuration(cut);
  assert.ok(depth[0].start > d * 0.35 && depth[0].end < d * 0.65);
  const zoom = cut.shots.filter((s) => s.transition?.kind === "zoom");
  assert.equal(zoom.length, 1);
  assert.equal(zoom[0].source, "macro");
});

test("Lookbook: every seller photo shows (1-8), even cuts, one depth, ends on the context", () => {
  const cut = byId("lookbook");
  for (let n = 1; n <= 8; n++)
    for (const [, ai] of AI_SETS) {
      const shown = new Set(shots({ ai, photos: photos(n) }, cut).flatMap((s) => [s.image, ...(s.images ?? [])]));
      for (const p of photos(n)) assert.ok(shown.has(p), `${n}: ${p}`);
    }
  assert.equal(cut.shots.filter((s) => s.mode === "depth").length, 1);
  assert.equal(cut.shots.at(-1).source, "context");
  assert.ok(cut.shots.filter((s) => s.source === "photo").length >= 7);
  const beat = 60 / cut.bpm;
  const even = cut.shots.filter((s) => s.end - s.start === beat).length;
  // The open, the collage, the depth shot, a 1.5-beat shot and the close are longer.
  assert.ok(even >= cut.shots.length - 5, `${even} one-beat shots`);
});

test("gallery: the Editoryal shelf shows all 10 cuts, each with its poster and route cut id", () => {
  const gallery = read("./studio/template-gallery.tsx");
  assert.match(gallery, /availableCuts\(\)\.map\(/);
  assert.match(gallery, /<CutPicture cut=\{cut\} draw=\{draw\}/);
  assert.match(read("./studio/cut-loop.tsx"), /useEditorialPoster\(cut, draw\)/);
  assert.match(gallery, /"gallery-editorial"/);
  // The sample link moved into the cut preview sheet (WP7): one "Örnekle dene" in the first view.
  assert.match(read("./studio/cut-sheet.tsx"), /"gallery-sample-editorial"/);
  const posters = read("./gallery-posters.ts");
  assert.match(posters, /buildEditorialSpec\(\s*\{[\s\S]*?\},\s*cut,?\s*\)/);
  // A sample product's card shows its one-photo film's price frame; the lavender set keeps the cut's own moment.
  assert.match(posters, /at: posterProductForCut\(cut\) \? onePhotoPosterTime\(cut\) : cut\.poster/);
  const home = read("../app/(tabs)/(studio)/index.tsx");
  assert.match(home, /start = \{ editorial: "1", cut, \.\.\.\(season/);
  assert.match(home, /sample: posterProductForCut\(cutById\(cut\)\)\?\.id \?\? "1",\s+editorial: "1",\s+cut,\s+\}/);
  const create = read("../app/create.tsx");
  assert.match(create, /startCutId\(params\)/);
  assert.match(
    create,
    // The cut with the brand kit's type family on it (withKitFont; no kit = the cut itself).
    /buildEditorialSpec\(\s*\{[\s\S]*?\},\s*(?:\/\/[^\n]*\s*)?withKitFont\(cutById\(cutId\), fontStyle \? \{ font: fontStyle \} : null\),?\s*\)/,
  );
  assert.match(create, /editorialCut: cutId/);
  assert.match(create, /onCut=\{setCutId\}/);
  assert.match(
    read("./studio/editorial-panel.tsx"),
    /"editorial-cut-" \+ cut\.id/,
  );
});

test("Lookbook's name is Playfair Bold as typed (LOOK V2: Quiet family); a long one keeps two lines", () => {
  const cut = byId("lookbook");
  for (const ratio of RATIOS) {
    const short = build({ ratio }, cut).texts[0];
    assert.deepEqual([short.text, short.font, short.weight, short.tracking], ["Lavanta Yağı", "elegant", "heavy", 0]);
    const longName = "Organik soğuk sıkım lavanta yağı, cam damlalıklı şişe 50 ml";
    const spec = build({ ratio, name: longName }, cut);
    assert.equal(spec.texts[0].text, longName);
    assertInBand(spec, ratio);
    assert.deepEqual(specProblems(spec), []);
  }
  // Each family in its own face: Playfair capitals (signature), Manrope, Manrope.
  assert.deepEqual(["signature", "ritim", "detay"].map((id) => build({}, byId(id)).texts[0].font), ["elegant", "modern", "modern"]);
});

test("the hook name sits in the top band of every shape", () => {
  for (const cut of EDITORIAL_CUTS.filter((c) => !c.needs && c.id !== "karusel"))
    for (const ratio of RATIOS) {
      const title = build({ ratio }, cut).texts[0];
      // (a badge pill above a two-line plate pushes the plate's centre lowest: kargo)
      assert.ok(title.start === 0 && title.y < 0.42, `${cut.id} ${ratio} ${title.y}`);
      assert.ok(title.y >= FEED_BAND.top, ratio);
    }
});

test("cards scenes stand on the film's cream, photo scenes carry no backdrop", () => {
  for (const ratio of RATIOS) {
    const spec = build({ photos: photos(4), ratio }, byId("lookbook"));
    assert.ok(spec.scenes.some((sc) => sc.mode === "cards"));
    for (const sc of spec.scenes) {
      if (sc.mode === "cards") {
        // LOOK V2 13: flat, from the palette (ivory's paper), not a fixed warm gradient.
        assert.deepEqual([sc.background.top, sc.background.bottom], ["#F4EFE6", "#F4EFE6"]);
        assert.equal(sc.background.floor, false);
        assert.equal(sc.background.image, "");
      } else if (sc.mode !== "cutout") assert.equal(sc.background, undefined);
    }
    assert.deepEqual(specProblems(spec), []);
  }
});

test("text shadow: validator rejects bad values", () => {
  for (const bad of [-0.1, 1.1, NaN, Infinity]) {
    const spec = build();
    spec.texts[0].shadow = bad;
    assert.ok(specProblems(spec).some((p) => p.startsWith("text")), String(bad));
  }
  for (const ok of [0, 0.5, 1]) {
    const spec = build();
    spec.texts[0].shadow = ok;
    assert.deepEqual(specProblems(spec), []);
  }
});

test("no editorial text is thin, tiny, a lockup or under a soft shadow: plates and heavy faces carry the contrast", () => {
  for (const cut of EDITORIAL_CUTS.filter((c) => !c.needs))
    for (const ratio of RATIOS)
      for (const cutouts of [[], ["cutout.png"]]) {
        const spec = build({ ratio, cutouts, oldPrice: "449 TL", cta: "Hemen sipariş ver" }, cut);
        assertLookTexts(spec, `${cut.id} ${ratio}`);
        for (const t of spec.texts) {
          assert.equal(t.shadow, undefined, `${cut.id} ${t.text}`);
          assert.notEqual(t.font ?? "system", "system", `${cut.id} ${t.text}`);
          // Over a picture (no cut-out: no designed ground anywhere) every text is a pill or a plate.
          if (cutouts.length === 0 && t.end - t.start > 0.1) assert.ok(t.fill, `${cut.id} ${t.text} plain over a photo`);
        }
      }
});

test("karusel never puts the same photo on two cyclic neighbours (pool of 3+)", () => {
  for (const n of [1, 3, 4, 6])
    for (const ai of [AI, [AI[0], null, null], [null, AI[1], AI[2]]]) {
      const spec = build({ photos: photos(n), ai }, cutById("karusel"));
      const imgs = spec.scenes.find((x) => x.layout === "carousel")?.images;
      if (!imgs) continue;
      imgs.forEach((u, i) => assert.notEqual(u, imgs[(i + 1) % imgs.length], n + " " + i));
    }
});

test("too little material: with three sources the signature cut stands in, with one or two the cut plays its own one-photo film", () => {
  // kanit wants two AI shots; one AI shot and two photos are three sources: the photo-led signature cut.
  const three = { photos: photos(2), ai: [AI[0], null, null] };
  assert.deepEqual(build(three, cutById("kanit")), build(three, SIGNATURE));
  // karusel wants three images: two photos and one AI shot are enough.
  assert.ok(build(three, cutById("karusel")).scenes.some((s) => s.layout === "carousel"));
  // One photo (LOOK V2 10.1): the cut keeps its own length and tempo and never draws a carousel of one picture.
  for (const id of ["karusel", "kanit"]) {
    const one = { photos: photos(1), ai: [] };
    const spec = build(one, cutById(id));
    assert.equal(spec.duration, cutDuration(cutById(id)), id);
    // (no cut-out: the frame kit, the photo as a card on the grounds and once full frame)
    assert.ok(spec.scenes.every((s) => s.mode === "photo" || s.mode === "cutout"), id);
    assert.notDeepEqual(spec.scenes, build(one, SIGNATURE).scenes, id);
    assertOnePhotoFilm(spec, { ...BASE, ...one }, cutById(id), { name: BASE.name, price: BASE.price }, 6, id);
  }
});

// Engine fields the cuts can use (carousel, pop, sub, strobe, inset, x, leak colour).
const c0 = (scale, x, y) => ({ scale, x, y });
const ENGINE_CUT = {
  ...SIGNATURE,
  id: "engine-probe",
  bpm: 120,
  shots: [
    { start: 0, end: 5, source: "photo", layout: "carousel", cards: 7, backdrop: { top: "#121212", bottom: "#050505", glow: "#1A1A1A" }, crop: c0(1, 0.5, 0.5), motion: { to: c0(1, 0.5, 0.5) } },
    { start: 5, end: 7.5, source: "cutout", crop: c0(1, 0.5, 0.5), motion: { to: c0(1.08, 0.5, 0.5) }, pop: { backdrop: "context", keys: [
      { t: 0, x: 0.5, y: 0.52, scale: 0.04, opacity: 0 },
      { t: 0.25, x: 0.5, y: 0.5, scale: 0.5, opacity: 1, ease: "back" },
      { t: 1.5, x: 0.6, y: -0.05, scale: 0.08, opacity: 0, ease: "inOut" },
    ] } },
    { start: 7.5, end: 10, source: "hand", crop: c0(1.2, 0.55, 0.55), motion: { to: c0(1.3, 0.56, 0.55) } },
  ],
  leaks: [{ start: 1, end: 2, strength: 1, color: "#E3262B" }],
  title: { ...SIGNATURE.title, x: 0.64, start: 0, end: 5, animation: "cut", exit: "cut" },
  sub: { font: "editorial", weight: "regular", tracking: 0.04, animation: "cut", exit: "cut", start: 0, end: 5, size: 0.034, x: 0.66 },
  end: undefined,
  strobe: { at: [5.8, 6.1], size: 0.9, font: "poster", spots: [{ x: 0.28, y: 0.16 }, { x: 0.78, y: 0.82 }] },
  inset: { start: 0, end: 10, x: 0.17, y: 0.855, width: 0.22, rotation: 0, corner: 0.07, shadow: 0.6 },
};

test("engine fields: carousel, pop, strobe, inset and leak colour build a valid video", () => {
  const ph = photos(2);
  const input = { photos: ph, cutouts: ["cutout.png"] };
  const [car, pop] = shots(input, ENGINE_CUT);
  assert.equal(car.mode, "cards");
  assert.equal(car.layout, "carousel");
  assert.equal(car.images.length, 7);
  assert.deepEqual(car.images.slice(0, 4), [ph[0], AI[0], ph[1], AI[1]]);
  assert.deepEqual(car.rotations, [6]);
  assert.equal(car.step, 60 / 120);
  assert.equal(car.background.top, "#121212");
  assert.equal(pop.mode, "cutout");
  assert.equal(pop.image, "cutout.png");
  assert.equal(pop.background.image, AI[0]);
  assert.equal(pop.background.shade, 0);
  assert.deepEqual(pop.keys.map((k) => k.opacity), [0, 1, 0]);
  setSprint4Native(true);
  let spec;
  try {
    spec = build(input, ENGINE_CUT);
  } finally {
    setSprint4Native(false);
  }
  assert.deepEqual(specProblems(spec), []);
  // The video: hook on the stage, the carousel, the price scene cut out of it, the carousel again, the end card.
  const w = cutWindows(ENGINE_CUT);
  assert.deepEqual(w, { hook: 1.5, price: [3, 5], landing: 3.25, end: 7.5 });
  // (the probe's own cut-out shot is pictures in the film: the hook already stands the cut-out on its ground)
  assert.deepEqual(spec.scenes.map((x) => [x.start, x.mode]), [[0, "cutout"], [1.5, "cards"], [3, "cutout"], [5, "photo"], [5.75, "photo"], [6.75, "photo"], [7.5, "cutout"]]);
  assert.deepEqual([spec.shadow, spec.shadowStyle], [true, "contact"]);
  // The leak (1-2 s) crosses the stage hook: left out. The card leaves before the price scene.
  assert.equal(spec.leaks, undefined);
  assert.deepEqual(spec.insets, [{ uri: ph[0], ...ENGINE_CUT.inset, end: 3 }]);
  // No strobe letters (LOOK V2 fix: single giant letters read as a render glitch).
  assert.equal(spec.texts.filter((t) => t.end - t.start <= 0.1).length, 0);
  const l = ladderOf(spec, ENGINE_CUT, { name: "Lavanta Yağı", price: "349 TL" });
  assert.ok(l.hookName.length >= 1 && l.hero && l.endName && l.endPrice);
});

test("engine fields: fallbacks (no cut-out, no AI shot, no name or price, one photo)", () => {
  const own = shots({ photos: photos(1) }, ENGINE_CUT);
  assert.equal(own[1].mode, "photo");
  assert.equal(own[1].image, AI[0]);
  const noCut = build({ photos: photos(1) }, ENGINE_CUT);
  assert.ok(noCut.scenes.every((x) => x.mode !== "cutout"));
  assert.deepEqual(specProblems(noCut), []);
  const noAi = build({ ai: [null, null, null], photos: photos(1) }, ENGINE_CUT);
  assert.equal(noAi.insets, undefined);
  // One photo and no AI is too little for a carousel: the signature cut stands in.
  assert.ok(noAi.scenes.every((x) => x.mode !== "cards"));
  assert.deepEqual(specProblems(noAi), []);
  const bare = build({ name: "", price: "" }, ENGINE_CUT);
  assert.equal(bare.texts.length, 0);
  assert.deepEqual(specProblems(bare), []);
  // No price: the name on frame 0 and on the end card (plus the strobe letters in the free places).
  const noPrice = build({ price: "" }, ENGINE_CUT);
  assert.deepEqual(noPrice.texts.filter((t) => t.end - t.start > 0.1).map((t) => t.text), ["LAVANTA YAĞI", "LAVANTA YAĞI"]);
});
