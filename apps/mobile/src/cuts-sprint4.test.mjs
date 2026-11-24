// Sprint 4 (WP11) cuts: renk, neden, fiyat, stok, kargo, yorum.
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { assertEndCard, assertLookTexts } from "./test-support/look-v2.mjs";
import { EDITORIAL_CUTS, buildEditorialSpec as buildRawSpec, cutById, cutDuration } from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import { specProblems } from "./product-templates.ts";
import { moodForCut } from "./music/moods.ts";

const AI = ["ai-context.jpg", "ai-hand.jpg", "ai-macro.jpg"];
const NEW = ["renk", "neden", "fiyat", "stok", "kargo", "yorum"];
const BASE = {
  ai: AI, photos: ["photo-0.jpg", "photo-1.jpg"], cutouts: [], name: "Lavanta Yağı", price: "349 TL",
  palette: "ivory", music: null, watermark: false, quality: "1080p",
};
const build = (cut, over = {}) => buildEditorialSpec({ ...BASE, ...over }, cut);
const sha = (v) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

test("the first ten cuts' data is unchanged", () => {
  // Re-pinned for LOOK V2, work package C (docs/look-v2/LOOK-V2.md 13, the one package that may move it):
  // karusel (pale ground, its own price window, no dead title data), kanit (card top-left, four AI shots, price
  // and end slots), pop (the cut-out stays on its ground), signature and lookbook (posters off the end card),
  // detay and kutu (a free top band declared on one context shot). Was 973e1f40.
  assert.equal(
    sha(EDITORIAL_CUTS.slice(0, 10)),
    "47154de2819eca04b31d91c83fc9f3e6d1aa6c597bba759b161d049337fd92a7",
  );
});

for (const id of NEW) {
  test(`${id}: registered, valid in every shape and AI set, on its grid, with the LOOK V2 end card`, () => {
    const cut = cutById(id);
    assert.equal(cut.id, id);
    assert.ok(cut.tr && cut.en && cut.about.tr && cut.about.en);
    assert.ok(cut.look.vignette <= 0.2);
    const half = 30 / cut.bpm;
    for (const ratio of ["9:16", "4:5", "1:1"])
      for (const ai of [AI, [AI[0], AI[1], null], [null, null, null]])
        for (const photos of [["p0.jpg"], ["p0.jpg", "p1.jpg", "p2.jpg", "p3.jpg"]]) {
          const spec = build(cut, { ratio, ai, photos });
          assert.deepEqual(specProblems(spec), [], `${id} ${ratio}`);
          if (ai.filter(Boolean).length < 2 && cut.inset) continue; // falls back to the signature cut
          for (const s of spec.scenes) {
            const q = s.start / half;
            assert.ok(Math.abs(q - Math.round(q)) < 1e-6, `${id} ${s.start} off grid`);
          }
          assertLookTexts(spec, `${id} ${ratio}`);
          assertEndCard(spec, cut, true, `${id} ${ratio}`);
          assert.ok(spec.texts.some((t) => t.start === 0 && t.animation === "cut"), `${id} name on frame 0`);
        }
    assert.ok(cutDuration(cut) >= 10 && cutDuration(cut) <= 15);
    assert.ok(typeof moodForCut(id, cut.bpm) === "string");
  });
}

test("each new cut has its own choreography", () => {
  const sig = (id) => {
    const c = cutById(id);
    return JSON.stringify([c.bpm, c.shots.map((s) => [s.transition?.kind, s.transition?.direction])]);
  };
  // (before/after and grid, "needs" cuts, are one shot with no transition: tested in cuts-integrate.test.mjs)
  const own = EDITORIAL_CUTS.filter((c) => !c.needs);
  assert.equal(new Set(own.map((c) => sig(c.id))).size, own.length);
  // renk: four swatch shots whip in from alternating sides, each under its tinted wash
  const renk = cutById("renk");
  const whips = renk.shots.filter((s) => s.transition?.kind === "whip");
  assert.deepEqual(whips.map((s) => s.transition.direction), ["left", "right", "left", "right"]);
  assert.deepEqual(renk.leaks.map((l) => l.start), whips.map((s) => s.start));
  assert.ok(renk.leaks.length === 4 && renk.leaks.every((l) => l.color));
  // neden: three acts, joined by a zoom and a push
  const neden = cutById("neden").shots.map((s) => s.transition?.kind);
  assert.ok(neden.includes("zoom") && neden.includes("push"));
  // fiyat: vertical whips and a big price line
  const fiyat = cutById("fiyat");
  assert.ok(fiyat.shots.some((s) => s.transition?.direction === "up") && fiyat.shots.some((s) => s.transition?.direction === "down"));
  assert.ok(fiyat.sub.size >= 0.12);
  // The price is on screen as the hero, on the end card and as a chip.
  assert.ok(build(fiyat).texts.filter((t) => t.text === "349 TL").length >= 3);
  // stok: shots shrink, flash into the close, amber pulses
  const stok = cutById("stok");
  const lens = stok.shots.map((s) => s.end - s.start);
  assert.ok(lens[1] > lens[lens.length - 2] * 2);
  assert.equal(stok.shots.at(-1).transition.kind, "flash");
  assert.ok(stok.leaks.every((l) => l.color === "#FFB000"));
  // kargo: a steady 1 s tick between open and close
  const kargo = cutById("kargo");
  assert.ok(kargo.shots.slice(1, -1).every((s) => s.end - s.start === 1));
  // yorum: a small tilted card top-left (LOOK V2 13), shown only with at least 2 AI shots, never over its own photo
  const yorum = build(cutById("yorum"));
  assert.equal(yorum.insets.length, 1);
  assert.ok(yorum.insets[0].width <= 0.3 && yorum.insets[0].rotation !== 0 && yorum.insets[0].x < 0.5 && yorum.insets[0].y < 0.4);
  // (while the card is on screen; it leaves before the price scene)
  assert.ok(yorum.scenes.filter((s) => s.start < yorum.insets[0].end).slice(1).every((s) => s.image !== yorum.insets[0].uri));
  assert.ok(yorum.insets[0].end < yorum.duration);
  assert.equal(build(cutById("yorum"), { ai: [AI[0], null, null] }).insets, undefined);
});
