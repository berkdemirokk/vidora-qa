import assert from "node:assert/strict";
import test from "node:test";
import { buildSpec, specProblems, MAX_SCENES } from "./product-templates.ts";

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

const withScenes = (scenes, duration = 9) => ({
  ...buildSpec(base),
  duration,
  scenes,
});

test("spec without scenes passes unchanged", () => {
  const spec = buildSpec(base);
  assert.equal("scenes" in spec, false);
  assert.deepEqual(specProblems(spec), []);
});

test("valid scenes pass", () => {
  assert.deepEqual(specProblems(withScenes([scene(0), scene(4)])), []);
});

test("scenes must start at 0 and increase", () => {
  const p = specProblems(withScenes([scene(0), scene(2), scene(1.5)]));
  assert.ok(p.some((x) => x.includes("scenes")), p.join());
  const q = specProblems(withScenes([scene(1), scene(3)]));
  assert.ok(q.some((x) => x.includes("scenes")), q.join());
});

test("more than 8 scenes is a problem", () => {
  const many = Array.from({ length: MAX_SCENES + 1 }, (_, i) => scene(i));
  assert.ok(specProblems(withScenes(many)).length > 0);
});

test("missing scene image is a spec problem", () => {
  const p = specProblems(withScenes([scene(0), scene(3, { image: "" })]));
  assert.ok(p.some((x) => x.includes("image")), p.join());
});

test("scene start past duration is a problem", () => {
  const p = specProblems(withScenes([scene(0), scene(9.2)], 9));
  assert.ok(p.some((x) => x.includes("scenes")), p.join());
});

test("transition longer than 1.5 s is a problem", () => {
  const long = { kind: "push", duration: 1.6 };
  const neg = { kind: "push", duration: -0.1 };
  for (const transition of [long, neg])
    assert.ok(
      specProblems(withScenes([scene(0), scene(3, { transition })])).length > 0,
    );
  assert.deepEqual(
    specProblems(
      withScenes([scene(0), scene(3, { transition: { kind: "wipe", duration: 1.5 } })]),
    ),
    [],
  );
});

test("invalid scene mode, keys and shade are problems", () => {
  const cases = [
    ["mode", { mode: "x" }],
    ["keys", { keys: null }],
    ["shade", { shade: 1.2 }],
    ["shade", { shade: -0.1 }],
  ];
  for (const [word, over] of cases) {
    const p = specProblems(withScenes([scene(0), scene(3, over)]));
    assert.ok(p.some((x) => x.includes(word)), word + ": " + p.join());
  }
});

test("depth mode is a valid scene mode", () => {
  const depthKeys = [
    { t: 0, x: -0.6, y: 0, scale: 1, rotation: 0, opacity: 1, yaw: 0, ease: "inOut" },
    { t: 3, x: 0.6, y: 0.2, scale: 1.3, rotation: 0, opacity: 1, yaw: 0, ease: "inOut" },
  ];
  const spec = withScenes([scene(0), scene(3, { mode: "depth", keys: depthKeys })]);
  assert.deepEqual(specProblems(spec), []);
  const p = specProblems(withScenes([scene(0), scene(3, { mode: "depths" })]));
  assert.ok(p.some((x) => x.includes("mode")), p.join());
});

test("16 scenes with 16 photos pass, 17 do not", () => {
  assert.equal(MAX_SCENES, 16);
  const sixteen = Array.from({ length: 16 }, (_, i) => scene(i * 0.75));
  assert.deepEqual(specProblems(withScenes(sixteen, 13)), []);
  const seventeen = Array.from({ length: 17 }, (_, i) => scene(i * 0.75));
  const p = specProblems(withScenes(seventeen, 13));
  assert.ok(p.includes("scenes count"), p.join());
});

test("blur and flash are valid transitions, others are not", () => {
  for (const transition of [
    { kind: "blur", duration: 0.25 },
    { kind: "flash", duration: 0 },
  ])
    assert.deepEqual(specProblems(withScenes([scene(0), scene(3, { transition })])), []);
  const p = specProblems(
    withScenes([scene(0), scene(3, { transition: { kind: "spin", duration: 0.3 } })]),
  );
  assert.ok(p.some((x) => x.includes("transition")), p.join());
});

