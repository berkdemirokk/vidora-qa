import { createHash } from "node:crypto";
import { setSprint4Native } from "./native-gate.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { EDITORIAL_GRADE, SIGNATURE, buildEditorialSpec as buildRawSpec, cutShotScenes, cutWindows } from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import { boxOf } from "./recipes/look.ts";
import { assertEndCard, assertLookTexts, ladderOf } from "./test-support/look-v2.mjs";
import { FEED_BAND, ratioLayout } from "./recipes/build.ts";
import { specProblems } from "./product-templates.ts";

// docs/hedef/yeni-video-v2/shotlist.md
const STARTS = [0, 2, 3, 3.75, 4.75, 5.5, 6.5, 7.25, 8, 8.5, 9, 10, 11.25];
const AI = ["ai-context.jpg", "ai-hand.jpg", "ai-macro.jpg"];
const photos = (n) => Array.from({ length: n }, (_, i) => `photo-${i}.jpg`);

const INPUT = {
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
const build = (over = {}) => buildEditorialSpec({ ...INPUT, ...over });
/** The spec as the renderer gets it (the hash pins): ends half a frame before a scene start stay as built. */
const buildRaw = (over = {}) => buildRawSpec({ ...INPUT, ...over });
/** The signature cut's own 13 shots as scenes, before LOOK V2 lays the hook, price scene and end card over them. */
const shots = (over = {}) => cutShotScenes({ ...INPUT, ...over });
/** A text's box inside the frame's text band (9:16: the centre; feed shapes: the whole box). */
const inBand = (spec, ratio = "9:16") => {
  const l = ratioLayout(ratio);
  for (const t of spec.texts) {
    const b = boxOf(t, l);
    assert.ok(b.lines <= 2, `${ratio} ${t.text} lines`);
    if (l.box)
      assert.ok(t.y - b.h / 2 >= FEED_BAND.top - 2e-3 && t.y + b.h / 2 <= FEED_BAND.bottom + 2e-3, `${ratio} ${t.text} at ${t.y}`);
    else assert.ok(t.y + b.h / 2 <= 0.8 + 2e-3 && t.y - b.h / 2 >= 0.08, `${t.text} at ${t.y}`);
  }
};

const AI_CASES = [
  ["all 3", AI],
  ["no context", [null, AI[1], AI[2]]],
  ["no hand", [AI[0], null, AI[2]]],
  ["no macro", [AI[0], AI[1], null]],
  ["none", [null, null, null]],
];
const CASES = AI_CASES.flatMap(([label, ai]) =>
  [1, 6].map((n) => ({
    label: `${label} x ${n} photo(s)`,
    input: { ai, photos: photos(n) },
  })),
);

test("13 shots on the target timings, 9:16, 13 s at 30 fps; LOOK V2 cuts its price scene and end card out of them", () => {
  const spec = build();
  assert.deepEqual(shots().map((s) => s.start), STARTS);
  // Hook over shot 1, the price scene over shots 4-6 (35 % of the film; the price lands 0.25 s in), the end card from 10 s.
  assert.deepEqual(cutWindows(SIGNATURE), { hook: 2, price: [3.75, 6.5], landing: 4, end: 10 });
  assert.deepEqual(spec.scenes.map((s) => s.start), [0, 2, 3, 3.75, 6.5, 7.25, 8, 8.5, 9, 10]);
  // The next build (twelve texts: a chip carries the price on): three beats, shots 4-5; the pictures get the rest.
  setSprint4Native(true);
  try {
    assert.deepEqual(cutWindows(SIGNATURE), { hook: 2, price: [3.75, 5.5], landing: 4, end: 10 });
  } finally {
    setSprint4Native(false);
  }
  assert.equal(spec.duration, 13);
  assert.equal(spec.fps, 30);
  assert.equal(spec.ratio, "9:16");
});

test("all AI shots: sources and crops follow the shot list", () => {
  const spec = { scenes: shots() };
  const img = spec.scenes.map((s) => s.image);
  assert.deepEqual(img, [
    AI[0],
    AI[1],
    AI[2],
    AI[0],
    "photo-0.jpg",
    "photo-1.jpg",
    AI[1],
    AI[0],
    AI[2],
    "photo-1.jpg",
    "photo-0.jpg",
    AI[0],
    AI[1],
  ]);
  // Shot 2 is a depth dolly now: scale 1 at the start.
  const first = spec.scenes[1].keys[0];
  assert.deepEqual([first.scale, first.x, first.y], [1, 0, 0]);
  const last = spec.scenes[2].keys.at(-1);
  assert.deepEqual([last.scale, last.x, last.y], [1.3, 0.5908, 0.2662]);
});

for (const { label, input } of CASES)
  test(`no spec problems, varied cuts: ${label}`, () => {
    const built = build(input);
    assert.deepEqual(specProblems(built), []);
    assert.ok(built.scenes.length <= 13);
    assert.ok(new Set(built.scenes.map((s) => s.image)).size <= 16);
    // The cut's own shots.
    const spec = { scenes: shots(input), duration: built.duration };
    assert.equal(spec.scenes.length, 13);
    // Depth on the opening and hand AI shots plus the flat-lay flash shot (the closing is a photo-mode glide).
    assert.deepEqual(
      spec.scenes.map((s, i) => (s.mode === "depth" ? i : -1)).filter((i) => i >= 0),
      [0, 1, 10],
    );
    spec.scenes.forEach((s, i) => {
      const len = (spec.scenes[i + 1]?.start ?? spec.duration) - s.start;
      assert.ok(s.keys.length >= 2, `scene ${i} keys`);
      assert.equal(s.keys[0].t, 0);
      assert.ok(
        Math.abs(s.keys.at(-1).t - len) < 1e-9,
        `scene ${i} ends on its cut`,
      );
      s.keys.forEach(
        (k, j) => j && assert.ok(k.t > s.keys[j - 1].t, `scene ${i} key order`),
      );
      if (i === 0) return;
      const prev = spec.scenes[i - 1];
      if (prev.image !== s.image || prev.mode !== s.mode) return;
      const a = prev.keys.at(-1),
        b = s.keys[0];
      const d =
        Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.scale - b.scale);
      assert.ok(d > 0.15, `scenes ${i - 1}/${i} look alike (${d.toFixed(3)})`);
    });
  });

