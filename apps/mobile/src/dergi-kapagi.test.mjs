// Run with: node --test apps/mobile/src/*.test.mjs
// "Dergi kapağı" (docs/superpowers/specs/2026-11-24-dergi-kapagi.md): the pure builder and layout,
// the validators for the new spec fields, and source guards for the Swift and the screens
// (Swift is not compiled here, so its source is checked as text).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  BORDO,
  COVER_DURATION,
  COVER_STILL_TIME,
  KREM,
  buildCoverSpec,
  coverLayout,
  coverMode,
  frameToPhoto,
  gridShare,
  inkContrast,
  photoToFrame,
  pickInk,
} from "./recipes/dergi-kapagi.ts";
import { RECIPES } from "./recipes/index.ts";
import { EDITORIAL_CUTS, buildEditorialSpec as buildRawSpec } from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import { buildRecipeSpec } from "./recipes/build.ts";
import {
  FONT_SAMPLE_FAMILY,
  FONT_SIZE_FACTOR,
  FONT_STYLES,
  TEMPLATES,
  buildSpec,
  poseAt,
  specProblems,
} from "./product-templates.ts";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const RATIOS = ["4:5", "9:16", "1:1"];

/** A 16 x 20 grid with a head blob (rows 3-7, cols 6-9) and shoulders below (rows 8-19, cols 3-12). */
function personGrid() {
  const grid = new Array(16 * 20).fill(0);
  const luma = new Array(16 * 20).fill(0.6);
  for (let row = 0; row < 20; row++)
    for (let col = 0; col < 16; col++) {
      const head = row >= 3 && row <= 7 && col >= 6 && col <= 9;
      const body = row >= 8 && col >= 3 && col <= 12;
      if (head || body) {
        grid[row * 16 + col] = 1;
        luma[row * 16 + col] = -1;
      }
    }
  return { grid, luma };
}

function subject(over = {}) {
  const { grid, luma } = personGrid();
  return {
    uri: "file:///cache/mask.png",
    width: 1500,
    height: 2000,
    method: "instance",
    plainEdge: 0,
    instances: 1,
    top: 0.15,
    bottom: 1,
    left: 0.19,
    right: 0.81,
    coverage: 0.5,
    grid,
    luma,
    ...over,
  };
}

const BASE = {
  photo: "file:///cache/photo.jpg",
  cutout: "file:///cache/cutout.png",
  photoSize: { width: 3000, height: 4000 },
  cutoutSize: { width: 900, height: 1200 },
  title: "elbise",
  kicker: "Yeni sezon",
  price: "1.299 TL",
  cta: "Hemen al",
  brand: "Lavanta",
  ratio: "4:5",
  mode: "photo",
  date: new Date(2026, 11, 3),
  quality: "1080p",
  watermark: false,
};
const make = (over = {}, motion = false, subj = subject()) =>
  buildCoverSpec({ ...BASE, ...over }, subj, { motion });

test("T1: every ratio x mode x output is a valid spec", () => {
  for (const ratio of RATIOS)
    for (const mode of ["photo", "product"])
      for (const motion of [false, true]) {
        const built = make({ ratio, mode }, motion);
        assert.deepEqual(specProblems(built.spec), [], `${ratio} ${mode} ${motion}`);
        assert.equal(built.mode, mode);
        assert.equal(built.spec.ratio, ratio);
        assert.equal(built.spec.duration, COVER_DURATION);
      }
});

test("T2: never more than 6 texts; the still has no CTA", () => {
  for (const ratio of RATIOS) {
    const still = make({ ratio });
    assert.ok(still.spec.texts.length <= 5, ratio);
    assert.ok(!still.spec.texts.some((t) => t.text === "Hemen al"), ratio);
    const reel = make({ ratio }, true);
    assert.ok(reel.spec.texts.length <= 6, ratio);
  }
  assert.equal(make({ ratio: "4:5" }, true).spec.texts.length, 6);
  assert.equal(make({ ratio: "9:16" }, true).spec.texts.length, 6);
  assert.equal(make({ ratio: "9:16" }).spec.texts.length, 5);
});

test("T3: the title fits its width and sits behind; the spine reads bottom to top", () => {
  for (const ratio of RATIOS)
    for (const mode of ["photo", "product"]) {
      const built = make({ ratio, mode });
      const title = built.spec.texts[0];
      assert.ok(title.fitWidth >= 0.3 && title.fitWidth <= 0.96);
      assert.ok(title.size <= 0.45);
      assert.equal(title.behind, built.layout === "behind");
      const spine = built.spec.texts.find((t) => t.rotation !== undefined);
      assert.equal(spine.rotation, -90);
      assert.equal(spine.font, "modern");
      assert.ok(spine.x <= 0.06);
    }
});

