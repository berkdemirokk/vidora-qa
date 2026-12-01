// Run with: node --test apps/mobile/src/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
await import("./test-support/register.mjs");
const {
  LOCK_POLICY,
  boxAspect,
  expectedRect,
  fitInBox,
  lockKind,
  lockModeOf,
  lockPlan,
  lockShot,
  lockAvailable,
  HERO_LOCK,
} = await import("./product-lock.ts");
const { shotPlacement } = await import("./cloud-rules.ts");

const FRAME = { width: 512, height: 910 };
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test("expectedRect: the three shot placements on a tall bottle (fit = 1)", () => {
  const bottle = { width: 200, height: 500 };
  const aspect = 0.4;
  for (const [style, side, x, y, scale] of [
    ["shot-context", 0, 0.33, 0.66, 0.26],
    ["shot-hand", 1, 0.38, 0.6, 0.3],
    ["shot-macro", 0, 0.4, 0.45, 0.5],
  ]) {
    const at = shotPlacement(style, side, bottle);
    near(at.x, x);
    near(at.scale, scale);
    const r = expectedRect(at, bottle, FRAME);
    const h = scale * 910;
    const w = h * aspect;
    near(r.height, scale);
    near(r.width, w / 512);
    near(r.x, (x * 512 - w / 2) / 512);
    near(r.y, (y * 910 - h / 2) / 910);
  }
});

test("expectedRect: a wide product shrinks by fit = 0.9 W / (scale H aspect)", () => {
  const at = { x: 0.5, y: 0.5, scale: 0.3 };
  const r = expectedRect(at, { width: 400, height: 200 }, FRAME);
  const fit = (512 * 0.9) / (0.3 * 910 * 2);
  assert.ok(fit < 1);
  near(r.height, 0.3 * fit);
  near(r.width, (0.3 * 910 * fit * 2) / 512);
  near(r.x + r.width / 2, 0.5);
  near(r.y + r.height / 2, 0.5);
  // The wide shot placement already limits the width: fit stays 1.
  const wide = { width: 600, height: 200 };
  const p = shotPlacement("shot-context", 0, wide);
  near(expectedRect(p, wide, FRAME).height, p.scale);
});

const vision = (over = {}) => ({
  maskSource: "vision",
  expected: { x: 0.2, y: 0.5, width: 0.2, height: 0.3 },
  refined: { x: 0.21, y: 0.51, width: 0.2, height: 0.3 },
  score: 0.9,
  iouExpected: 0.8,
  bbox: null,
  iouBbox: 0,
  aspectDelta: 1,
  ghost: 0.02,
  ghostBbox: 0.5,
  occluder: 0,
  ms: 100,
  ...over,
});
const bboxBox = { x: 0.1, y: 0.4, width: 0.3, height: 0.4 };

test("lockPlan: vision locked, thresholds inclusive", () => {
  const m = vision();
  assert.deepEqual(lockPlan(m, "context"), { mode: "locked", rect: m.refined });
  const edge = vision({ score: LOCK_POLICY.lockIoU, ghost: LOCK_POLICY.maxGhost });
  assert.equal(lockPlan(edge, "context").mode, "locked");
  assert.equal(lockPlan(vision({ score: LOCK_POLICY.lockIoU - 0.001 }), "context").mode, "ai");
  assert.equal(lockPlan(vision({ ghost: LOCK_POLICY.maxGhost + 0.001 }), "context").mode, "ai");
});

test("lockPlan: a hand-like measure (big merged mask, coverage score) locks", () => {
  assert.equal(lockPlan(vision({ score: 0.97, occluder: 0.2, iouExpected: 0.4 }), "hand").mode, "locked");
});

test("lockPlan: bbox when the refined lock fails but the box fits", () => {
  const bb = vision({ score: 0.5, bbox: bboxBox, iouBbox: 0.7, aspectDelta: 0.1, ghostBbox: 0.03 });
  assert.deepEqual(lockPlan(bb, "context"), { mode: "bbox", rect: bboxBox });
  const exact = vision({
    score: 0.5,
    bbox: bboxBox,
    iouBbox: LOCK_POLICY.bboxIoU,
    aspectDelta: LOCK_POLICY.maxAspectDelta,
    ghostBbox: LOCK_POLICY.maxGhost,
  });
  assert.equal(lockPlan(exact, "context").mode, "bbox");
  for (const over of [{ iouBbox: 0.599 }, { aspectDelta: 0.151 }, { ghostBbox: 0.061 }, { bbox: null }])
    assert.equal(lockPlan({ ...bb, ...over }, "context").mode, "ai");
});