test("missing AI shots use the seller's photos, never a null image", () => {
  const spec = build({ ai: [null, null, null], photos: photos(6) });
  assert.ok(spec.scenes.every((s) => s.image.startsWith("photo-")));
  // Six photos: all of them show up.
  assert.equal(new Set(spec.scenes.map((s) => s.image)).size, 6);
});

test("photo-mode scenes carry handheld drift keys", () => {
  const spec = { scenes: shots() };
  const photoScenes = spec.scenes
    .slice(0, 12)
    .filter((s) => s.mode === "photo");
  assert.ok(photoScenes.every((s) => s.keys.length >= 3));
});

test("AI shots zoom at most 1.3 in every shape, seller photos keep the shot list's zoom", () => {
  for (const ratio of ["9:16", "4:5", "1:1"]) {
    const spec = build({ ratio });
    spec.scenes.forEach((s, i) => {
      if (!AI.includes(s.image)) return;
      for (const k of s.keys) assert.ok(k.scale <= 1.3, `${ratio} scene ${i}`);
    });
  }
  const spec = { scenes: shots() };
  // Shot 8 (flowers detail): the 1.4 to 1.7 push is rescaled into 1.3 (starts lower, ends at the cap).
  const hand = spec.scenes[7].keys;
  assert.deepEqual([hand[0].scale, hand[0].x, hand[0].y], [1.0706, 0.67, 0.62]);
  assert.equal(hand.at(-1).scale, 1.3);
  // Shot 10 (seller spa detail): 2.2 as listed, point pulled halfway in.
  const spa = spec.scenes[9].keys[0];
  assert.deepEqual([spa.scale, spa.x, spa.y], [2.2, 0.65, 0.64]);
});