test("T4: photoToFrame matches the hand-worked numbers and frameToPhoto inverts it", () => {
  // 3000x4000 in 1080x1350 at zoom 1.04, photo point y 0.3: fill 0.3744, 1123.2 x 1497.6,
  // y0 = min(0, max(-147.6, 675 - 449.28)) = 0, x0 = min(0, max(-43.2, -21.6)) = -21.6.
  const photo = { width: 3000, height: 4000 },
    frame = { width: 1080, height: 1350 },
    view = { zoom: 1.04, x: 0.5, y: 0.3 };
  const mid = photoToFrame(photo, frame, view, { x: 0.5, y: 0.5 });
  assert.ok(Math.abs(mid.x - 0.5) < 1e-9);
  assert.ok(Math.abs(mid.y - 748.8 / 1350) < 1e-9);
  const p = photoToFrame(photo, frame, view, { x: 0.2, y: 0.1 });
  assert.ok(Math.abs(p.x - (-21.6 + 0.2 * 1123.2) / 1080) < 1e-9);
  assert.ok(Math.abs(p.y - (0.1 * 1497.6) / 1350) < 1e-9);
  for (const [x, y] of [[0, 0], [0.31, 0.77], [1, 1]]) {
    const back = frameToPhoto(photo, frame, view, photoToFrame(photo, frame, view, { x, y }));
    assert.ok(Math.abs(back.x - x) < 1e-9 && Math.abs(back.y - y) < 1e-9);
  }
  // A photo point far down is panned into the frame, kept where the photo covers it.
  const low = photoToFrame(photo, frame, { zoom: 1.04, x: 0.5, y: 0.9 }, { x: 0.5, y: 1 });
  assert.ok(Math.abs(low.y - 1) < 1e-9);
});

test("T5: a head blob hides 8-35 % of the title, the layout is behind", () => {
  for (const ratio of RATIOS) {
    // A photo shot for the frame (a 3:4 photo cropped to 9:16 shows the head far larger).
    const shape = ratio === "9:16" ? { width: 1500, height: 2667 } : {};
    const details = coverLayout({ ...BASE, ratio }, subject(shape));
    assert.equal(details.layout, "behind", ratio);
    assert.ok(details.occlusion >= 0.08 && details.occlusion <= 0.35, `${ratio} ${details.occlusion}`);
    // The title starts above the head and the kicker above the title.
    // (9:16 keeps the title under the Reels top band, so the crown may start higher.)
    if (ratio !== "9:16") assert.ok(details.titleBox.y0 < details.subjectTop, ratio);
    const built = make({ ratio }, false, subject(shape));
    assert.equal(built.spec.scenes[0].mask, "file:///cache/mask.png");
    const kicker = built.spec.texts[1];
    assert.ok(kicker.y < details.titleBox.y0, ratio);
  }
  assert.ok(gridShare(personGrid().grid, { x0: 0, x1: 1, y0: 0, y1: 1 }) > 0.3);
});

test("T6: full-frame subjects, a head at the edge and no subject use the front layout", () => {
  for (const over of [
    { coverage: 0.85 },
    { top: 0.02 },
    { instances: 4 },
  ]) {
    const built = make({}, false, subject(over));
    assert.equal(built.layout, "front", JSON.stringify(over));
    const title = built.spec.texts[0];
    assert.equal(title.behind, false);
    assert.equal(title.shadow, 0.4);
    assert.equal(built.spec.scenes[0].mask, undefined);
    assert.deepEqual(specProblems(built.spec), []);
  }
  const none = make({}, false, null);
  assert.equal(none.layout, "front");
  assert.ok(none.warnings.includes("noSubject"));
  assert.equal(none.spec.texts[0].behind, false);
});

test("T7: two people warn, four or more go to the front", () => {
  assert.ok(make({}, false, subject({ instances: 2 })).warnings.includes("multi"));
  assert.equal(make({}, false, subject({ instances: 2 })).layout, "behind");
  const crowd = make({}, false, subject({ instances: 4 }));
  assert.equal(crowd.layout, "front");
  assert.ok(crowd.warnings.includes("front"));
  assert.ok(make({}, false, subject({ method: "depth" })).warnings.includes("softEdges"));
});

