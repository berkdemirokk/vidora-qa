// LOOK V2, work package C (docs/look-v2/LOOK-V2.md sections 12-14): the rules laid over every
// cut's own shot list with full material (F5-F7, captions), neden's reasons, the season kicker,
// the posters, and the key points in a draft. The re-authored cuts' own scene lists are tested in
// cuts-integrate.test.mjs (vitrin, kaydirma, yorum), cuts-karusel.test.mjs and cuts-kanit.test.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setSprint4Native, textCap } from "./native-gate.ts";
import { specProblems } from "./product-templates.ts";
import { luminance } from "./recipes/build.ts";
import {
  EDITORIAL_CUTS,
  buildEditorialSpec as buildRawSpec,
  cleanLines,
  cutById,
  cutDuration,
  cutWindows,
  editorialRoute,
  posterTime,
} from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import { contrast, endAt, photoZoom } from "./recipes/look.ts";
import { REASONS_FILM, stageFilm } from "./recipes/stage.ts";
import { SEASON_PACKS, dressSpec, seasonById, seasonKicker } from "./seasons.ts";
import { assertInBand, assertLookTexts, isStage } from "./test-support/look-v2.mjs";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const AI = ["ai-context.jpg", "ai-hand.jpg", "ai-macro.jpg"];
const BASE = {
  ai: AI,
  photos: ["photo-0.jpg", "photo-1.jpg", "photo-2.jpg"],
  cutouts: ["cutout.png"],
  name: "Lavanta Yağı",
  price: "349 TL",
  oldPrice: "449 TL",
  cta: "Hemen sipariş ver",
  palette: "blush",
  music: null,
  watermark: false,
  quality: "720p",
};
const RATIOS = ["9:16", "4:5", "1:1"];
const LINES = ["Soğuk sıkım, katkısız", "%100 doğal içerik", "Cam şişede, 50 ml damlalıklı"];
const build = (cut, over = {}) => buildEditorialSpec({ ...BASE, ...over }, typeof cut === "string" ? cutById(cut) : cut);
const withGate = (on, fn) => {
  setSprint4Native(on);
  try {
    return fn();
  } finally {
    setSprint4Native(false);
  }
};
const lens = (spec) => spec.scenes.map((s, i) => (spec.scenes[i + 1]?.start ?? spec.duration) - s.start);
const full = (s) => s.mode === "photo" || s.mode === "depth";
const strobe = (t) => t.end - t.start <= 0.1;

test("full material (12, F6-F7): no dissolve between two framings of one picture, no picture full frame a third time, only pills over pictures", () => {
  for (const s4 of [false, true])
    withGate(s4, () => {
      for (const cut of EDITORIAL_CUTS.filter((c) => !c.needs || s4))
        for (const ratio of RATIOS)
          // Three photos + three AI shots; one photo + two AI shots (the photo stands in for the third).
          for (const over of [{}, { photos: ["photo-0.jpg"], ai: [AI[0], AI[1], null] }]) {
            const spec = build(cut, { ratio, ...over });
            const tag = `${cut.id} ${ratio} s4=${s4} ${over.photos ? "1+2" : "3+3"}`;
            assert.deepEqual(specProblems(spec), [], tag);
            assertLookTexts(spec, tag);
            // (a fitted display line of the next build is set on its capitals, tighter than the estimator's line box)
            if (!s4) assertInBand(spec, tag);
            const times = new Map();
            spec.scenes.forEach((s, i) => {
              if (!full(s)) return;
              times.set(s.image, (times.get(s.image) ?? 0) + 1);
              const prev = spec.scenes[i - 1];
              if (prev && full(prev) && prev.image === s.image) {
                assert.equal(s.transition.kind, "cut", `${tag} scene ${s.start}: ${s.transition.kind} between two framings of ${s.image}`);
                if (s.mode === "photo" && prev.mode === "photo") {
                  const a = prev.keys.at(-1).scale, b = s.keys[0].scale;
                  assert.ok(Math.max(a, b) / Math.min(a, b) >= 1.6 - 1e-6, `${tag} scene ${s.start}: the same framing again (${a} to ${b})`);
                }
              }
            });
            for (const [image, n] of times) assert.ok(n <= 2, `${tag} ${image} is full frame ${n} times`);
            // Over a photo, a depth, a cards, a grid, a split or a carousel scene every text is a pill or a plate.
            spec.scenes.forEach((scene, i) => {
              if (scene.mode === "cutout") return;
              const end = spec.scenes[i + 1]?.start ?? spec.duration;
              for (const t of spec.texts)
                if (!strobe(t) && t.start < end - 0.05 && t.end > scene.start + 0.05) assert.ok(t.fill, `${tag} "${t.text}" plain over a ${scene.mode} scene`);
            });
            // A pose scene (a picture's third turn) stands on a ground the price chip reads on, never the neighbour's.
            spec.scenes.forEach((scene, i) => {
              if (!isStage(scene)) return;
              const prev = spec.scenes[i - 1];
              if (prev && isStage(prev) && !prev.background.split && !scene.background.split && scene.keys.length === 2 && i < spec.scenes.length - 1)
                assert.notEqual(scene.background.top, prev.background.top, `${tag} scene ${scene.start} shares its neighbour's ground`);
            });
            // No pure black ground (run 46: karusel).
            for (const s of spec.scenes) if (s.background && s.mode !== "cutout") assert.ok(luminance(s.background.top) >= 0.7, `${tag} ${s.mode} ground ${s.background.top}`);
          }
    });
});