test("handheld roll: at most 0.18° on inner keys, level on every cut; shot 11 rolls -1.6° to 0°", () => {
  for (const ratio of ["9:16", "4:5", "1:1"]) {
    const spec = { scenes: shots({ ratio }) };
    spec.scenes.forEach((s, i) => {
      if (i === 10) {
        assert.equal(s.keys[0].rotation, -1.6, ratio);
        assert.equal(s.keys.at(-1).rotation, 0, ratio);
        return;
      }
      assert.equal(s.keys[0].rotation, 0, `${ratio} scene ${i} first`);
      assert.equal(s.keys.at(-1).rotation, 0, `${ratio} scene ${i} last`);
      for (const k of s.keys)
        assert.ok(Math.abs(k.rotation) <= 0.18, `${ratio} scene ${i}`);
    });
    const inner = spec.scenes.slice(0, 12).flatMap((s) => s.keys.slice(1, -1));
    assert.ok(inner.some((k) => k.rotation !== 0), "some roll");
  }
  // Seeded: the same input gives the same roll.
  assert.deepEqual(build(), build());
});

test("shade: the shot list's own under its old titles; the hook's picture stays clean, the frame-kit price beat and end card are darkened", () => {
  const own = shots();
  assert.equal(own[0].shade, 0.16);
  assert.equal(own[12].shade, 0.1);
  assert.ok(own.slice(1, 12).every((s) => s.shade === undefined));
  // No cut-out here: the price scene and the end card are the photo under pills (LOOK-V2 11, 8.4).
  const spec = build();
  assert.equal(spec.scenes[0].shade, undefined);
  assert.equal(spec.scenes.find((s) => s.start === 3.75).shade, 0.55);
  assert.equal(spec.scenes.at(-1).shade, 0.45);
});

test("blur into shot 9, flash at 9.0 s, hard cuts elsewhere", () => {
  const spec = { scenes: shots() };
  spec.scenes.forEach((s, i) => {
    if (i === 8)
      assert.deepEqual(s.transition, { kind: "blur", duration: 0.25 });
    else if (i === 10) assert.equal(s.transition.kind, "flash");
    else assert.equal(s.transition.kind, "cut");
  });
  assert.equal(spec.scenes[10].start, 9);
});

test("grade and look: vignette 0.2 (v2 sprint, was 0.3)", () => {
  const spec = build();
  assert.deepEqual(spec.grade, { ...EDITORIAL_GRADE, blackPoint: 0.8, match: 0.7, sharpen: 0.7 });
  assert.deepEqual(spec.grade, {
    warmth: 0.35,
    saturation: -0.2,
    contrast: 0.1,
    fade: 0.15,
    blackPoint: 0.8,
    match: 0.7,
    sharpen: 0.7,
  });
  assert.equal(spec.look.grain, 0.35);
  assert.equal(spec.look.vignette, 0.2);
});

test("texts: the name on frame 0, the hero price in the price scene, a chip, and the end card (name, price, call line)", () => {
  const spec = build({ cta: "Hemen sipariş ver" });
  assertLookTexts(spec);
  assertEndCard(spec, SIGNATURE);
  const l = ladderOf(spec, SIGNATURE, { name: "Lavanta Yağı", price: "349 TL" });
  // Hook: Playfair capitals in a one-line plate over the opening picture, there from the first frame.
  assert.equal(l.hookName.length, 1);
  const [title] = l.hookName;
  assert.deepEqual([title.text, title.font, title.start, title.end, title.animation], ["LAVANTA YAĞI", "elegant", 0, 2, "cut"]);
  assert.ok(title.fill && title.size >= 0.085);
  // The peak: the price in a number face, 0.60 W or wider, landing between 30 % and 56 %.
  assert.ok(l.hero && l.hero.size >= 0.17 && ["impact", "modern", "poster"].includes(l.hero.font));
  assert.ok(l.hero.start >= 0.3 * 13 && l.hero.start <= 0.56 * 13);
  // End card: name, price and call line, all to the last frame; the call line enters last, 0.4 s in.
  assert.deepEqual(l.end.map((t) => t.text), ["LAVANTA YAĞI", "349 TL", "Hemen sipariş ver"]);
  assert.deepEqual(l.end.map((t) => t.start), [10, 10.15, 10.4]);
  assert.ok(l.endName.size >= 0.1, "mid level");
  // Six texts on the old binary: the sixth is the chip, in the longest wordless stretch.
  assert.equal(spec.texts.length, 6);
  assert.deepEqual(l.chips.map((t) => [t.start, t.end]), [[6.5, 10]]);
  const noPrice = build({ price: "" }).texts;
  assert.deepEqual(noPrice.map((t) => t.text), ["LAVANTA YAĞI", "LAVANTA YAĞI"]);
  // No name: the price alone (hero, end price, chip).
  assert.deepEqual([...new Set(build({ name: "" }).texts.map((t) => t.text))], ["349 TL"]);
});

