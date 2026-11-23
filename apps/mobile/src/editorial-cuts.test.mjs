// The Editoryal shelf's five cuts (recipes/editorial.ts EDITORIAL_CUTS):
// the signature cut stays byte-identical, every cut builds a valid video in
// every shape with 3 / 1 / 0 AI shots and 1 / 4 / 8 seller photos.
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  EDITORIAL_CUTS,
  SIGNATURE,
  buildEditorialSpec,
  cutById,
  cutDuration,
} from "./recipes/editorial.ts";
import {
  FEED_BAND,
  estimateLines,
  ratioLayout,
  textHalfHeight,
} from "./recipes/build.ts";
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
const sha = (v) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const byId = (id) => EDITORIAL_CUTS.find((c) => c.id === id);
// The first five cuts share the title + end line shape; the five newer ones
// (recipes/cuts/*.ts) have their own tests (cuts-*.test.mjs).
const CLASSIC = EDITORIAL_CUTS.slice(0, 5);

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
            build({
              ai,
              photos: photos(n),
              ratio,
              name,
              price: name ? "349 TL" : "",
            }),
          );
      }
  assert.equal(cases.length, 171);
  assert.equal(
    sha(cases),
    "cf200a7a22f03582cf6b27c5cb3768dd2f6ba5c1c62a06894d72acd46a4342b0",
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
          const spec = build({ ai, photos: photos(n), ratio }, cut);
          const layout = ratioLayout(ratio);
          assert.deepEqual(specProblems(spec), []);
          assert.equal(spec.duration, cutDuration(cut));
          assert.ok(spec.scenes.length <= 16);
          assert.ok(new Set(spec.scenes.map((s) => s.image)).size <= 16);
          // Cuts on the cut's half-beat grid.
          const half = 30 / cut.bpm;
          for (const s of spec.scenes) {
            const q = s.start / half;
            assert.ok(
              Math.abs(q - Math.round(q)) < 1e-6,
              `${s.start} off grid`,
            );
          }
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
          // Title and end line in their windows, at most two lines, inside
          // the frame's text band.
          const [title, end, price] = spec.texts;
          assert.equal(spec.texts.length, 3);
          assert.equal(title.text, "Lavanta Yağı");
          assert.deepEqual(
            [title.start, title.end, title.font, title.weight],
            [cut.title.start, cut.title.end, cut.title.font, cut.title.weight],
          );
          assert.equal(end.text, "Lavanta Yağı");
          assert.equal(price.text, "349 TL");
          assert.deepEqual(
            [end.start, end.end, end.font],
            [cut.end.start, spec.duration, cut.end.font],
          );
          for (const t of spec.texts) {
            const lines = estimateLines(t.text, t.size, t.font, t.tracking);
            assert.ok(lines <= 2, t.text);
            const h = textHalfHeight(lines, t.size, false, layout.tall);
            assert.ok(
              t.y - h >= layout.top - 1e-9 && t.y + h <= layout.bottom + 1e-9,
              `${t.text} at ${t.y}`,
            );
          }
          if (layout.box)
            for (const t of spec.texts)
              assert.ok(t.y >= FEED_BAND.top && t.y <= FEED_BAND.bottom);
        });

test("every cut: long names stay within two lines, the price survives", () => {
  const name =
    "Organik soğuk sıkım lavanta yağı, cam damlalıklı şişe 50 ml".slice(0, 60);
  for (const cut of EDITORIAL_CUTS)
    for (const ratio of RATIOS) {
      const spec = build({ name, price: "1.249,90 TL", ratio }, cut);
      assert.deepEqual(specProblems(spec), [], `${cut.id} ${ratio}`);
      for (const t of spec.texts)
        assert.ok(estimateLines(t.text, t.size, t.font, t.tracking) <= 2);
      if (CLASSIC.includes(cut)) assert.equal(spec.texts[2].text, "1.249,90 TL");
    }
});

