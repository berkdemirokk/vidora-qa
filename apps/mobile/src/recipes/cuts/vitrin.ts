import type { EditorialCut } from "../editorial.ts";

/**
 * "Dörtlü vitrin": four photos in a 2x2 collage that pop in one by one, with a price pill
 * on each cell when the price field is written "199 / 249 / 299 / 349" (one price stays
 * the price line under the name). 100 bpm (half beat 0.3 s), 10.2 s. Needs the Sprint 4
 * native build (grid scene); without it the cut is hidden and falls back to signature.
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
  shots: [
    {
      start: 0,
      end: 10.2,
      source: "photo",
      layout: "grid",
      cards: 4,
      grid: { gap: 0.025, corner: 0.06, stagger: 0.3 },
      backdrop: { top: "#161616", bottom: "#080808", glow: "#222222" },
      shade: 0.22,
      crop: { scale: 1, x: 0.5, y: 0.5 },
      motion: { to: { scale: 1, x: 0.5, y: 0.5 } },
    },
  ],
  handheld: { drift: 0, roll: 0 },
  grade: { warmth: 0.02, saturation: 0, contrast: 0.04, fade: 0 },
  look: { grain: 0.06, vignette: 0.08 },
  title: {
    start: 1.3,
    end: 10.2,
    y: 0.2,
    font: "editorial",
    weight: "regular",
    tracking: 0.04,
    width: 0.7,
    max: 0.1,
    min: 0.06,
    animation: "fade",
    exit: "fade",
  },
  sub: {
    start: 1.3,
    end: 10.2,
    size: 0.04,
    font: "modern",
    weight: "bold",
    tracking: 0.04,
    animation: "fade",
    exit: "fade",
  },
  cellPrices: { size: 0.036, font: "modern", weight: "bold", fill: "#101010", color: "#F6F0E6" },
  // All four cells in.
  poster: 3.3,
};