test("lockPlan: refinedAtEdge never locks at the refined rect", () => {
  assert.equal(lockPlan(vision({ refinedAtEdge: true }), "context").mode, "ai");
  assert.equal(lockPlan({ ...vision({ refinedAtEdge: true, score: 0.99 }), maskSource: "edges" }, "context").mode, "ai");
  // The box does not depend on the refined rect: the device case of spec section 6.
  const bb = vision({ refinedAtEdge: true, score: 0.3, bbox: bboxBox, iouBbox: 0.8, aspectDelta: 0.05, ghostBbox: 0 });
  assert.equal(lockPlan(bb, "context").mode, "bbox");
});

test("lockPlan: edges path (simulator) and device builds", () => {
  const edges = vision({ maskSource: "edges", score: 0.65, ghost: 0 });
  assert.equal(lockPlan(edges, "context").mode, "locked");
  assert.equal(lockPlan({ ...edges, score: LOCK_POLICY.lockNcc }, "context").mode, "locked");
  assert.equal(lockPlan({ ...edges, score: 0.599 }, "context").mode, "ai");
  // Device: edges mean Vision failed; only a strong, clean match is trusted.
  const dev = { ...edges, device: true };
  assert.equal(lockPlan({ ...dev, score: 0.7 }, "context").mode, "ai");
  assert.equal(lockPlan({ ...dev, score: LOCK_POLICY.deviceNcc }, "context").mode, "locked");
  assert.equal(lockPlan({ ...dev, score: 0.9, ghost: 0.07 }, "context").mode, "ai");
  assert.equal(lockPlan({ ...dev, score: 0.9, refinedAtEdge: true }, "context").mode, "ai");
});

test("lockPlan: garment kind and missing measure give ai", () => {
  assert.deepEqual(lockPlan(vision(), null), { mode: "ai", rect: null });
  assert.deepEqual(lockPlan(null, "context"), { mode: "ai", rect: null });
});

test("fitInBox: bottom-aligned vs centred, wide and tall, always inside the box", () => {
  const box = { x: 0.2, y: 0.4, width: 0.3, height: 0.4 };
  const inside = (r) => {
    assert.ok(r.x >= box.x - 1e-9 && r.y >= box.y - 1e-9);
    assert.ok(r.x + r.width <= box.x + box.width + 1e-9);
    assert.ok(r.y + r.height <= box.y + box.height + 1e-9);
  };
  for (const kind of ["context", "hand", "macro", "hero"])
    for (const aspect of [0.2, 1, 3]) {
      const r = fitInBox(box, aspect, kind);
      inside(r);
      near(r.width / r.height, aspect);
    }
  const tall = fitInBox(box, 0.2, "context");
  near(tall.height, 0.4);
  near(tall.x, 0.2 + (0.3 - tall.width) / 2);
  const wide = fitInBox(box, 3, "context");
  near(wide.width, 0.3);
  near(wide.y + wide.height, 0.8);
  const held = fitInBox(box, 3, "hand");
  near(held.y + held.height / 2, 0.6);
  near(boxAspect({ width: 100, height: 100 }), 1344 / 768);
});

test("lockKind: shots and heroes map, garment styles are null", () => {
  assert.equal(lockKind("shot-context"), "context");
  assert.equal(lockKind("shot-hand"), "hand");
  assert.equal(lockKind("shot-macro"), "macro");
  assert.equal(lockKind("spa-slate"), "hero");
  assert.equal(lockKind("model-studio"), null);
  assert.equal(lockKind("model-street"), null);
  assert.equal(lockKind("nope"), null);
});

const input = (kind = "context") => ({
  scene: "file:///cache/vidora-ai-scene-a.jpg",
  cutout: { uri: "file:///cut.png", width: 200, height: 500 },
  at: { x: 0.33, y: 0.66, scale: 0.26 },
  kind,
});
const ok = { waitActive: async () => {} };

