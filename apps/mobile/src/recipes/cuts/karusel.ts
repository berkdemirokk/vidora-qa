import type { EditorialCut } from "../editorial.ts";

/**
 * "Vitrin karuseli" (LOOK-V2 13): photo cards tilted to the right slide down a diagonal on a
 * pale ground, one slot every beat (84 bpm, 10 s). One pass (0-4.643 s) with the name on a plate
 * low-left and the price top-right from frame 0, then the price scene (4.643-7.5) and the end
 * card. Needs three pictures; with fewer the cut plays its one-photo film.
 */
export const KARUSEL_CUT: EditorialCut = {
  id: "karusel",
  tr: "Vitrin karuseli",
  en: "Showcase carousel",
  about: {
    tr: "Fotoğrafların açık zeminde çapraz bir vitrinde, vuruşla kayarak geçer.",
    en: "Your photos slide down a pale diagonal shelf on the beat.",
  },
  bpm: 84,
  // 13 half beats in: the carousel's one pass ends on the grid.
  priceAt: [4.6429, 7.5],
  shots: [
    {
      start: 0,
      end: 10,
      source: "photo",
      layout: "carousel",
      cards: 7,
      crop: { scale: 1, x: 0.5, y: 0.5 },
      motion: { to: { scale: 1, x: 0.5, y: 0.5 } },
    },
  ],
  handheld: { drift: 0, roll: 0 },
  grade: { warmth: 0.04, saturation: -0.05, contrast: 0.04, fade: 0 },
  look: { grain: 0, vignette: 0 },
  // The cards on their diagonal, the name and the price in place.
  poster: 1.6,
};
