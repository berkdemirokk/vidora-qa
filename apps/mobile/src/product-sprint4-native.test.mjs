// Run with: node --test apps/mobile/src/*.test.mjs
// Sprint 4 native track: split/grid scenes, carousel v2, logo, particles, raised caps.
// Swift is not compiled here, so the Swift side is checked as source text.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildSpec, specProblems, gridCells, TEMPLATES, LIMITS, MAX_INSETS } from "./product-templates.ts";

const mobile = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const swift = readFileSync(path.join(mobile, "modules/karevia-editor/ios/KareviaProductModule.swift"), "utf8");

const base = {
  template: "campaign",
  palette: "noir",
  product: "file:///tmp/product.png",
  headline: "Gül & Amber Eau de Parfum",
  price: "1.249 TL",
  badge: "%30 indirim",
  cta: "Hemen sipariş ver",
  quality: "1080p",
  watermark: false,
  music: null,
};
const scene = (start, over = {}) => ({
  start,
  image: "file:///tmp/s" + start + ".png",
  mode: "photo",
  keys: [],
  transition: { kind: "cut", duration: 0 },
  ...over,
});
const withScenes = (scenes, extra = {}) => ({ ...buildSpec(base), duration: 9, scenes, ...extra });
const u = (n) => Array.from({ length: n }, (_, i) => "file:///tmp/g" + i + ".png");
const at = (over) => specProblems(withScenes([scene(0), scene(4, over)]));

test("caps: 24 texts (LOOK V2 build; a builder stops at textCap) and 4 insets", () => {
  assert.equal(LIMITS.maxTexts, 24);
  assert.equal(MAX_INSETS, 4);
  const text = (i) => ({ text: "T" + i, start: 0, end: 5, y: 0.5, size: 0.05, weight: "bold", color: "#FFFFFF", fill: "", animation: "fade" });
  const many = (n) => specProblems({ ...withScenes([scene(0), scene(4)]), texts: Array.from({ length: n }, (_, i) => text(i)) });
  assert.deepEqual(many(24), []);
  assert.deepEqual(many(25), ["texts"]);
  const card = (i) => ({ uri: "file:///tmp/i" + i + ".png", start: 0, end: 9, x: 0.2, y: 0.8, width: 0.2 });
  const ins = (n) => specProblems({ ...withScenes([scene(0), scene(4)]), insets: Array.from({ length: n }, (_, i) => card(i)) });
  assert.deepEqual(ins(4), []);
  assert.deepEqual(ins(5), ["insets"]);
});

test("split scene: exactly 2 images, divider fields only on split and in range", () => {
  const split = (over = {}) => at({ mode: "split", images: u(2), ...over });
  assert.deepEqual(split(), []);
  assert.deepEqual(split({ dividerAt: 0, dividerDuration: 0.2, dividerLine: false }), []);
  assert.deepEqual(split({ dividerAt: 10, dividerDuration: 6, dividerLine: true }), []);
  assert.deepEqual(split({ images: u(1) }), ["scene 1 split images"]);
  assert.deepEqual(split({ images: u(3) }), ["scene 1 split images"]);
  assert.deepEqual(split({ images: undefined }), ["scene 1 split images"]);
  assert.deepEqual(split({ images: ["a", ""] }), ["scene 1 split images"]);
  assert.deepEqual(split({ rotations: [1] }), ["scene 1 images"]);
  for (const bad of [{ dividerAt: -1 }, { dividerAt: 11 }, { dividerDuration: 0.1 }, { dividerDuration: 7 }, { dividerAt: NaN }, { dividerLine: "yes" }])
    assert.deepEqual(split(bad), ["scene 1 divider"], JSON.stringify(bad));
  // divider fields on another mode
  assert.deepEqual(at({ dividerAt: 1 }), ["scene 1 divider"]);
  assert.deepEqual(at({ mode: "cards", images: u(2), dividerLine: true }), ["scene 1 divider"]);
});

