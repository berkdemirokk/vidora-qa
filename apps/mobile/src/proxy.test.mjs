// Run with: node --test apps/mobile/src/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import {
  INITIAL_TIER,
  PROXY_TIERS,
  msPerVideoSecond,
  nextTier,
  renderEta,
  swapTime,
} from "./studio/proxy.ts";

test("nextTier drops on a slow or hot proxy and never leaves the list", () => {
  let tier = INITIAL_TIER;
  tier = nextTier(tier, 1500, 0);
  assert.equal(tier.index, 1);
  tier = nextTier(tier, 400, 2);
  assert.equal(tier.index, 2);
  for (let i = 0; i < 5; i++) tier = nextTier(tier, 5000, 3);
  assert.equal(tier.index, PROXY_TIERS.length - 1);
});

test("nextTier goes up only after 3 fast cool proxies in a row", () => {
  let tier = { index: 2, fastStreak: 0 };
  tier = nextTier(tier, 300, 0);
  tier = nextTier(tier, 300, 1);
  assert.equal(tier.index, 2);
  tier = nextTier(tier, 300, 0);
  assert.equal(tier.index, 1);
  assert.equal(tier.fastStreak, 0);
  // A middling proxy, or a warm one, resets the streak.
  tier = nextTier(tier, 300, 0);
  tier = nextTier(tier, 700, 0);
  assert.equal(tier.fastStreak, 0);
  tier = nextTier(tier, 300, 0);
  tier = nextTier(tier, 300, 2);
  assert.equal(tier.index, 2);
  // Never above tier 0.
  let top = { index: 0, fastStreak: 0 };
  for (let i = 0; i < 9; i++) top = nextTier(top, 100, 0);
  assert.equal(top.index, 0);
});

test("swapTime wraps into the new duration and survives NaN", () => {
  assert.equal(swapTime(4.5, 13), 4.5);
  assert.equal(swapTime(12, 8), 4);
  assert.equal(swapTime(3, 13), 3);
  assert.equal(swapTime(Number.NaN, 8), 0);
  assert.equal(swapTime(5, 0), 0);
  assert.equal(swapTime(-1, 8), 0);
});

test("renderEta needs a measurement and scales with the pixel ratio", () => {
  assert.equal(renderEta(null, 518400, 921600, 13), null);
  assert.equal(renderEta(0, 518400, 921600, 13), null);
  const base = renderEta(500, 518400, 518400, 10, 1);
  assert.equal(base, 5);
  assert.equal(renderEta(500, 518400, 1036800, 10, 1), 10);
  assert.equal(renderEta(500, 518400, 518400, 10, 2), 10);
});

test("renderEta shrinks with progress and scales by the frame rate ratio", () => {
  const full = renderEta(500, 518400, 518400, 10, 1);
  assert.equal(full, 5);
  assert.equal(renderEta(500, 518400, 518400, 10, 1, { progress: 0.5 }), 3);
  assert.equal(renderEta(500, 518400, 518400, 10, 1, { progress: 0.98 }), null);
  assert.equal(
    renderEta(500, 518400, 518400, 10, 1, { proxyFps: 24, finalFps: 60 }),
    13,
  );
  assert.equal(
    renderEta(500, 518400, 518400, 10, 1, { proxyFps: 30, finalFps: 30 }),
    5,
  );
});

test("msPerVideoSecond divides wall time by the video length", () => {
  assert.equal(msPerVideoSecond(6500, 13), 500);
  assert.equal(msPerVideoSecond(0, 13), null);
  assert.equal(msPerVideoSecond(100, 0), null);
});