test("full material (12, F5): a seller photo never plays closer than it stays sharp; one too small for the frame gives its slot to the cut-out", () => {
  const frame = { width: 1080, height: 1920 };
  const small = { width: 1000, height: 1000 }, large = { width: 3024, height: 4032 };
  assert.ok(photoZoom(small, frame) < 1 && photoZoom(large, frame) === 1.5);
  for (const cut of EDITORIAL_CUTS.filter((c) => !c.needs && c.id !== "karusel")) {
    const sharp = build(cut, { quality: "1080p", sizes: { photos: [large, large, large], cutout: { width: 900, height: 1200 } } });
    for (const s of sharp.scenes)
      if (s.mode === "photo" && BASE.photos.includes(s.image)) for (const k of s.keys) assert.ok(k.scale <= 1.5 + 1e-6, `${cut.id} ${s.start}: zoom ${k.scale}`);
    const soft = build(cut, { quality: "1080p", sizes: { photos: [small, small, small], cutout: { width: 900, height: 1200 } } });
    assert.deepEqual(specProblems(soft), [], cut.id);
    // (the hook's own picture under its plate stays: it is the frame kit's floor, not a zoomed shot)
    for (const s of soft.scenes.slice(1)) assert.ok(!(full(s) && BASE.photos.includes(s.image)), `${cut.id} ${s.start}: a 1000 px photo full frame at 1080p`);
  }
  // Without sizes nothing is capped (EditorialInput.sizes: absent = no caps).
  assert.ok(build("signature").scenes.some((s) => s.mode === "photo" && s.keys.some((k) => k.scale > 1.5)));
});

test("the carousel can recover every selected photo even with three generated shots", () => {
  withGate(true, () => {
    for (let n = 3; n <= 8; n++)
      for (const ai of [AI, []]) {
        const photos = Array.from({ length: n }, (_, i) => "original-" + i + ".jpg");
        const spec = build("karusel", { photos, ai, independent: n });
        assert.deepEqual(specProblems(spec), []);
        const cards = spec.scenes[0].images;
        for (const uri of photos) assert.ok(cards.includes(uri), uri);
        assert.deepEqual(cards.filter((uri) => photos.includes(uri)).slice(0, n), photos);
        assert.ok(cards.every((uri, i) => cards[(i + 1) % cards.length] !== uri));
      }
  });
});