test("grid scene: 4 to 9 images, gap/corner/stagger only on grid and in range", () => {
  const grid = (over = {}) => at({ mode: "grid", images: u(4), ...over });
  assert.deepEqual(grid(), []);
  assert.deepEqual(grid({ images: u(9), gridGap: 0.08, gridCorner: 0.3, gridStagger: 0.5 }), []);
  assert.deepEqual(grid({ images: u(6), gridGap: 0, gridCorner: 0, gridStagger: 0 }), []);
  assert.deepEqual(grid({ images: u(3) }), ["scene 1 grid images"]);
  assert.deepEqual(grid({ images: u(10) }), ["scene 1 grid images"]);
  assert.deepEqual(grid({ images: undefined }), ["scene 1 grid images"]);
  assert.deepEqual(grid({ rotations: [1] }), ["scene 1 images"]);
  for (const bad of [{ gridGap: 0.09 }, { gridGap: -0.01 }, { gridCorner: 0.31 }, { gridStagger: 0.6 }, { gridStagger: NaN }])
    assert.deepEqual(grid(bad), ["scene 1 grid"], JSON.stringify(bad));
  assert.deepEqual(at({ mode: "photo", gridGap: 0.02 }), ["scene 1 grid"]);
  // the images count toward the 16-image limit
  const many = Array.from({ length: 15 }, (_, i) => scene(i * 0.5, { image: "file:///tmp/m" + i + ".png" }));
  assert.deepEqual(
    specProblems(withScenes([...many, scene(8, { mode: "grid", image: "x1", images: ["x1", "x2", "x3", "x4"] })])),
    ["scenes images count"],
  );
});

test("carousel v2: only on a carousel, 1 or 2", () => {
  const car = (over = {}) => at({ mode: "cards", layout: "carousel", images: u(4), ...over });
  assert.deepEqual(car(), []);
  assert.deepEqual(car({ carouselVersion: 2 }), []);
  assert.deepEqual(car({ carouselVersion: 1 }), []);
  assert.deepEqual(car({ carouselVersion: 3 }), ["scene 1 carousel version"]);
  assert.deepEqual(at({ mode: "cards", images: u(3), carouselVersion: 2 }), ["scene 1 carousel version"]);
  assert.deepEqual(at({ carouselVersion: 2 }), ["scene 1 carousel version"]);
});

test("logo: multi-scene only, corner, size 0.05-0.4, opacity 0-1", () => {
  const logo = (over = {}) => ({ uri: "file:///tmp/logo.png", corner: "tr", size: 0.14, opacity: 1, ...over });
  const lg = (l) => specProblems(withScenes([scene(0), scene(4)], { logo: l }));
  assert.deepEqual(lg(logo()), []);
  assert.deepEqual(lg(logo({ corner: "bl", size: 0.05, opacity: 0 })), []);
  assert.deepEqual(lg(logo({ corner: "br", size: 0.4 })), []);
  for (const bad of [{ uri: "" }, { corner: "center" }, { size: 0.04 }, { size: 0.41 }, { size: NaN }, { opacity: -0.1 }, { opacity: 1.1 }])
    assert.deepEqual(lg(logo(bad)), ["logo"], JSON.stringify(bad));
  assert.deepEqual(specProblems({ ...buildSpec(base), logo: logo() }), ["logo"]);
});

test("particles: multi-scene only, kind, integer count 1-120, hex colour, speed and size ranges", () => {
  const pr = (over = {}) => ({ kind: "snow", count: 40, color: "#FFFFFF", seed: 3, ...over });
  const pp = (p) => specProblems(withScenes([scene(0), scene(4)], { particles: p }));
  for (const kind of ["snow", "confetti", "sparkle"]) assert.deepEqual(pp(pr({ kind })), [], kind);
  assert.deepEqual(pp(pr({ kind: "confetti", color: "#E8C170", speed: 0.3, size: 2 })), []);
  assert.deepEqual(pp(pr({ count: 1 })), []);
  assert.deepEqual(pp(pr({ count: 120 })), []);
  for (const bad of [{ kind: "rain" }, { count: 0 }, { count: 121 }, { count: 2.5 }, { color: "gold" }, { color: "#FFF" }, { seed: 1.5 }, { speed: 0.2 }, { speed: 2.1 }, { size: 0.4 }, { size: 2.1 }])
    assert.deepEqual(pp(pr(bad)), ["particles"], JSON.stringify(bad));
  assert.deepEqual(specProblems({ ...buildSpec(base), particles: pr() }), ["particles"]);
});