test("lockShot: missing native module, disabled switch or garment kind return the raw shot", async () => {
  const a = await lockShot(input(), { ...ok, native: null });
  assert.deepEqual(a, { uri: input().scene, mode: "ai", score: 0 });
  // The stub `expo` has no native modules: the default path is the same.
  assert.equal((await lockShot(input())).mode, "ai");
  const calls = [];
  const native = {
    measureLock: async () => (calls.push(1), vision()),
    applyLock: async () => ({ uri: "x", width: 1, height: 1 }),
  };
  assert.equal((await lockShot(input(), { ...ok, native, enabled: false })).uri, input().scene);
  assert.equal((await lockShot(input(null), { ...ok, native })).mode, "ai");
  assert.equal(calls.length, 0);
});

test("lockShot: a native error never loses the image", async () => {
  const native = {
    measureLock: async () => vision(),
    applyLock: async () => {
      throw new Error("boom");
    },
  };
  assert.deepEqual(await lockShot(input(), { ...ok, native }), { uri: input().scene, mode: "ai", score: 0 });
  const down = {
    measureLock: async () => {
      throw new Error("no vision");
    },
    applyLock: async () => ({}),
  };
  assert.equal((await lockShot(input(), { ...ok, native: down })).uri, input().scene);
});

test("lockShot: locked and bbox call applyLock with the right rect; ai does not", async () => {
  const seen = [];
  const make = (m) => ({
    measureLock: async () => m,
    applyLock: async (r) => (seen.push(r), { uri: r.dest, width: 768, height: 1344 }),
  });
  const m = vision();
  const locked = await lockShot(input(), { ...ok, native: make(m) });
  assert.equal(locked.mode, "locked");
  assert.equal(locked.uri, "file:///cache/vidora-ai-scene-a-locked.jpg");
  assert.deepEqual(seen[0].rect, m.refined);
  assert.equal(seen[0].maxScale, 1.5);
  assert.equal(lockModeOf(locked.uri), "locked");
  assert.equal(lockModeOf(input().scene), "ai");

  const bb = vision({ score: 0.4, bbox: bboxBox, iouBbox: 0.7, aspectDelta: 0.1, ghostBbox: 0.01 });
  const boxed = await lockShot(input(), { ...ok, native: make(bb) });
  assert.equal(boxed.mode, "bbox");
  const r = seen[1].rect;
  near(r.width / r.height, boxAspect(input().cutout));
  assert.ok(r.x >= bboxBox.x - 1e-9 && r.y + r.height <= bboxBox.y + bboxBox.height + 1e-9);

  const n = seen.length;
  const none = await lockShot(input(), { ...ok, native: make(vision({ score: 0.1 })) });
  assert.equal(none.mode, "ai");
  assert.equal(seen.length, n);
});

test("lockShot waits for the app to be active", async () => {
  let release;
  let measured = false;
  const native = {
    measureLock: async () => ((measured = true), vision({ score: 0 })),
    applyLock: async () => ({}),
  };
  const p = lockShot(input(), { native, waitActive: () => new Promise((r) => (release = r)) });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(measured, false);
  release();
  await p;
  assert.equal(measured, true);
});

test("lockAvailable is false without the native module; hero paste-back stays off", () => {
  assert.equal(lockAvailable(), false);
  assert.equal(HERO_LOCK, false);
});

test("release gate: an unmatched lockable shot is rejected, never shown as the product", async () => {
  const { shotRejected } = await import("./product-lock.ts");
  assert.equal(shotRejected("ai", "context", true), true, "lock ran, no match: drop the raw AI shot");
  assert.equal(shotRejected("ai", "macro", true), true);
  assert.equal(shotRejected("locked", "context", true), false, "matched: keep");
  assert.equal(shotRejected("bbox", "hand", true), false, "box fit: keep");
  assert.equal(shotRejected("ai", null, true), false, "garment model styles are never pasted");
  assert.equal(shotRejected("ai", "context", false), false, "older binary without the module: old behaviour");
});

test("release gate: generateShots drops unmatched shots and counts them (source contract)", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync(new URL("./cloud.ts", import.meta.url), "utf8");
  assert.match(src, /shotRejected\(locked\.mode, kind, lockAvailable\(\)\)/, "the gate is applied to every editorial shot");
  assert.match(src, /return \{ \.\.\.result, rejected \};/, "the rejected count reaches the editor");
  const ui = fs.readFileSync(new URL("../app/create.tsx", import.meta.url), "utf8");
  assert.match(ui, /ürün birebir korunamadı/, "the seller is told, not shown a fake success");
});