test("neden (13): with the seller's three lines the reasons film on the next build; none on 1.2.0; no bare numerals without them", () => {
  const neden = cutById("neden");
  assert.equal(neden.notes, undefined, "no bare 1 2 3 in the cut's data");
  assert.deepEqual(cleanLines([" a ", "", "b".repeat(40), "c", "d"]), ["a", "b".repeat(28), "c"]);
  const numerals = (spec) => spec.texts.filter((t) => /^[123]$/.test(t.text));
  // 1.2.0: the six texts have no place for the reasons; the cut plays as without them.
  assert.deepEqual(build(neden, { lines: LINES }), build(neden));
  assert.equal(numerals(build(neden, { lines: LINES })).length, 0);
  withGate(true, () => {
    assert.equal(textCap(), 12);
    assert.equal(stageFilm("neden", LINES, true), REASONS_FILM);
    assert.notEqual(stageFilm("neden", LINES.slice(0, 2), true), REASONS_FILM);
    assert.notEqual(stageFilm("stok", LINES, true), REASONS_FILM);
    // Without three lines: the shot list, and no numeral.
    for (const lines of [undefined, [], LINES.slice(0, 2)]) {
      const spec = build(neden, { lines });
      assert.equal(numerals(spec).length, 0);
      assert.equal(editorialRoute({ ...BASE, lines }, neden).route, "photo");
    }
    for (const ratio of RATIOS)
      for (const kick of [{}, seasonKicker(seasonById("ramazan"))]) {
        const input = { ...BASE, ratio, lines: LINES, ...kick };
        assert.equal(editorialRoute(input, neden).route, "stage");
        const spec = buildEditorialSpec(input, neden);
        const tag = `neden ${ratio} ${kick.kicker ? "ramazan" : ""}`;
        assert.deepEqual(specProblems(spec), [], tag);
        assertLookTexts(spec, tag);
        assertInBand(spec, tag);
        assert.ok(spec.texts.length <= 12, tag);
        // Hook, price at 20 %, three reasons on alternating dark grounds, end card (10.6).
        assert.deepEqual(spec.scenes.map((s) => s.start), [0, 1.8, 4.2, 6, 7.8, 9.6], tag);
        assert.ok(spec.scenes.every(isStage), tag);
        const hero = spec.texts.find((t) => t.text === "349 TL" && t.size >= 0.1 && t.start < 9.6);
        // (0.3 s into its scene)
        assert.deepEqual([hero.start, hero.end], [2.1, 4.2], tag);
        const reasons = spec.scenes.slice(2, 5);
        assert.ok(reasons[0].background.top !== reasons[1].background.top && reasons[0].background.top === reasons[2].background.top, tag);
        const nums = numerals(spec);
        assert.deepEqual(nums.map((t) => [t.text, t.start, t.end]), [["1", 4.2, 6], ["2", 6, 7.8], ["3", 7.8, 9.6]], tag);
        LINES.forEach((line, i) => {
          const t = spec.texts.find((x) => x.text === line);
          assert.ok(t, `${tag} reason ${i + 1}`);
          assert.ok(t.start >= nums[i].start && t.end === nums[i].end, tag);
          // Both plain and light on the dark ground, the numeral in the family's NUMBER face.
          const ground = reasons[i].background.top;
          for (const x of [t, nums[i]]) assert.ok(!x.fill && contrast(x.color, ground) >= 4.5, `${tag} ${x.text} on ${ground}`);
          assert.deepEqual([nums[i].font, nums[i].size >= 0.13], ["impact", true], tag);
          // One layout for all three: beside the numeral or under it.
          assert.equal(t.y === nums[i].y, spec.texts.find((x) => x.text === LINES[0]).y === nums[0].y, tag);
        });
        // The product never stands in the reasons' type.
        for (const s of reasons) assert.ok(s.keys.every((k) => k.y - k.scale / 2 >= nums[0].y), tag);
      }
    // A cut-out that cannot carry the film: the shot list, no numeral.
    assert.equal(numerals(build(neden, { lines: LINES, cutouts: [] })).length, 0);
  });
});

test("key points as captions (12, F2): a plate on a shot that declares a free band, next build only, never plain", () => {
  const zoned = EDITORIAL_CUTS.filter((c) => c.shots.some((s) => s.zone));
  assert.deepEqual(zoned.map((c) => c.id), ["detay", "kutu"]);
  // A free top band: a context shot framed high (the camera looks up, the product sits low).
  for (const cut of zoned) for (const s of cut.shots) if (s.zone) assert.deepEqual([s.zone, s.source, s.crop.y <= 0.45], ["top", "context", true], cut.id);
  for (const cut of EDITORIAL_CUTS) for (const s of cut.shots) if (s.zone) assert.notEqual(s.source, "photo", `${cut.id}: only an AI shot's composition is known`);
  for (const cut of zoned) {
    assert.ok(!build(cut, { lines: LINES }).texts.some((t) => LINES.includes(t.text)), `${cut.id} on 1.2.0`);
    if (cut.id === "neden") continue; // its three lines are the reasons film
    withGate(true, () => {
      // (no old price: a caption takes a place the offer leaves free)
      const spec = build(cut, { lines: LINES, oldPrice: "" });
      const caps = spec.texts.filter((t) => LINES.includes(t.text));
      assert.ok(caps.length >= 1, `${cut.id} caption`);
      assert.deepEqual(caps.map((t) => t.text), LINES.slice(0, caps.length), "in order");
      for (const t of caps) {
        assert.ok(t.fill && t.size >= 0.04, cut.id);
        const scene = spec.scenes.find((s) => s.start === t.start);
        assert.ok(scene && full(scene) && AI.includes(scene.image), `${cut.id}: on an AI shot`);
      }
      assert.deepEqual(specProblems(spec), [], cut.id);
      assertInBand(spec, cut.id);
    });
  }
});

