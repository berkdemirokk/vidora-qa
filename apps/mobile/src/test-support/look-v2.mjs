// Helpers for tests of the LOOK V2 editorial builder (recipes/look.ts, docs/look-v2/LOOK-V2.md):
// which scenes are still the cut's own shots, and which text plays which step of the ladder.
import assert from "node:assert/strict";
import { cutDuration, cutWindows, editorialRoute } from "../recipes/editorial.ts";
import { FEED_BAND, ratioLayout } from "../recipes/build.ts";
import { boxOf, endAt } from "../recipes/look.ts";
import { STAGE_FILMS } from "../recipes/stage.ts";

/**
 * One or two sources (LOOK V2 10.1): the video is the cut's one-photo film (the stage film, or the
 * frame kit without a usable cut-out), not its shot list. The tests of the shot lists hand those
 * cases to assertOnePhotoFilm.
 */
export const onePhoto = (input, cut) => editorialRoute(input, cut).route !== "photo";

/**
 * A one-photo film with a name and a price: only cut-out and photo scenes, the cut's length, the
 * end card where endAt says, a word on frame 0 with `cut`, the hero price when the film's table
 * says, name and price on the end card, at most `cap` texts, every text heavy and in the band.
 */
export function assertOnePhotoFilm(spec, input, given, { name, price }, cap = 6, label = "") {
  const { route, cut } = editorialRoute(input, given);
  assert.notEqual(route, "photo", label);
  assertLookTexts(spec, label);
  assertInBand(spec, label);
  assert.ok(spec.texts.length <= cap, `${label} ${spec.texts.length} texts`);
  assert.equal(spec.duration, cutDuration(cut), label);
  const e0 = endAt(cut);
  assert.ok(Math.abs(spec.scenes.at(-1).start - e0) < 1e-6, `${label} end card at ${spec.scenes.at(-1).start}`);
  // (the frame kit plays the stage film too: its photo is the card on the ground)
  assert.ok(spec.scenes.every((s) => s.mode === "cutout" || s.mode === "photo" || s.mode === "depth"), `${label} scene modes`);
  const texts = spec.texts.filter((t) => t.end - t.start > 0.1);
  assert.ok(texts.some((t) => t.start === 0 && t.animation === "cut"), `${label} a word on frame 0`);
  for (const t of texts.filter((x) => x.start >= e0 - 1e-6)) assert.equal(t.end, spec.duration, `${label} ${t.text} stays to the end`);
  // (one item, or one per line on the side-by-side card)
  if (name) assert.ok(texts.some((t) => t.start >= e0 - 1e-6 && name.toLocaleUpperCase("tr").includes(t.text.toLocaleUpperCase("tr"))), `${label} end name`);
  if (price) {
    const hero = texts.find((t) => t.text === price && t.size >= 0.1 && t.start < e0);
    assert.ok(hero, `${label} hero price`);
    // The table's time, or 0.3 s into its scene when that is earlier (Retail's big old price may hold it to the table's time).
    const scene = spec.scenes.filter((s) => s.start <= hero.start + 1e-6).at(-1).start;
    assert.ok(hero.start <= STAGE_FILMS[cut.id].price + 1e-3 && hero.start - scene <= 0.76, `${label} hero at ${hero.start}`);
    assert.ok(texts.some((t) => t.text === price && t.start >= e0 - 1e-6), `${label} end price`);
  }
}

/** A stage scene: the cut-out on a designed ground (the pop shot stands over a picture instead). */
export const isStage = (s) => s.mode === "cutout" && !s.background?.image;

/**
 * The scenes that are the cut's own shots playing whole (outside the hook, price and end-card
 * windows): [{ scene, shot, index }], `index` = the shot's place in the cut.
 */
export function ownScenes(spec, cut, hero = true) {
  const w = cutWindows(cut, hero);
  const out = [];
  spec.scenes.forEach((scene, i) => {
    const end = spec.scenes[i + 1]?.start ?? spec.duration;
    if (i === 0 || isStage(scene) || scene.start >= w.end - 1e-6) return;
    if (hero && scene.start >= w.price[0] - 1e-6 && scene.start < w.price[1] - 1e-6) return;
    const index = cut.shots.findIndex((s) => Math.abs(s.start - scene.start) < 1e-6 && Math.abs(s.end - end) < 1e-6);
    if (index >= 0) out.push({ scene, shot: cut.shots[index], index });
  });
  return out;
}