test("grade values must be finite and within -1...1", () => {
  const grade = { warmth: 0.4, saturation: -0.2, contrast: 0.1, fade: 0.3 };
  assert.deepEqual(specProblems({ ...withScenes([scene(0)]), grade }), []);
  assert.deepEqual(
    specProblems({ ...withScenes([scene(0)]), grade: { warmth: -1, saturation: 1, contrast: 0, fade: 0 } }),
    [],
  );
  for (const bad of [
    { ...grade, warmth: 1.1 },
    { ...grade, saturation: -1.01 },
    { ...grade, contrast: Number.NaN },
    { ...grade, fade: undefined },
    null,
  ]) {
    const p = specProblems({ ...withScenes([scene(0)]), grade: bad });
    assert.ok(p.includes("grade"), JSON.stringify(bad) + ": " + p.join());
  }
});

test("whip transition and its direction are validated", () => {
  const ok = (transition) =>
    specProblems(withScenes([scene(0), scene(4, { transition })]));
  assert.deepEqual(ok({ kind: "whip", duration: 0.25 }), []);
  assert.deepEqual(ok({ kind: "whip", duration: 0.25, direction: "up" }), []);
  assert.deepEqual(ok({ kind: "whip", duration: 0.25, direction: "diagonal" }), ["scene 1 transition"]);
  assert.deepEqual(ok({ kind: "whip", duration: 2 }), ["scene 1 transition"]);
  assert.deepEqual(ok({ kind: "swirl", duration: 0.25 }), ["scene 1 transition"]);
});

test("light leaks: window inside the video, strength 0...1, at most 4", () => {
  const leaks = (l) => specProblems({ ...withScenes([scene(0), scene(4)]), leaks: l });
  assert.deepEqual(leaks([{ start: 1, end: 3 }, { start: 4, end: 6, strength: 1 }]), []);
  assert.deepEqual(leaks([]), []);
  for (const bad of [
    [{ start: 3, end: 3 }],
    [{ start: -1, end: 2 }],
    [{ start: 1, end: 99 }],
    [{ start: 1, end: 2, strength: 1.5 }],
    [{ start: 1, end: NaN }],
    Array.from({ length: 5 }, (_, i) => ({ start: i, end: i + 0.5 })),
  ])
    assert.deepEqual(leaks(bad), ["leaks"], JSON.stringify(bad));
});

test("cards scenes need 2-4 images and sane rotations; images only on cards", () => {
  const cards = (over) =>
    specProblems(withScenes([scene(0), scene(4, { mode: "cards", ...over })]));
  const u = (n) => Array.from({ length: n }, (_, i) => "file:///tmp/c" + i + ".png");
  assert.deepEqual(cards({ images: u(2) }), []);
  assert.deepEqual(cards({ images: u(4), rotations: [-5, 4, -6, 5] }), []);
  assert.deepEqual(cards({}), ["scene 1 cards images"]);
  assert.deepEqual(cards({ images: u(1) }), ["scene 1 cards images"]);
  assert.deepEqual(cards({ images: u(5) }), ["scene 1 cards images"]);
  assert.deepEqual(cards({ images: ["a", ""] }), ["scene 1 cards images"]);
  assert.deepEqual(cards({ images: u(2), rotations: [20] }), ["scene 1 cards rotations"]);
  assert.deepEqual(
    specProblems(withScenes([scene(0, { images: u(2) })])),
    ["scene 0 images"],
  );
  // 16 distinct images across scenes and cards is the cap.
  const many = Array.from({ length: 15 }, (_, i) => scene(i * 0.5, { image: "file:///tmp/m" + i + ".png" }));
  assert.deepEqual(
    specProblems(withScenes([...many, scene(8, { mode: "cards", image: "x1", images: ["x1", "x2"] })], 9)),
    ["scenes images count"],
  );
});