test("long names stay within two lines", () => {
  const name =
    "Organik soğuk sıkım lavanta yağı, cam damlalıklı şişe 50 ml".slice(0, 60);
  const spec = build({ name, price: "1.249,90 TL" });
  assert.deepEqual(specProblems(spec), []);
  assertLookTexts(spec);
  inBand(spec);
  assert.ok(spec.texts[0].size >= 0.04, "title stays readable");
  assert.ok(spec.texts.some((t) => t.text === "1.249,90 TL"), "price survives the length limit");
  assert.equal(spec.texts[0].text.length, 59);
});

test("music and watermark come from the input", () => {
  const spec = build({ music: null, watermark: false });
  assert.equal(spec.music, null);
  assert.equal(spec.watermark, false);
  const on = build();
  assert.deepEqual(on.music, { uri: "song.m4a", volume: 0.8 });
  assert.equal(on.watermark, true);
});

// MARK: Feed shapes (4:5, 1:1) for "Hepsini çıkar"

const sha = (v) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

test("9:16 output is unchanged by the ratio support (snapshot taken before it)", () => {
  // Hashes of JSON.stringify(spec), captured before `ratio` existed
  // (full sample spec: docs/_snap/gaps-ratio/baseline-916.json), then
  // re-taken in final wave 3 (AI zoom cap 1.7, handheld roll, shot 1 shade).
  // Re-taken after editorial text shadow (texts only gained shadow: 0.5 titles, 1 end line).
  // Re-pinned in the v2 sprint (WP2 + WP3): depth on the opening and closing
  // AI shots, pushes of 6-10 %/s, a gliding closing hand shot instead of the
  // settled hero, crops from the left/right thirds, vignette 0.2, and the end
  // line is now a lockup (name in title size + a small price line).
  // Re-pinned again in the sprint-1 fix pass: see editorial-cuts.test.mjs. Single build 1c6d43f2, six-case set 575fd337.
  // Re-pinned (sample-products sprint): the end lockup's price line is 0.052 of the width (was 0.04; about half the name's size, never under 0.037 after the feed-shape factor) and fiyat keeps its price + struck old price on screen until 4.5 s (was 1.5 s). Proof by diffing old/new builds over every cut x shape x 2 names: only the price text's size/y (and fiyat's end times) change.
  // Re-pinned deliberately: lockup flag + grade opt-ins + AI zoom rescale into 1.3 (the zoom path is rescaled, not clamped, with the drift grown to keep the %/s). Was 1c6d43f2 / 575fd337.
  // Re-pinned for LOOK V2, work package A (see editorial-cuts.test.mjs): hook, price scene, end card and ladder
  // instead of the title and the end lockup. Was 1af58f23 / 9de1a312.
  // Re-pinned for the LOOK V2 fix pass (docs/look-v2/fix, on purpose; both hashes are of the raw spec): a text
  // that ends on a scene start ends half a frame earlier (no one-frame ghost on the next scene), the price lands
  // 0.25 s into its scene, signature's name is Playfair capitals in a one-line plate, the hue guard on the grounds,
  // and the one-photo cases play the re-blocked films (the frame kit as a photo card). Was a6135a05 / 397e1eda.
  // Re-pinned for the depth camera (docs/_snap/depth, on purpose): full-bleed photo scenes are depth scenes, the stage gets relief, reflection and family sweeps. Was 8d7b4632 / ca15f03e.
  assert.equal(
    sha(buildRaw()),
    "94388e52c52765ce2a771c4e70604db17b9e09537dda274f17961fb0495e2bb0",
  );
  const cases = [AI, [null, AI[1], AI[2]], [null, null, null]].flatMap((ai) =>
    [1, 6].map((n) => buildRaw({ ai, photos: photos(n) })),
  );
  // Re-pinned for LOOK V2, work package B: one or two sources (here: no AI shot and one photo) play the cut's
  // one-photo film (the frame kit: no cut-out) instead of crops of the photo. The single build above did not
  // move, and with the route forced back to "photo" this set still hashed 5405a73e (checked once).
  // Re-pinned for LOOK V2, work package C (12, F6): two framings of one picture in a row join with a hard cut
  // or are one shot (the one-photo cases here). The single build above did not move, and with that rule
  // switched off this set still hashed 5a5a65d8 (checked once).
  assert.equal(
    sha(cases),
    "e318315bd135dd462dd4c4b4b08645e976f127c573ed2ad5d8535cef1e18f8f5",
  );
  assert.deepEqual(build({ ratio: "9:16" }), build());
});

