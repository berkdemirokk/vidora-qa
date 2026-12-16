/**
 * Pure rules for the cut preview sheet, the photo chooser and
 * the moving cut tiles (WP7, WP9). Tested in src/cut-ux.test.mjs.
 */
import { moodForCut, type MoodId } from "./music/moods.ts";

import { availableCuts, cutShortfall, type EditorialCut } from "./recipes/editorial.ts";

/** Keep the recommended first page stable for returning sellers. */
export const CHOOSER_CUTS = ["signature", "ritim", "sakin-luks"] as const;

export function chooserCuts(photos: readonly string[], cuts: readonly EditorialCut[] = availableCuts()) {
  const usable = cuts.filter(cut => !cutShortfall(cut, { photos, ai: [] }));
  const rank = (cut: EditorialCut) => {
    const i = CHOOSER_CUTS.findIndex(id => id === cut.id);
    return i < 0 ? CHOOSER_CUTS.length : i;
  };
  return usable.sort((a, b) => rank(a) - rank(b));
}

/** Every-day word for a cut's music mood, Turkish and English. */
export const MOOD_WORDS: Readonly<Record<MoodId, { tr: string; en: string }>> = {
  calm: { tr: "Sakin", en: "Calm" },
  balanced: { tr: "Dengeli", en: "Balanced" },
  energetic: { tr: "Hareketli", en: "Lively" },
};

/**
 * The words the editorial builder sets itself, in the language of `t`: the cuts' labelled notes
 * (CutNote.label), the saving pattern ("{0}" = the per cent) and the proof card's label.
 */
export const cutLabels = (t: (tr: string, en: string) => string) => ({
  before: t("ÖNCE", "BEFORE"),
  after: t("SONRA", "AFTER"),
  stock: t("SON ÜRÜNLER", "LAST PIECES"),
  ship: t("KARGOYA HAZIR", "READY TO SHIP"),
  discount: t("%{0} indirim", "{0}% off"),
  real: t("Gerçek foto", "Real photo"),
  caution: t(
    "Görseller temsilidir; sonuçlar kişiden kişiye değişebilir.",
    "Images are illustrative; results vary from person to person.",
  ),
});

export const moodWords = (id: string, bpm: number) =>
  MOOD_WORDS[moodForCut(id, bpm)];

/** Seconds of a loop, frames per second, and the pixel width of its frames. */
export const LOOP_SECONDS = 3;
export const LOOP_FPS = 8;
export const LOOP_WIDTH = 360;

/**
 * The frame times (s) of a cut's short loop: LOOP_SECONDS around its poster
 * moment, kept inside the cut. A cut shorter than the loop plays whole.
 */
export function loopTimes(posterAt: number, duration: number): number[] {
  if (!(duration > 0)) return [];
  const span = Math.min(LOOP_SECONDS, duration);
  const start = Math.max(0, Math.min(posterAt - span / 2, duration - span));
  const count = Math.max(1, Math.round(span * LOOP_FPS));
  return Array.from(
    { length: count },
    (_, i) => Math.round((start + (i * span) / count) * 1000) / 1000,
  );
}

/** Frame to show after `elapsedMs` of a looping strip of `count` frames. */
export const loopFrame = (elapsedMs: number, count: number): number =>
  count <= 1 ? 0 : Math.floor(Math.max(0, elapsedMs) / (1000 / LOOP_FPS)) % count;

/**
 * Indices of the cards nearest the middle of a horizontal shelf (the
 * "centred" ones), at most `max`, closest first. `offset` is the scroll x.
 */
export function centredCards(
  offset: number,
  viewWidth: number,
  card: number,
  gap: number,
  gutter: number,
  count: number,
  max = 2,
): number[] {
  const middle = offset + viewWidth / 2;
  return Array.from({ length: count }, (_, i) => ({
    i,
    d: Math.abs(gutter + i * (card + gap) + card / 2 - middle),
  }))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .slice(0, Math.max(0, max))
    .map((c) => c.i);
}

/**
 * A fixed number of play places: a loop asks for one before it animates and
 * gives it back when it stops, so only a few run at once.
 */
export function createSlots(max: number) {
  const held = new Set<string>();
  return {
    claim(id: string): boolean {
      if (held.has(id)) return true;
      if (held.size >= max) return false;
      held.add(id);
      return true;
    },
    release(id: string): void {
      held.delete(id);
    },
    size: () => held.size,
  };
}

/** Photos still missing for a recipe that needs `min` (never negative). */
export const photosMissing = (min: number, have: number): number =>
  Math.max(0, min - have);