test("T8: a small photo warns lowRes, a big one does not", () => {
  const warn = (size, ratio) =>
    make({ photoSize: size, ratio }, false, subject({ width: size.width, height: size.height }))
      .warnings;
  assert.ok(warn({ width: 600, height: 750 }, "4:5").includes("lowRes"));
  assert.ok(warn({ width: 800, height: 1000 }, "9:16").includes("lowRes"));
  assert.ok(!warn({ width: 3000, height: 4000 }, "4:5").includes("lowRes"));
});

test("T9: Turkish upper case in the title", () => {
  for (const [typed, shown] of [["elbise", "ELBİSE"], ["ılık", "ILIK"], ["şık", "ŞIK"]])
    assert.equal(make({ title: typed }).spec.texts[0].text, shown);
  // A month in the caption is upper case with Turkish letters too.
  assert.ok(make({ caption: "" }).spec.texts.some((t) => t.text === "ARALIK 2026"));
  assert.ok(make({ date: null, caption: "" }).spec.texts.some((t) => t.text === "YENİ KOLEKSİYON"));
});

test("T10: the ink reads on dark, mid and light backdrops (or takes the shadow)", () => {
  for (const luma of [0.15, 0.5, 0.85]) {
    const { ink, shadow } = pickInk(luma);
    assert.ok(shadow || inkContrast(ink, luma) >= 3, String(luma));
  }
  assert.equal(pickInk(0.15).ink, KREM);
  assert.equal(pickInk(0.85).ink, BORDO);
});

test("T11: copy guard: no third-party wording; the AI kicker only for AI photos", () => {
  for (const ratio of RATIOS)
    for (const motion of [false, true])
      for (const mode of ["photo", "product"]) {
        const blank = make({ ratio, mode, title: "", kicker: "", caption: "", brand: "", price: "", cta: "" }, motion);
        const text = blank.spec.texts.map((t) => t.text).join(" | ");
        assert.ok(!/NORDE|N°|CREATIVE/i.test(text), text);
        assert.ok(!/Yapay zek/.test(text), text);
      }
  const ai = make({ kicker: "", aiPhoto: true });
  assert.ok(ai.spec.texts.some((t) => /Yapay zekâ/.test(t.text)));
  const plain = make({ kicker: "", aiPhoto: false });
  assert.ok(!plain.spec.texts.some((t) => /Yapay zek/.test(t.text)));
});

test("T12: the Reel pushes to the very end, the title drifts, texts come in order", () => {
  for (const ratio of ["9:16", "4:5"]) {
    const reel = make({ ratio }, true).spec;
    assert.equal(reel.duration, 8);
    const keys = reel.scenes[0].keys;
    assert.equal(keys.length, 2);
    assert.notEqual(poseAt(keys, 6).scale, poseAt(keys, 8).scale);
    assert.ok(poseAt(keys, 8).scale > poseAt(keys, 0).scale * 1.09);
    assert.equal(reel.texts[0].animation, "drift");
    // Room for the +-0.08 W drift: the title edge stays inside the frame.
    assert.ok(0.5 + reel.texts[0].fitWidth / 2 + 0.08 <= 1.0001);
    assert.equal(reel.leaks.length, 1);
    const starts = ["Yeni sezon", "ARALIK 2026", "LAVANTA · 2026", "1.299 TL", "Hemen al"].map(
      (text) => reel.texts.find((t) => t.text === text).start,
    );
    assert.deepEqual(starts, [1.2, 1.8, 2.2, 3, 6]);
    assert.equal(reel.texts[0].start, 0.4);
  }
  // The still shows the cover without motion: one key, texts from 0.
  const still = make().spec;
  assert.equal(still.scenes[0].keys.length, 1);
  assert.ok(still.texts.every((t) => t.start === 0 && t.animation === "fade"));
  assert.equal(still.leaks, undefined);
  assert.ok(COVER_STILL_TIME > 0.5 && COVER_STILL_TIME < COVER_DURATION);
  // The product path pushes by the camera.
  assert.equal(make({ mode: "product" }, true).spec.camera.zoomTo, 1.1);
});