test("season packs (14): the hook line is a pill above the name on frame 0, once; the leak starts at the first cut; six texts on 1.2.0", () => {
  for (const s4 of [false, true])
    withGate(s4, () => {
      for (const pack of SEASON_PACKS)
        for (const ratio of RATIOS)
          for (const over of [{}, { photos: ["photo-0.jpg"], ai: [null, null, null], independent: 1 }]) {
            const hook = pack.hook.tr;
            const input = { ...BASE, ratio, palette: pack.palette, ...over, ...seasonKicker(pack, hook) };
            const spec = dressSpec(buildEditorialSpec(input, cutById(pack.cut)), pack, "tr", hook);
            const tag = `${pack.id} ${ratio} s4=${s4} ${over.photos ? "one photo" : "full"}`;
            assert.deepEqual(specProblems(spec), [], tag);
            assert.ok(spec.texts.length <= (s4 ? 12 : 6), `${tag}: ${spec.texts.length} texts`);
            const said = spec.texts.filter((t) => t.text.toLocaleUpperCase("tr") === hook.toLocaleUpperCase("tr"));
            assert.equal(said.length, 1, `${tag}: the hook line ${said.length} times`);
            const [kicker] = said;
            // A pill in the pack's colour on frame 0, to the end of the hook scene, above the name.
            assert.deepEqual([kicker.start, kicker.animation, kicker.fill], [0, "cut", pack.leak.toUpperCase()], tag);
            assert.ok(contrast(kicker.color, kicker.fill) >= 4.5, `${tag}: ${kicker.color} on ${kicker.fill}`);
            assert.ok(spec.scenes.some((s) => Math.abs(s.start - kicker.end) < 1e-6), `${tag}: the kicker ends on a cut (${kicker.end})`);
            const name = spec.texts.find((t) => t !== kicker && t.start === 0 && !/\d/.test(t.text));
            assert.ok(name && kicker.y < name.y, `${tag}: above the name`);
            // The tinted leak: light, and not before the first scene cut (the product keeps its colour on frame 0).
            const leak = spec.leaks.find((l) => l.color === pack.leak);
            assert.ok(leak && leak.strength === 0.3 && leak.start >= spec.scenes[1].start - 1e-6, `${tag}: leak at ${leak?.start}`);
            for (const l of spec.leaks) assert.ok(l.start >= spec.scenes[1].start - 1e-6, tag);
            // Particles: the next build only, half the pack's count, larger.
            assert.deepEqual(spec.particles, s4 ? { ...pack.particles, count: Math.round(pack.particles.count / 2), size: 1.4 } : undefined, tag);
          }
    });
  // A spec built without the kicker (an older caller) still gets the line, as before.
  const pack = SEASON_PACKS[0];
  const legacy = dressSpec(build(pack.cut, { reserve: 1, palette: pack.palette }), pack, "tr");
  assert.equal(legacy.texts.filter((t) => t.text === pack.hook.tr).length, 1);
  // English: the same words in either case count as said ("New Year special" / "NEW YEAR SPECIAL").
  const en = dressSpec(build(pack.cut, { lang: "en", ...seasonKicker(pack, pack.hook.en) }), pack, "en", pack.hook.en);
  assert.equal(en.texts.filter((t) => t.text.toUpperCase() === pack.hook.en.toUpperCase()).length, 1);
  // Wiring: the editor, the Sezon cards and the previewer hand the hook to the builder.
  assert.match(read("../app/create.tsx"), /\.\.\.seasonKicker\(pack, pack \? t\(pack\.hook\.tr, pack\.hook\.en\) : undefined\),/);
  assert.match(read("./gallery-posters.ts"), /editorialSampleSpec\(cut, lang, seasonKicker\(pack, hook\)\)/);
});

