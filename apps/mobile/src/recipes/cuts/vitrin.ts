import type { CutCrop, EditorialCut } from "../editorial.ts";

const c = (scale: number): CutCrop => ({ x: 0.5, y: 0.5, scale });

/**
 * "Dörtlü vitrin" (LOOK-V2 13): 100 bpm (half beat 0.3 s), 10.2 s. The hook (0-1.2), four photos
 * in a 2x2 collage on a pale ground that pop in one by one with the name on a plate over the
 * crossing of the gutters (1.2-3.0), the price scene (3.0-5.4, cut out of the collage: with a price
 * list "199 / 249 / 299 / 349" the collage stays and carries a pill per cell), the four pictures
 * full frame on hard cuts (5.4, 6.0, 6.6, 7.2), the end card (7.5). Needs the Sprint 4 native
 * build (grid scene); without it the cut is hidden and falls back to signature.
 */
export const VITRIN_CUT: EditorialCut = {
  id: "vitrin",
  tr: "Dörtlü vitrin",
  en: "Four-up showcase",
  about: {
    tr: "Dört fotoğraf tek karede. Fiyatları \"199 / 249 / 299 / 349\" diye yaz.",
    en: "Four photos in one frame. Write prices as \"199 / 249 / 299 / 349\".",
  },
  bpm: 100,
  needs: "sprint4",
  // prettier-ignore
  shots: [
    // The hook's slot: the stage (with no cut-out, the first picture under the name plate).
    { start: 0, end: 1.2, source: "photo", pick: 0, crop: c(1), motion: { to: c(1.06), style: "glide" } },
    { start: 1.2, end: 5.4, source: "photo", layout: "grid", cards: 4, grid: { gap: 0.03, corner: 0.06, stagger: 0.07 }, crop: c(1), motion: { to: c(1.04) } },
    // The four pictures of the collage, full frame: in and out in turn.
    { start: 5.4, end: 6, source: "photo", pick: 0, crop: c(1), motion: { to: c(1.08), style: "glide" } },
    { start: 6, end: 6.6, source: "photo", pick: 1, crop: c(1.08), motion: { to: c(1), style: "glide" } },
    { start: 6.6, end: 7.2, source: "photo", pick: 2, crop: c(1), motion: { to: c(1.08), style: "glide" } },
    { start: 7.2, end: 7.5, source: "photo", pick: 3, crop: c(1.08), motion: { to: c(1.04), style: "glide" } },
    // The end card's slot.
    { start: 7.5, end: 10.2, source: "photo", pick: 0, crop: c(1), motion: { to: c(1.04), style: "glide" } },
  ],
  handheld: { drift: 0, roll: 0 },
  grade: { warmth: 0.02, saturation: 0, contrast: 0.04, fade: 0 },
  look: { grain: 0.06, vignette: 0 },
  cellPrices: { size: 0.045, font: "modern", weight: "bold", fill: "#101010", color: "#F6F0E6" },
  // The collage, all four cells in, the name on its plate.
  poster: 2.6,
};