/** The ladder's texts by role (one-frame strobe letters left out). */
export function ladderOf(spec, cut, { name = "", price = "" } = {}) {
  const hero = /\d/.test(price) && !/[/|;]/.test(price);
  const w = cutWindows(cut, hero);
  const texts = spec.texts.filter((t) => t.end - t.start > 0.1);
  const same = (t, s) => !!s && t.text.toLocaleUpperCase("tr") === s.toLocaleUpperCase("tr");
  const upper = name.toLocaleUpperCase("tr");
  // The name on frame 0: one item, or one per line (next build).
  const hookName = name
    ? texts.filter((t) => t.start === 0 && !t.strike && upper.includes(t.text.toLocaleUpperCase("tr")))
    : [];
  return {
    windows: w,
    hero: texts.find((t) => t.text === price && t.start >= w.price[0] - 1e-6 && t.end <= w.price[1] + 1e-6 && t.size >= 0.1) ?? null,
    hookName,
    hookText: hookName.map((t) => t.text).join(" "),
    // (one item, or the first of one per line on the side-by-side card)
    endName: texts.find((t) => (same(t, name) || (!!name && !t.strike && t.text !== price && upper.includes(t.text.toLocaleUpperCase("tr")))) && t.start >= w.end - 1e-6) ?? null,
    endPrice: texts.find((t) => t.text === price && t.start >= w.end - 1e-6 && !t.strike) ?? null,
    end: texts.filter((t) => t.start >= w.end - 1e-6),
    chips: texts.filter((t) => t.text === price && t.size <= 0.05 && !!t.fill && t.start < w.end - 1e-6),
    old: texts.filter((t) => t.strike),
  };
}

/** The rules every LOOK V2 text keeps (section 4, rule 8; 5.3): heavy, never tiny, never a lockup. */
export function assertLookTexts(spec, label = "") {
  for (const t of spec.texts) {
    assert.equal(t.weight, "heavy", `${label} ${t.text} weight`);
    assert.ok(t.size >= 0.04 - 1e-9, `${label} ${t.text} size ${t.size}`);
    assert.equal(t.lockup, undefined, `${label} ${t.text} lockup`);
    assert.ok(t.start >= 0 && t.end <= spec.duration + 1e-9 && t.start < t.end, `${label} ${t.text} window`);
  }
}

/** The end card: every text of it stays to the last frame; the last scene starts where cutWindows says. */
export function assertEndCard(spec, cut, hero = true, label = "") {
  const w = cutWindows(cut, hero);
  assert.equal(spec.duration, cutDuration(cut), label);
  assert.ok(Math.abs(spec.scenes.at(-1).start - w.end) < 1e-6, `${label} end card at ${spec.scenes.at(-1).start}, not ${w.end}`);
  for (const t of spec.texts.filter((x) => x.start >= w.end - 1e-6))
    assert.equal(t.end, spec.duration, `${label} ${t.text} stays to the end`);
}

/** Every text's box inside the shape's text band: above 0.80 H in 9:16, inside FEED_BAND in 4:5 and 1:1. */
export function assertInBand(spec, label = "") {
  const layout = ratioLayout(spec.ratio);
  for (const t of spec.texts.filter((x) => x.end - x.start > 0.1)) {
    const b = boxOf(t, layout);
    assert.ok(b.lines <= 2, `${label} ${t.text} lines`);
    const [top, bottom] = layout.box ? [FEED_BAND.top, FEED_BAND.bottom] : [0.08, 0.8];
    assert.ok(t.y - b.h / 2 >= top - 2e-3 && t.y + b.h / 2 <= bottom + 2e-3, `${label} ${t.text} at ${t.y}`);
  }
}

/**
 * The LOOK V2 texts of a built video with a name and a price: the name on frame 0 with `cut`, the
 * hero price landing between 30 % and 56 % (kanit's 5.625 s of 10 is the table's 56 %), name and price on the end card to the last frame,
 * nothing thin, tiny or out of the band, at most `cap` texts. Returns ladderOf().
 */
export function assertLadder(spec, cut, { name, price }, cap = 6, label = "") {
  assertLookTexts(spec, label);
  assertInBand(spec, label);
  assert.ok(spec.texts.length <= cap, `${label} ${spec.texts.length} texts`);
  const l = ladderOf(spec, cut, { name, price });
  if (name) {
    assert.ok(l.hookName.length >= 1, `${label} name on frame 0`);
    for (const t of l.hookName) assert.equal(t.animation, "cut", label);
    assert.ok(l.endName, `${label} end name`);
  }
  if (l.windows.price[1] > l.windows.price[0]) {
    assert.ok(l.hero, `${label} hero price`);
    assert.ok(l.hero.start >= 0.3 * spec.duration - 1e-6 && l.hero.start <= 0.565 * spec.duration, `${label} hero at ${l.hero.start}`);
    assert.ok(l.endPrice, `${label} end price`);
  }
  assertEndCard(spec, cut, l.windows.price[1] > l.windows.price[0], label);
  return l;
}

/**
 * A built spec with its windows as the builder means them. finishSpec ends a text, a shape or a card
 * half a frame before the scene start it ends on (the renderer keeps it while t <= end, so it would
 * be drawn on that scene's first frame); here such an end is that start again, so the layout tests
 * read scene-aligned windows. The half-frame rule itself is tested on the raw spec (look-v2.test.mjs).
 */
export function whole(spec) {
  const starts = spec.scenes.slice(1).map((s) => s.start);
  const fix = (t) => {
    const at = starts.find((s) => Math.abs(s - 1 / 60 - t.end) < 2e-4);
    return at === undefined ? t : { ...t, end: at };
  };
  return {
    ...spec,
    texts: spec.texts.map(fix),
    ...(spec.shapes ? { shapes: spec.shapes.map(fix) } : {}),
    ...(spec.insets ? { insets: spec.insets.map(fix) } : {}),
  };
}