for (const ratio of ["4:5", "1:1"])
  for (const { label, input } of CASES)
    test(`${ratio}: no spec problems, texts in the feed band, same photo points: ${label}`, () => {
      const l = ratioLayout(ratio);
      const built = build({ ...input, ratio });
      assert.equal(built.ratio, ratio);
      assert.deepEqual(specProblems(built), []);
      assert.deepEqual(built.scenes.map((s) => s.start), build(input).scenes.map((s) => s.start));
      // The cut's own shots keep their photo points in every shape.
      const tall = { scenes: shots(input) };
      const spec = { scenes: shots({ ...input, ratio }) };
      assert.equal(spec.scenes.length, 13);
      assert.deepEqual(
        spec.scenes.map((s) => [s.start, s.image, s.mode, s.transition]),
        tall.scenes.map((s) => [s.start, s.image, s.mode, s.transition]),
      );
      spec.scenes.forEach((s, i) =>
        s.keys.forEach((k, j) => {
          const w = tall.scenes[i].keys[j];
          assert.deepEqual(
            [k.t, k.x, k.y],
            [w.t, w.x, w.y],
            `scene ${i} key ${j} point`,
          );
          // Our AI shots are rescaled into 1.3 (photos are always given here, so an
          // AI image only plays its own shot).
          const isAi = AI.includes(s.image),
            top = 3;
          if (s.mode === "photo" && isAi)
            assert.ok(k.scale >= 1 && k.scale <= 1.3 + 1e-4, `scene ${i} AI zoom`);
          else if (s.mode === "photo")
            assert.ok(
              Math.abs(k.scale - Math.min(top, w.scale * l.zoom)) < 1e-4,
              `scene ${i} zoom`,
            );
          else
            assert.ok(k.scale > w.scale && k.scale <= 1.4, `scene ${i} dolly`);
        }),
      );
      inBand(built, ratio);
      assertLookTexts(built, ratio);
      const hook = built.texts[0], nine = build(input).texts[0];
      assert.ok(hook.start === 0 && hook.animation === "cut", "the name on frame 0");
      // Feed shapes set the name from the shape's text factor (never under the floor).
      assert.ok(hook.size <= nine.size * 1.05 && hook.size >= 0.04);
    });

test("feed shapes: long names stay within two lines and the band", () => {
  const name =
    "Organik soğuk sıkım lavanta yağı, cam damlalıklı şişe 50 ml".slice(0, 60);
  for (const ratio of ["4:5", "1:1"]) {
    const spec = build({ name, price: "1.249,90 TL", ratio });
    assert.deepEqual(specProblems(spec), [], ratio);
    inBand(spec, ratio);
    assertLookTexts(spec, ratio);
    assert.ok(spec.texts.some((t) => t.text === "1.249,90 TL"), ratio);
  }
});