test("every cut: only AI shots (no seller photo) still builds", () => {
  for (const cut of EDITORIAL_CUTS)
    for (const ratio of RATIOS) {
      const spec = build({ photos: [], ratio }, cut);
      assert.deepEqual(specProblems(spec), [], `${cut.id} ${ratio}`);
      if (CLASSIC.includes(cut))
      assert.deepEqual(
        new Set(spec.scenes.map((s) => s.image)),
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
  const title = build({}, cut).texts[0];
  assert.equal(
    estimateLines(title.text, title.size, title.font, title.tracking),
    1,
  );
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
  const spec = build({}, byId("ritim"));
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
  const depth = spec.scenes.filter((s) => s.mode === "depth");
  assert.equal(depth.length, 1);
  assert.equal(spec.leaks[0].start, depth[0].start);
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
      const spec = build({ ai, photos: photos(n) }, cut);
      const shown = new Set(spec.scenes.flatMap((s) => [s.image, ...(s.images ?? [])]));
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
  assert.match(posters, /at: cut\.poster/);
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

test("Lookbook title is script: tracking 0, one line for a normal name, two for a long one", () => {
  const cut = byId("lookbook");
  assert.equal(cut.title.font, "script");
  for (const ratio of RATIOS) {
    const short = build({ ratio }, cut).texts[0];
    assert.equal(short.font, "script");
    assert.equal(short.tracking, 0);
    assert.equal(short.text, "Lavanta Yağı");
    assert.equal(estimateLines(short.text, short.size, "script", 0), 1);
    const longName = "Organik soğuk sıkım lavanta yağı, cam damlalıklı şişe 50 ml";
    const long = build({ ratio, name: longName }, cut).texts[0];
    assert.equal(long.text, longName);
    assert.ok(estimateLines(long.text, long.size, "script", 0) <= 2);
    assert.deepEqual(specProblems(build({ ratio, name: longName }, cut)), []);
  }
  // The other cuts keep their own families.
  for (const id of ["signature", "ritim", "detay"])
    assert.notEqual(build({}, byId(id)).texts[0].font, "script");
});

test("Lookbook title sits in the top band of every shape", () => {
  for (const ratio of RATIOS) {
    const spec = build({ ratio }, byId("lookbook"));
    const title = spec.texts[0];
    assert.ok(title.y < 0.3, `${ratio} ${title.y}`);
    if (ratio === "9:16") assert.equal(title.y, 0.2);
    else assert.ok(title.y >= FEED_BAND.top, ratio);
  }
});

test("cards scenes carry the warm paper backdrop, other scenes none", () => {
  for (const ratio of RATIOS) {
    const spec = build({ photos: photos(4), ratio }, byId("lookbook"));
    for (const sc of spec.scenes) {
      if (sc.mode === "cards") {
        assert.equal(sc.background.top, "#EFE6DA");
        assert.equal(sc.background.bottom, "#DCCFBF");
        assert.equal(sc.background.floor, false);
        assert.equal(sc.background.image, "");
      } else assert.equal(sc.background, undefined);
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

test("every editorial text carries the shadow", () => {
  for (const cut of CLASSIC)
    for (const ratio of RATIOS) {
      const spec = build({ ratio }, cut);
      assert.equal(spec.texts.length, 3, cut.id);
      // Title 0.5; the end lockup (name and price) sits on bright sky: 1.
      spec.texts.forEach((t, i) => assert.equal(t.shadow, i === 0 ? 0.5 : 1, cut.id));
    }
});

test("the newer cuts' texts carry the shadow; giant strobe letters carry none", () => {
  // Cuts that need the Sprint 4 native build have their own tests (cuts-integrate.test.mjs).
  for (const cut of EDITORIAL_CUTS.slice(5).filter((c) => !c.needs)) {
    const texts = build({}, cut).texts;
    const plain = texts.filter((t) => !(t.size > 0.2));
    assert.ok(plain.length >= 1, cut.id);
    // The end lockup (name + price) carries shadow 1; titles and the cut's notes 0.5.
    assert.equal(plain.filter((t) => t.lockup).length, cut.end ? 2 : 0, cut.id);
    plain.forEach((t) => assert.equal(t.shadow, t.lockup ? 1 : 0.5, cut.id));
    for (const t of texts.filter((t) => t.size > 0.2)) assert.equal(t.shadow, undefined, cut.id);
  }
});

test("karusel never puts the same photo on two cyclic neighbours (pool of 3+)", () => {
  for (const n of [1, 3, 4, 6])
    for (const ai of [AI, [AI[0], null, null], [null, AI[1], AI[2]]]) {
      const spec = build({ photos: photos(n), ai }, cutById("karusel"));
      const imgs = spec.scenes[0].images;
      if (!imgs) continue;
      imgs.forEach((u, i) => assert.notEqual(u, imgs[(i + 1) % imgs.length], n + " " + i));
    }
});

test("karusel and kanit fall back to the signature cut when there is too little material", () => {
  const sig = build({ photos: photos(1), ai: [] }, SIGNATURE);
  assert.deepEqual(build({ photos: photos(1), ai: [] }, cutById("karusel")), sig);
  assert.deepEqual(build({ photos: photos(1), ai: [] }, cutById("kanit")), sig);
  const one = build({ photos: photos(1), ai: [AI[0], null, null] }, SIGNATURE);
  assert.deepEqual(build({ photos: photos(1), ai: [AI[0], null, null] }, cutById("kanit")), one);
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
  strobe: { at: [8.8, 9.1], size: 0.9, font: "poster", spots: [{ x: 0.28, y: 0.16 }, { x: 0.78, y: 0.82 }] },
  inset: { start: 0, end: 10, x: 0.17, y: 0.855, width: 0.22, rotation: 0, corner: 0.07, shadow: 0.6 },
};

test("engine fields: carousel, pop, sub, strobe, inset, x and leak colour build a valid video", () => {
  const ph = photos(2);
  const spec = build({ photos: ph, cutouts: ["cutout.png"] }, ENGINE_CUT);
  assert.deepEqual(specProblems(spec), []);
  const [car, pop] = spec.scenes;
  assert.equal(car.mode, "cards");
  assert.equal(car.layout, "carousel");
  assert.equal(car.images.length, 7);
  assert.deepEqual(car.images.slice(0, 4), [ph[0], AI[0], ph[1], AI[1]]);
  assert.deepEqual(car.rotations, [-8]);
  assert.equal(car.step, 60 / 120);
  assert.equal(car.background.top, "#121212");
  assert.equal(pop.mode, "cutout");
  assert.equal(pop.image, "cutout.png");
  assert.equal(pop.background.image, AI[0]);
  assert.equal(pop.background.shade, 0);
  assert.deepEqual(pop.keys.map((k) => k.opacity), [0, 1, 0]);
  assert.equal(spec.shadow, false);
  assert.equal(spec.leaks[0].color, "#E3262B");
  assert.deepEqual(spec.insets, [{ uri: ph[0], ...ENGINE_CUT.inset }]);
  const [title, sub, ...strobes] = spec.texts;
  assert.equal(title.x, 0.64);
  assert.ok(sub.text === "349 TL" && sub.y > title.y);
  assert.equal(sub.x, 0.66);
  assert.equal(strobes.length, 2);
  assert.deepEqual(strobes.map((s) => s.text), ["L", "A"]);
  for (const s of strobes) {
    assert.equal(s.animation, "cut");
    assert.ok(Math.abs(s.end - s.start - 1 / 30) < 1e-3);
  }
});

test("engine fields: fallbacks (no cut-out, no AI shot, no name or price, one photo)", () => {
  const noCut = build({ photos: photos(1) }, ENGINE_CUT);
  assert.equal(noCut.scenes[1].mode, "photo");
  assert.equal(noCut.scenes[1].image, AI[0]);
  assert.deepEqual(specProblems(noCut), []);
  const noAi = build({ ai: [null, null, null], photos: photos(1) }, ENGINE_CUT);
  assert.equal(noAi.insets, undefined);
  // One photo and no AI is too little for a carousel: the signature cut stands in.
  assert.notEqual(noAi.scenes[0].mode, "cards");
  assert.deepEqual(specProblems(noAi), []);
  const bare = build({ name: "", price: "" }, ENGINE_CUT);
  assert.equal(bare.texts.length, 0);
  assert.deepEqual(specProblems(bare), []);
  const noPrice = build({ price: "" }, ENGINE_CUT);
  assert.equal(noPrice.texts.length, 3);
});