test("T13: specProblems checks the new fields", () => {
  const good = make().spec;
  const text = (over) => ({ ...good, texts: [{ ...good.texts[0], ...over }, ...good.texts.slice(1)] });
  assert.deepEqual(specProblems(good), []);
  assert.ok(specProblems(text({ rotation: 120 })).length > 0);
  assert.ok(specProblems(text({ fitWidth: 0.2 })).length > 0);
  assert.ok(specProblems(text({ fitWidth: 0.99 })).length > 0);
  assert.ok(specProblems(text({ fitWidth: undefined, size: 0.4 })).length > 0);
  assert.ok(specProblems(text({ behind: "yes" })).length > 0);
  assert.deepEqual(specProblems(text({ animation: "drift", font: "italic", rotation: -90 })), []);
  assert.ok(specProblems(text({ fitWidth: 0.9, size: 0.45 })).length === 0);
  // Behind texts need at most one scene.
  const two = { ...good, scenes: [good.scenes[0], { ...good.scenes[0], start: 3 }] };
  assert.ok(specProblems(two).includes("behind scenes"));
  // A mask only belongs to a photo scene and must not be empty.
  const depth = { ...good, scenes: [{ ...good.scenes[0], mode: "depth" }] };
  assert.ok(specProblems(depth).includes("scene mask"));
  const empty = { ...good, scenes: [{ ...good.scenes[0], mask: "" }] };
  assert.ok(specProblems(empty).includes("scene mask"));
  assert.ok(specProblems({ ...good, look: { ...good.look, filmGrain: 2 } }).includes("look"));
  assert.ok(FONT_STYLES.some((f) => f.id === "italic"));
  assert.equal(FONT_SIZE_FACTOR.italic, 1.02);
  assert.equal(FONT_SAMPLE_FAMILY.italic, "PlayfairDisplay-MediumItalic");
});