test("carousel cards: 3-8 images, one rotation, step 0.3-2; layout and step only where they belong", () => {
  const car = (over) =>
    specProblems(withScenes([scene(0), scene(4, { mode: "cards", layout: "carousel", ...over })]));
  const u = (n) => Array.from({ length: n }, (_, i) => "file:///tmp/k" + i + ".png");
  assert.deepEqual(car({ images: u(7), rotations: [-8], step: 0.7143 }), []);
  assert.deepEqual(car({ images: u(3) }), []);
  assert.deepEqual(car({ images: u(8) }), []);
  assert.deepEqual(car({ images: u(2) }), ["scene 1 cards images"]);
  assert.deepEqual(car({ images: u(9) }), ["scene 1 cards images"]);
  assert.deepEqual(car({ images: u(5), rotations: [1, 2] }), ["scene 1 cards rotations"]);
  assert.deepEqual(car({ images: u(5), step: 0.1 }), ["scene 1 step"]);
  assert.deepEqual(car({ images: u(5), step: 3 }), ["scene 1 step"]);
  assert.deepEqual(car({ images: u(3), layout: "grid" }), ["scene 1 layout"]);
  // staggered keeps the 2-4 rule; step needs a carousel; layout needs cards
  const stag = (over) =>
    specProblems(withScenes([scene(0), scene(4, { mode: "cards", layout: "staggered", images: u(5), ...over })]));
  assert.deepEqual(stag({}), ["scene 1 cards images"]);
  assert.deepEqual(stag({ images: u(4) }), []);
  assert.deepEqual(stag({ images: u(4), step: 1 }), ["scene 1 step"]);
  assert.deepEqual(specProblems(withScenes([scene(0, { layout: "carousel" })])), ["scene 0 layout"]);
});

test("leak colour: 6-digit hex only", () => {
  const leaks = (l) => specProblems({ ...withScenes([scene(0), scene(4)]), leaks: l });
  assert.deepEqual(leaks([{ start: 1, end: 3, color: "#FF4A1C" }]), []);
  for (const color of ["red", "#FFF", "#GG0000", ""])
    assert.deepEqual(leaks([{ start: 1, end: 3, color }]), ["leaks"], color);
});

test("inset cards: multi-scene only, at most 4, sane box; uris count toward 16 images", () => {
  const card = (over = {}) => ({ uri: "file:///tmp/i.png", start: 0, end: 9, x: 0.17, y: 0.855, width: 0.22, ...over });
  const ins = (i, scenes = [scene(0), scene(4)]) => specProblems({ ...withScenes(scenes), insets: i });
  assert.deepEqual(ins([card({ rotation: 0, corner: 0.07, shadow: 0.6 })]), []);
  assert.deepEqual(ins([card(), card({ uri: "file:///tmp/j.png" })]), []);
  assert.deepEqual(ins([]), []);
  assert.deepEqual(specProblems({ ...buildSpec(base), insets: [card()] }), ["insets"]);
  for (const bad of [
    [card(), card(), card(), card(), card()],
    [card({ uri: "" })],
    [card({ start: 5, end: 5 })],
    [card({ end: 99 })],
    [card({ x: 1.2 })],
    [card({ y: -0.1 })],
    [card({ width: 0.01 })],
    [card({ width: 0.7 })],
    [card({ rotation: 20 })],
    [card({ corner: 0.9 })],
    [card({ shadow: 2 })],
    [card({ width: NaN })],
  ])
    assert.deepEqual(ins(bad), ["insets"], JSON.stringify(bad));
  const many = Array.from({ length: 16 }, (_, i) => scene(i * 0.5, { image: "file:///tmp/m" + i + ".png" }));
  assert.deepEqual(ins([card()], many), ["scenes images count"]);
});

test("text cut animation and x: giant size only for a 1-frame cut; x within 0...1", () => {
  const tx = (over) => {
    const spec = withScenes([scene(0), scene(4)]);
    return specProblems({
      ...spec,
      texts: [{ text: "A", start: 8, end: 8.0333, y: 0.5, size: 0.9, weight: "heavy", color: "#FFFFFF", fill: "", animation: "cut", exit: "cut", ...over }],
    });
  };
  assert.deepEqual(tx({}), []);
  assert.deepEqual(tx({ size: 1 }), []);
  assert.deepEqual(tx({ size: 1.01 }), ["text \"A\""]);
  assert.deepEqual(tx({ end: 8.5 }), ["text \"A\""]);
  assert.deepEqual(tx({ animation: "fade" }), ["text \"A\""]);
  assert.deepEqual(tx({ end: 8.5, size: 0.2 }), []);
  assert.deepEqual(tx({ x: 0.64 }), []);
  assert.deepEqual(tx({ x: 1.5 }), ["text \"A\""]);
  assert.deepEqual(tx({ x: NaN }), ["text \"A\""]);
});