test("Swift mirror: same limits and the new draw paths exist", () => {
  assert.match(swift, /spec\.texts\.count <= 24/);
  assert.match(swift, /spec\.insets\.count <= 4/);
  assert.match(swift, /scene\.mode == "split" \|\| scene\.mode == "grid"/);
  assert.match(swift, /scene\.images\.count == 2/);
  assert.match(swift, /\(4\.\.\.9\)\.contains\(scene\.images\.count\)/);
  assert.match(swift, /scene\.dividerAt >= 0 && scene\.dividerAt <= 10/);
  assert.match(swift, /scene\.dividerDuration >= 0\.2 && scene\.dividerDuration <= 6/);
  assert.match(swift, /scene\.gridGap <= 0\.08/);
  assert.match(swift, /scene\.gridCorner <= 0\.3/);
  assert.match(swift, /scene\.gridStagger <= 0\.5/);
  assert.match(swift, /scene\.carouselVersion == 1 \|\| \(carousel && scene\.carouselVersion == 2\)/);
  assert.match(swift, /\["tl", "tr", "bl", "br"\]\.contains\(logo\.corner\)/);
  assert.match(swift, /logo\.size >= 0\.05, logo\.size <= 0\.4/);
  assert.match(swift, /\["snow", "confetti", "sparkle"\]\.contains\(particles\.kind\), \(1\.\.\.120\)\.contains\(particles\.count\)/);
  // old specs: the new fields default to the old behaviour
  assert.match(swift, /@Field var carouselVersion: Int = 1/);
  assert.match(swift, /@Field var logo: ProductLogoSpec\? = nil/);
  assert.match(swift, /@Field var particles: ProductParticleSpec\? = nil/);
});