test("T14: old native builds never see the template", () => {
  assert.match(read("./product.ts"), /export function hasSubjectMask\(\): boolean \{\s*return typeof native\?\.subjectMask === "function";/);
  const screen = read("../app/cover.tsx");
  // The screen refuses to build without the native function.
  assert.ok(screen.indexOf("hasSubjectMask()") !== -1);
  assert.ok(screen.indexOf("hasSubjectMask()") < screen.indexOf("buildCoverSpec("));
  const gallery = read("./studio/template-gallery.tsx");
  assert.match(gallery, /hasSubjectMask\(\)/);
});

test("T15: no existing builder emits the new fields", () => {
  const bad = (spec, label) => {
    for (const t of spec.texts) {
      assert.equal(t.behind, undefined, label);
      assert.equal(t.rotation, undefined, label);
      assert.equal(t.fitWidth, undefined, label);
      assert.notEqual(t.animation, "drift", label);
      assert.notEqual(t.font, "italic", label);
    }
    assert.equal(spec.look?.filmGrain, undefined, label);
    for (const s of spec.scenes ?? []) assert.equal(s.mask, undefined, label);
  };
  for (const ratio of RATIOS) {
    for (const template of TEMPLATES)
      bad(
        buildSpec({
          template: template.id,
          palette: "ivory",
          product: "file:///p.png",
          headline: "Lavanta Yağı",
          price: "349 TL",
          badge: "Yeni",
          cta: "Hemen al",
          quality: "720p",
          watermark: true,
          music: null,
          ratio,
        }),
        template.id + ratio,
      );
    for (const recipe of RECIPES)
      bad(
        buildRecipeSpec(recipe, {
          photos: ["file:///a.jpg", "file:///b.jpg"],
          cutouts: ["file:///a.png", "file:///b.png"],
          name: "Lavanta Yağı",
          price: "349 TL",
          oldPrice: "449 TL",
          badge: "Yeni",
          cta: "Hemen al",
          palette: "ivory",
          ratio,
          quality: "720p",
        }),
        recipe.id + ratio,
      );
    for (const cut of EDITORIAL_CUTS)
      bad(
        buildEditorialSpec(
          {
            ai: ["a.jpg", "b.jpg", "c.jpg"],
            photos: ["p1.jpg", "p2.jpg"],
            cutouts: [],
            name: "Lavanta Yağı",
            price: "349 TL",
            palette: "ivory",
            music: null,
            watermark: true,
            quality: "720p",
            ratio,
          },
          cut,
        ),
        cut.id + ratio,
      );
  }
});

test("mode: Ürün only on a plain backdrop (not a person) and when a cut-out exists", () => {
  assert.equal(coverMode({ method: "color", plainEdge: 0.9 }, true), "product");
  assert.equal(coverMode({ method: "color", plainEdge: 0.5 }, true), "photo");
  assert.equal(coverMode({ method: "instance", plainEdge: 0 }, true), "photo");
  assert.equal(coverMode({ method: "instance", plainEdge: 0.9 }, true), "product");
  assert.equal(coverMode({ method: "person", plainEdge: 0.95 }, true), "photo");
  assert.equal(coverMode({ method: "instance", plainEdge: 0.9 }, true), "product");
  assert.equal(coverMode({ method: "person", plainEdge: 0.95 }, true), "photo");
  assert.equal(coverMode({ method: "color", plainEdge: 0.9 }, false), "photo");
  assert.equal(coverMode(null, true), "photo");
  // Without a cut-out the product mode falls back to the photo mode.
  assert.equal(make({ mode: "product", cutout: null }).mode, "photo");
});

test("swift: the engine and the module carry the cover pieces", () => {
  const swift = read("../modules/karevia-editor/ios/KareviaProductModule.swift");
  const subjectSwift = read("../modules/karevia-editor/ios/KareviaSubject.swift");
  for (const needle of [
    '@Field var behind: Bool = false',
    '@Field var rotation: Double = 0',
    '@Field var fitWidth: Double = 0',
    '@Field var mask: String = ""',
    '@Field var filmGrain: Double = 0',
    'AsyncFunction("subjectMask")',
    "static func photoPlacement(",
    "static func drawPhotoForeground(",
    "static func drawTexts(",
    "static func drawGrain(",
    "static func drawPlaced(",
    "static func plainBackgroundMask(",
    'case "italic": return "PlayfairDisplay-MediumItalic"',
    '"PlayfairDisplay_500Medium_Italic"',
    'case "drift":',
    "product-subject-none",
  ])
    assert.ok(swift.includes(needle), needle);
  assert.match(swift, /text\.fitWidth > 0 \? 0\.45 : 0\.2/);
  assert.match(swift, /abs\(text\.rotation\) <= 90/);
  assert.match(subjectSwift, /VNGenerateForegroundInstanceMaskRequest/);
  assert.match(subjectSwift, /generateScaledMaskForImage\(\s*forInstances:/);
  assert.match(subjectSwift, /VNGeneratePersonSegmentationRequest/);
  // The behind pass: texts under the subject, grade after, grain last.
  const frame = swift.slice(swift.indexOf("static func drawScenesFrame("));
  assert.ok(frame.indexOf("drawPhotoForeground(") < frame.indexOf("applyGrade(ctx: ctx"));
  assert.ok(frame.indexOf("drawGrain(") > frame.indexOf("for (i, text) in video.texts.enumerated()"));
  // The font file ships and its license text covers it.
  assert.ok(readFileSync(new URL("../modules/karevia-editor/ios/fonts/PlayfairDisplay_500Medium_Italic.ttf", import.meta.url)).length > 100000);
  assert.match(read("./licenses.ts"), /Playfair Display \(Medium, Medium Italic, Bold\)/);
});

test("cover screen: Pro gate, cancel clean-up and the QA path", () => {
  const cover = readFileSync(new URL("../app/cover.tsx", import.meta.url), "utf8");
  // Both exports go through the paywall gate like create.tsx; nothing calls them straight from a button.
  assert.match(cover, /gated\("image"\)/);
  assert.match(cover, /gated\("video"\)/);
  assert.match(cover, /offerAfterPurchase\(/);
  assert.match(cover, /openPaywall\(router, kind/);
  assert.doesNotMatch(cover, /onPress=\{\(\) => void (saveCover|makeReel)\(\)\}/);
  // A cancelled render's clip is removed and says "Video iptal edildi.".
  assert.match(cover, /removeClip\(clip\)/);
  assert.match(cover, /Video iptal edildi\./);
  assert.match(cover, /createRenderWatchdog\(/);
  // Both actions and their notices are pinned under the form (run 46: below the fold, never seen).
  assert.match(cover, /footer=\{actions\}/);
  assert.ok(cover.indexOf('testID="cover-save"') < cover.indexOf("footer={actions}"));
  // QA: forced mask method, control still, the flow and the CI input.
  assert.match(cover, /makeSubjectMask\(photo, QA_MASK \?\? "auto"\)/);
  assert.match(readFileSync(new URL("./config.ts", import.meta.url), "utf8"), /EXPO_PUBLIC_QA_COVER_CONTROL/);
  assert.match(readFileSync(new URL("../.maestro/qa-cover.yaml", import.meta.url), "utf8"), /id: "cover-save"/);
  assert.match(readFileSync(new URL("../../../.github/workflows/qa-flow.yml", import.meta.url), "utf8"), /EXPO_PUBLIC_QA_COVER: /);
});
