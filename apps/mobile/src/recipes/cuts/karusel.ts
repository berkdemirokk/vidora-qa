import type { EditorialCut } from "../editorial.ts";

/**
 * "Vitrin karuseli": rotated photo cards on a dark diagonal shelf slide one
 * slot every beat (84 bpm). 10 s = 14 beats = two cycles of 7 cards, so the
 * last frame equals the first. Texts are static (`cut`), so the loop has no fade.
 * Needs the next native build (carousel layout, text x, `cut` animation).
 */
export const KARUSEL_CUT: EditorialCut = {
  id: "karusel",
  tr: "Vitrin karuseli",
  en: "Showcase carousel",
  about: {
    tr: "Fotoğrafların koyu zeminde çapraz bir vitrinde, vuruşla kayarak döner.",
    en: "Your photos turn on a dark diagonal shelf, sliding on the beat.",
  },
  bpm: 84,
  shots: [
    {
      start: 0,
      end: 10,
      source: "photo",
      layout: "carousel",
      cards: 7,
      backdrop: { top: "#121212", bottom: "#050505", glow: "#1A1A1A" },
      crop: { scale: 1, x: 0.5, y: 0.5 },
      motion: { to: { scale: 1, x: 0.5, y: 0.5 } },
    },
  ],
  handheld: { drift: 0, roll: 0 },
  grade: { warmth: 0.04, saturation: -0.15, contrast: 0.08, fade: 0 },
  look: { grain: 0, vignette: 0 },
  title: {
    start: 0,
    end: 10,
    x: 0.64,
    y: 0.2,
    font: "script",
    weight: "bold",
    tracking: 0,
    width: 0.5,
    max: 0.12,
    min: 0.075,
    animation: "cut",
    exit: "cut",
  },
  // The bundled serif has no italic face, so the small line is upright.
  sub: {
    start: 0,
    end: 10,
    size: 0.034,
    x: 0.66,
    font: "editorial",
    weight: "regular",
    tracking: 0.04,
    animation: "cut",
    exit: "cut",
  },
  // Mid-slide.
  poster: 0.35,
};