test("Swift draw order: particles under insets and texts, logo above grain and under the watermark", () => {
  const frame = swift.slice(swift.indexOf("static func drawScenesFrame("));
  const order = ["drawParticles(", "for inset in video.insets", "for (i, text) in video.texts.enumerated() where !text.spec.behind || behindInFront", "drawGrain(", "if let logo = video.logo", "if let watermark = video.watermark"].map((m) => frame.indexOf(m));
  assert.ok(order.every((i) => i > 0), order.join());
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  // the logo keeps the PNG alpha: drawn with draw(), no fill behind it
  const logoCode = frame.slice(order[4], order[5]);
  assert.match(logoCode, /draw\(logo\.image,/);
  assert.doesNotMatch(logoCode, /setFillColor|fill\(/);
});

test("Swift scene dispatch: split, grid and v2 carousel only when asked; old carousel otherwise", () => {
  const code = swift.slice(swift.indexOf("static func drawScene(ctx: CGContext, index: Int"));
  assert.match(code, /cards\.kind == "split"[\s\S]*drawSplitScene/);
  assert.match(code, /cards\.kind == "grid"[\s\S]*drawGridScene/);
  assert.match(code, /cards\.carousel && cards\.carouselV2[\s\S]*drawCarouselV2Scene[\s\S]*else if cards\.carousel \{\s*drawCarouselScene/);
});

test("Swift carousel v2: slots -1.3..2.6, 0.40 W cards, no modulo loop", () => {
  const from = swift.indexOf("static func drawCarouselV2Scene(");
  const code = swift.slice(from, swift.indexOf("static func drawParticles(", from));
  assert.match(code, /let lo = -1\.3, hi = 2\.6/);
  assert.match(code, /let cardW = W \* 0\.40/);
  assert.match(code, /0\.14 \+ 0\.26 \* item\.slot/);
  assert.match(code, /0\.18 \+ 0\.20 \* item\.slot/);
  assert.ok(code.includes("((j % n) + n) % n"));
  assert.ok(code.includes("/ 0.9))"));
  // no wrap of the slot position: the old loop's truncatingRemainder is absent
  assert.doesNotMatch(code, /truncatingRemainder/);
});

test("Swift particles: seeded, no wall-clock randomness", () => {
  const from = swift.indexOf("static func drawParticles(");
  const code = swift.slice(from, swift.indexOf("// MARK", from) === -1 ? from + 6000 : from + 6000);
  assert.match(code, /SeededRandom\(seed: spec\.seed\)/);
  assert.doesNotMatch(code, /Double\.random|arc4random|Date\(\)|CFAbsoluteTime|\.random\(/);
});

test("background task: the final render already holds a UIApplication background task", () => {
  const render = swift.slice(swift.indexOf('AsyncFunction("render")'));
  assert.match(render, /ProductWorkGuard\.begin\(onExpire: \{ state\.cancel\(\) \}\)/);
  assert.match(swift, /UIApplication\.shared\.beginBackgroundTask\(withName: "Vidora product video"\)/);
  assert.match(swift, /UIApplication\.shared\.endBackgroundTask\(task\)/);
  // gercek-onizleme: leaving the foreground still stops the render with product-backgrounded
  assert.match(render, /state\.cancelForBackground\(\)/);
  assert.match(render, /if state\.wasBackgrounded \{ throw ProductFailure\.backgrounded \}/);
});

test("karusel v2 index maths: frame at t and t + n*step show different photos", () => {
  // TS mirror of drawCarouselV2Scene: visible [index, slot] at time t.
  const visible = (t, n, step) => {
    const k = Math.floor(t / step) + (() => { const f = t / step - Math.floor(t / step); return f < 0.9 ? f / 0.9 : 1; })();
    const out = [];
    for (let j = Math.floor(k - 1.3); j - k <= 2.6; j++) {
      const slot = j - k;
      if (slot >= -1.3) out.push([(((j + Math.floor(j / n)) % n) + n) % n, Math.round(slot * 1e6)]);
    }
    return JSON.stringify(out);
  };
  for (const n of [4, 5, 7]) assert.notEqual(visible(0.62, n, 5 / n), visible(0.62 + 5, n, 5 / n));
});

test("Swift split/grid fixes: after photo is clipped not refitted, grid radius uses the short side, dividerTo", () => {
  const from = swift.indexOf("static func drawSplitScene(");
  const code = swift.slice(from, swift.indexOf("static func drawGridScene(", from));
assert.ok(code.includes("ctx.clip(to: CGRect(x: 0, y: 0, width: x, height: H))"));
assert.ok(code.includes("image: cards.images[1], rect: frame)"));
assert.ok(swift.includes("let radius = min(cellW, cellH) * "));
assert.ok(swift.includes("scene.dividerTo >= 0 && scene.dividerTo <= 1"));
});

test("dividerTo: split only, 0..1", () => {
  const sp = (over) => specProblems(withScenes([scene(0), scene(4, { mode: "split", image: "a", images: ["a", "b"], ...over })]));
  assert.deepEqual(sp({ dividerTo: 0.5 }), []);
  assert.notDeepEqual(sp({ dividerTo: 1.2 }), []);
  assert.notDeepEqual(specProblems(withScenes([scene(0), scene(4, { dividerTo: 0.5 })])), []);
});

test("gridCells mirrors the Swift layout", () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + " vs " + b);
  assert.equal(gridCells(4).length, 4);
  const five = gridCells(5); // 3 columns, last row of 2 is centred
  near(five[3].x + five[3].w / 2 + five[4].x + five[4].w / 2, 1);
  const nine = gridCells(9);
  assert.equal(new Set(nine.map((c) => c.y)).size, 3);
  for (const c of nine) assert.ok(c.x >= 0 && c.x + c.w <= 1 + 1e-9 && c.y + c.h <= 1 + 1e-9);
});

test("no TEMPLATES builder emits split/grid/karusel v2/logo/particles", () => {
  for (const t of TEMPLATES) {
    const spec = buildSpec({ ...base, template: t.id });
    assert.equal(spec.logo, undefined, t.id);
    assert.equal(spec.particles, undefined, t.id);
    for (const sc of spec.scenes ?? []) {
      assert.ok(sc.mode !== "split" && sc.mode !== "grid", t.id);
      assert.equal(sc.carouselVersion, undefined, t.id);
    }
  }
});

test("v1 karusel drawCarouselScene is pinned (same as the 1.2.0 source)", async () => {
  const { createHash } = await import("node:crypto");
  const t = swift.replaceAll("\r", "");
  const from = t.indexOf("static func drawCarouselScene(");
  const code = t.slice(from, t.indexOf("\n  }\n", from));
  assert.match(code, /\/ 0\.59\)/);
  assert.equal(createHash("sha256").update(code).digest("hex").slice(0, 12), "4c984961d285");
});
