import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { EDITORIAL_GRADE, buildEditorialSpec } from "./recipes/editorial.ts";
import {
  FEED_BAND,
  estimateLines,
  ratioLayout,
  textHalfHeight,
} from "./recipes/build.ts";
import { specProblems } from "./product-templates.ts";

// docs/hedef/yeni-video-v2/shotlist.md
const STARTS = [0, 2, 3, 3.75, 4.75, 5.5, 6.5, 7.25, 8, 8.5, 9, 10, 11.25];
const AI = ["ai-context.jpg", "ai-hand.jpg", "ai-macro.jpg"];
const photos = (n) => Array.from({ length: n }, (_, i) => `photo-${i}.jpg`);

const build = (over = {}) =>
  buildEditorialSpec({
    ai: AI,
    photos: photos(2),
    cutouts: [],
    name: "Lavanta Yağı",
    price: "349 TL",
    palette: "ivory",
    music: { uri: "song.m4a", volume: 0.8 },
    watermark: true,
    quality: "1080p",
    ...over,
  });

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

test("13 scenes on the target timings, 9:16, 13 s at 30 fps", () => {
  const spec = build();
  assert.equal(spec.scenes.length, 13);
  assert.deepEqual(
    spec.scenes.map((s) => s.start),
    STARTS,
  );
  assert.equal(spec.duration, 13);
  assert.equal(spec.fps, 30);
  assert.equal(spec.ratio, "9:16");
});

test("all AI shots: sources and crops follow the shot list", () => {
  const spec = build();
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
    const spec = build(input);
    assert.deepEqual(specProblems(spec), []);
    assert.equal(spec.scenes.length, 13);
    assert.ok(new Set(spec.scenes.map((s) => s.image)).size <= 16);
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
  const spec = build();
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
  const spec = build();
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
    const spec = build({ ratio });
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

test("shot 1 is a little darker for the title, the hero keeps 0.1", () => {
  const spec = build();
  assert.equal(spec.scenes[0].shade, 0.16);
  assert.equal(spec.scenes[12].shade, 0.1);
  assert.ok(spec.scenes.slice(1, 12).every((s) => s.shade === undefined));
});

test("blur into shot 9, flash at 9.0 s, hard cuts elsewhere", () => {
  const spec = build();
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

test("texts: title in the first 2.2 s, end lockup (name + small price) after 11 s, nothing else", () => {
  const spec = build();
  assert.equal(spec.texts.length, 3);
  const [title, end, price] = spec.texts;
  assert.equal(title.text, "Lavanta Yağı");
  assert.equal(title.font, "editorial");
  assert.ok(title.start >= 0 && title.end <= 2.2);
  assert.equal(end.text, "Lavanta Yağı");
  assert.equal(end.font, "editorial");
  assert.ok(end.start >= 11 && end.end === 13);
  assert.ok(end.size >= 0.1, "title class");
  assert.equal(price.text, "349 TL");
  assert.ok(price.size < end.size / 2 && price.y > end.y);
  assert.deepEqual([price.start, price.end], [end.start, end.end]);
  const noPrice = build({ price: "" }).texts;
  assert.deepEqual(noPrice.map((t) => t.text), ["Lavanta Yağı", "Lavanta Yağı"]);
  // No name: the price alone takes the lockup.
  assert.deepEqual(build({ name: "" }).texts.map((t) => t.text), ["349 TL"]);
});

test("long names stay within two lines", () => {
  const name =
    "Organik soğuk sıkım lavanta yağı, cam damlalıklı şişe 50 ml".slice(0, 60);
  const spec = build({ name, price: "1.249,90 TL" });
  assert.deepEqual(specProblems(spec), []);
  for (const t of spec.texts)
    assert.ok(estimateLines(t.text, t.size, t.font, t.tracking) <= 2, t.text);
  assert.ok(spec.texts[0].size >= 0.05, "title stays readable");
  // The lockup keeps the price as its own line; the name still fits two lines.
  assert.equal(spec.texts[2].text, "1.249,90 TL", "price survives the length limit");
  assert.equal(spec.texts[1].text.length, 59);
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
  assert.equal(
    sha(build()),
    "1af58f234d6a1385b902183efa95e17af5f35da54569fdf73dba4ae4afe4b576",
  );
  const cases = [AI, [null, AI[1], AI[2]], [null, null, null]].flatMap((ai) =>
    [1, 6].map((n) => build({ ai, photos: photos(n) })),
  );
  assert.equal(
    sha(cases),
    "9de1a312eb1cebbbdabe205789ff7358caa0361dd82337b16195640a051a21dc",
  );
  assert.deepEqual(build({ ratio: "9:16" }), build());
});

for (const ratio of ["4:5", "1:1"])
  for (const { label, input } of CASES)
    test(`${ratio}: no spec problems, texts in the feed band, same photo points: ${label}`, () => {
      const l = ratioLayout(ratio);
      const tall = build(input);
      const spec = build({ ...input, ratio });
      assert.equal(spec.ratio, ratio);
      assert.deepEqual(specProblems(spec), []);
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
      for (const t of spec.texts) {
        const lines = estimateLines(t.text, t.size, t.font, t.tracking);
        const half = textHalfHeight(lines, t.size, false, l.tall);
        assert.ok(lines <= 2, t.text);
        assert.ok(
          t.y - half >= FEED_BAND.top - 1e-9 &&
            t.y + half <= FEED_BAND.bottom + 1e-9,
          `${t.text} at ${t.y}`,
        );
      }
      const [title, end] = spec.texts;
      assert.equal(spec.texts.length, 3);
      assert.ok(title.end <= end.start, "never on screen together");
      assert.equal(
        title.size,
        Math.round(tall.texts[0].size * l.text * 10000) / 10000,
      );
    });

test("feed shapes: long names stay within two lines and the band", () => {
  const name =
    "Organik soğuk sıkım lavanta yağı, cam damlalıklı şişe 50 ml".slice(0, 60);
  for (const ratio of ["4:5", "1:1"]) {
    const l = ratioLayout(ratio);
    const spec = build({ name, price: "1.249,90 TL", ratio });
    assert.deepEqual(specProblems(spec), [], ratio);
    for (const t of spec.texts) {
      const lines = estimateLines(t.text, t.size, t.font, t.tracking);
      assert.ok(lines <= 2, `${ratio} ${t.text}`);
      const half = textHalfHeight(lines, t.size, false, l.tall);
      assert.ok(
        t.y - half >= FEED_BAND.top - 1e-9 &&
          t.y + half <= FEED_BAND.bottom + 1e-9,
        ratio,
      );
    }
    assert.ok(
      spec.texts[0].size >= 0.05 * l.text,
      `${ratio} title stays readable`,
    );
    assert.equal(spec.texts[2].text, "1.249,90 TL", ratio);
  }
});
