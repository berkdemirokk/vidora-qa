// The depth camera (recipes/camera.ts): photo scenes become depth scenes with a dolly or a truck.
import assert from "node:assert/strict";
import test from "node:test";
import { ratioLayout } from "./recipes/build.ts";
import { MAX_DEPTH_IMAGES, depthify, stageLight } from "./recipes/camera.ts";

const key = (t, scale, x = 0.5, y = 0.5) => ({ t, x, y, scale, rotation: 0, opacity: 1, yaw: 0, ease: "linear" });
const photo = (start, image, scale = 1.1, x = 0.5) => ({ start, image, mode: "photo", keys: [key(0, scale, x), key(1.2, scale + 0.1, x)], transition: { kind: "cut", duration: 0 } });
const L = ratioLayout("9:16");

test("depthify: full-bleed photo scenes play as depth, details, masks and other modes stay", () => {
  const scenes = [photo(0, "a"), photo(1.2, "b", 2.2), photo(2.4, "c", 1.1, 0.7), { ...photo(3.6, "d"), mask: "m.png" }, { ...photo(4.8, "e"), mode: "cutout" }, photo(6, "f")];
  const out = depthify(scenes, L);
  assert.deepEqual(out.map((s) => s.mode), ["depth", "photo", "photo", "photo", "cutout", "depth"]);
  for (const [i, s] of out.entries()) {
    assert.equal(s.start, scenes[i].start);
    assert.equal(s.image, scenes[i].image);
    assert.deepEqual(s.transition, scenes[i].transition);
  }
  for (const s of out.filter((x) => x.mode === "depth"))
    for (const k of s.keys) assert.ok(k.scale >= 1 && k.scale <= 1.4 && Math.abs(k.x) <= 1 && Math.abs(k.y) <= 1);
});

test("depthify: consecutive scenes move differently, and the dolly stays inside the picture's sharpness", () => {
  const scenes = [0, 1, 2, 3].map((i) => photo(i * 1.2, "p" + i));
  const out = depthify(scenes, L);
  const dir = (s) => Math.sign(s.keys[1].x - s.keys[0].x) + "/" + (s.keys[1].scale - s.keys[0].scale > 0.1 ? "dolly" : "truck");
  for (let i = 1; i < out.length; i++) assert.notEqual(dir(out[i]), dir(out[i - 1]));
  assert.ok(out.some((s) => s.keys[1].scale - s.keys[0].scale >= 0.1), "a real dolly");
  const soft = depthify(scenes, L, { sharp: () => 1 });
  for (const s of soft) assert.ok(s.keys.every((k) => k.scale <= 1.0001), "no dolly on a picture sharp at 1.0");
  assert.ok(soft.every((s) => Math.abs(s.keys[1].x - s.keys[0].x) >= 0.8), "it trucks instead");
});

test("depthify: at most MAX_DEPTH_IMAGES distinct pictures, the most played first", () => {
  const scenes = Array.from({ length: 9 }, (_, i) => photo(i * 1.2, i < 2 ? "x" : "p" + i));
  const out = depthify(scenes, L);
  const used = new Set(out.filter((s) => s.mode === "depth").map((s) => s.image));
  assert.equal(used.size, MAX_DEPTH_IMAGES);
  assert.ok(used.has("x"));
});

test("stageLight: per family, sweeps stay inside their scene, at most six", () => {
  const scenes = [{ start: 0 }, { start: 1.2 }, { start: 3 }];
  const sw = [{ start: 0.3, duration: 0.9 }, { start: 3.3, duration: 0.7 }];
  const retail = stageLight("retail", scenes, sw, 5, true), quiet = stageLight("quiet", scenes, sw, 5, true), social = stageLight("social", scenes, sw, 5, false);
  assert.ok(retail.sweeps[0].duration < 0.9 && quiet.sweeps[0].duration > retail.sweeps[0].duration);
  assert.ok(social.sweeps.length > retail.sweeps.length, "bright: a second pass");
  for (const r of [retail, quiet, social]) for (const s of r.sweeps) assert.ok(s.duration >= 0.3 && s.start + s.duration <= (s.start < 1.2 ? 1.2 : s.start < 3 ? 3 : 5) + 1e-6);
  assert.ok(retail.relief > quiet.relief && retail.reflectionStrength > quiet.reflectionStrength);
  assert.ok(social.reflectionStrength < 0.45, "a product that does not stand mirrors less");
});
