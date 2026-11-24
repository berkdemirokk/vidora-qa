// Run with: node --test apps/mobile/src/seasons.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import {
  SEASON_PACKS,
  activeSeasonIds,
  dressSpec,
  packCutsExist,
  seasonById,
  seasonMusic,
  seasonShelf,
} from "./seasons.ts";
import { buildEditorialSpec as buildRawSpec, cutById } from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import { specProblems } from "./product-templates.ts";
import { MOOD_IDS } from "./music/moods.ts";
import { setSprint4Native } from "./native-gate.ts";

const HEX = /^#[0-9A-Fa-f]{6}$/;
const d = (y, m, day) => new Date(y, m - 1, day);

test("every pack is complete and names a real cut", () => {
  assert.equal(SEASON_PACKS.length, 6);
  assert.ok(packCutsExist());
  assert.equal(new Set(SEASON_PACKS.map((p) => p.id)).size, 6);
  for (const p of SEASON_PACKS) {
    for (const c of [...Object.values(p.backdrop), p.ink, p.leak, p.particles.color])
      assert.match(c, HEX, p.id);
    assert.ok(MOOD_IDS.includes(p.mood));
    assert.ok(p.hook.tr && p.hook.en && p.tr && p.en);
    assert.ok(p.particles.count >= 1 && p.particles.count <= 120);
    assert.ok(["snow", "confetti", "sparkle"].includes(p.particles.kind));
  }
});

test("active season comes first, the rest stay reachable", () => {
  const first = (date) => seasonShelf(date)[0];
  assert.equal(first(d(2026, 12, 15)).pack.id, "yilbasi");
  assert.equal(first(d(2026, 2, 10)).pack.id, "sevgililer");
  assert.equal(first(d(2026, 11, 25)).pack.id, "karacuma");
  assert.equal(first(d(2026, 5, 5)).pack.id, "anneler");
  assert.equal(first(d(2026, 6, 10)).pack.id, "babalar");
  assert.equal(first(d(2026, 3, 1)).pack.id, "ramazan");
  for (const date of [d(2026, 12, 15), d(2026, 8, 1)]) {
    const shelf = seasonShelf(date);
    assert.equal(shelf.length, 6);
    assert.deepEqual(shelf.map((s) => s.pack.id).sort(), SEASON_PACKS.map((p) => p.id).sort());
    assert.ok(shelf.every((s) => s.testID === "season-" + s.pack.id));
  }
});

test("outside every window no pack is active and order is the pack order", () => {
  assert.deepEqual(activeSeasonIds(d(2026, 8, 1)), []);
  assert.deepEqual(
    seasonShelf(d(2026, 8, 1)).map((s) => s.pack.id),
    SEASON_PACKS.map((p) => p.id),
  );
  assert.ok(seasonShelf(d(2026, 12, 15))[0].active);
});

test("dressing keeps the spec valid and adds particles, leak and hook", () => {
  setSprint4Native(true);
  const photo = "file:///a.jpg";
  for (const pack of SEASON_PACKS) {
    const base = buildEditorialSpec(
      {
        ai: [photo, photo, photo],
        photos: [photo, photo],
        cutouts: [null, null],
        name: "Lavanta Yağı",
        price: "349 TL",
        palette: pack.palette,
        music: null,
        watermark: false,
        quality: "720p",
      },
      cutById(pack.cut),
    );
    const out = dressSpec(base, pack, "tr");
    assert.deepEqual(specProblems(out), [], pack.id);
    assert.equal(out.particles.kind, pack.particles.kind);
    assert.equal(out.leaks.at(-1).color, pack.leak);
    assert.equal(out.texts.at(-1).text, pack.hook.tr);
    assert.equal(out.background.top, pack.backdrop.top);
    assert.equal(out.duration, base.duration);
  }
  assert.equal(dressSpec({ x: 1 }, null).x, 1);
  setSprint4Native(false);
});

test("music mood follows the pack", () => {
  assert.equal(seasonMusic({ mood: "calm", climax: 3 }, seasonById("babalar")).mood, "energetic");
  assert.equal(seasonMusic({ mood: "calm" }, null).mood, "calm");
  assert.equal(seasonById("nope"), null);
});