test("posters: every cut's moment is one of its own frames, before the end card (18 identical end cards otherwise)", () => {
  withGate(true, () => {
    for (const cut of EDITORIAL_CUTS) {
      assert.ok(cut.poster > 0 && cut.poster < endAt(cut) - 0.2, `${cut.id} poster at ${cut.poster}, end card at ${endAt(cut)}`);
      assert.ok(posterTime(BASE, cut) < cutDuration(cut));
    }
    // The re-authored cuts show their own device: the collage with its plate, the divider half way,
    // the photo card, the cards on their diagonal.
    const at = (id) => {
      const spec = build(id), cut = cutById(id);
      const i = spec.scenes.findLastIndex((s) => s.start <= cut.poster);
      return { scene: spec.scenes[i], spec, t: cut.poster };
    };
    assert.equal(at("vitrin").scene.mode, "grid");
    assert.ok(at("vitrin").spec.texts.some((t) => t.start <= 2.6 && t.end > 2.6 && t.text === "LAVANTA YAĞI" && t.fill));
    assert.equal(at("kaydirma").scene.mode, "split");
    assert.equal(at("karusel").scene.layout, "carousel");
    assert.equal(at("lookbook").scene.mode, "cards");
    assert.equal(at("renk").scene.mode, "cards");
    for (const id of ["yorum", "kanit"]) {
      const { spec, t } = at(id);
      assert.ok(spec.insets[0].start <= t && t < spec.insets[0].end, id);
    }
  });
});

test("the price scene of a cut that places it itself is on its half-beat grid and lands inside 30-56 %", () => {
  for (const cut of EDITORIAL_CUTS.filter((c) => c.priceAt)) {
    const w = cutWindows(cut), half = 30 / cut.bpm, d = cutDuration(cut);
    for (const t of [...w.price, w.landing, w.end]) assert.ok(Math.abs(t / half - Math.round(t / half)) < 1e-3, `${cut.id} ${t} off grid`);
    assert.ok(w.price[1] === w.end && w.price[0] >= w.hook, cut.id);
    assert.ok(w.landing >= 0.3 * d && w.landing <= 0.565 * d, `${cut.id} lands at ${w.landing / d}`);
    // Its shot list has a boundary on each window edge: no shot is cut in two.
    if (cut.shots.length > 1) for (const t of w.price) assert.ok(cut.shots.some((s) => Math.abs(s.start - t) < 1e-3), `${cut.id} no shot starts at ${t}`);
  }
  assert.deepEqual(EDITORIAL_CUTS.filter((c) => c.priceAt).map((c) => c.id).sort(), ["kanit", "karusel", "kaydirma", "renk", "yorum"]);
});

test("a tall product (a bottle) fills the room under the price in a photo-led film (13, signature: no small bottle in an empty room)", () => {
  const sizes = (cutout) => ({ photos: [null, null, null], cutout });
  for (const id of ["signature", "stok", "ritim"]) {
    const w = cutWindows(cutById(id));
    const scale = (cutout) => {
      const scene = build(id, { sizes: sizes(cutout) }).scenes.find((s) => Math.abs(s.start - w.price[0]) < 1e-6);
      assert.ok(isStage(scene), id);
      return Math.max(...scene.keys.map((k) => k.scale));
    };
    const tall = scale({ width: 484, height: 1224 }), square = scale({ width: 1000, height: 1000 });
    assert.ok(tall >= 0.3 && tall <= 0.44 + 1e-6, `${id} tall product at ${tall}`);
    assert.ok(square <= 0.4 + 1e-6, `${id} square product at ${square}`);
  }
});

test("wiring: the key points field and the neden hint show on the next native build only", () => {
  const create = read("../app/create.tsx");
  assert.match(create, /editorial && sprint4Native\(\)\s*\? \{\s*values: lines,/);
  assert.match(create, /cutId === "neden" &&\s*sprint4Native\(\) &&\s*lines\.filter/);
  assert.match(create, /\n\s+lines,\r?\n/);
  const panels = read("./studio/panels.tsx");
  assert.match(panels, /testID: "field-line-" \+ \(i \+ 1\)/);
  assert.match(panels, /maxLength: 28,/);
});

test("lengths: no scene of a full-material film holds for more than the price scene does", () => {
  withGate(true, () => {
    for (const cut of EDITORIAL_CUTS) {
      const spec = build(cut), w = cutWindows(cut);
      lens(spec).forEach((len, i) => {
        const s = spec.scenes[i];
        if (s.start >= w.end - 1e-6 || (s.start >= w.price[0] - 1e-6 && s.start < w.price[1])) return;
        assert.ok(len <= 4.7, `${cut.id} scene ${s.start} holds ${len} s`);
      });
    }
  });
});
