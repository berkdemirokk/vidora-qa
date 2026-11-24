import type { SceneTransition } from "../../product-templates.ts";
import type { CutCrop, EditorialCut } from "../editorial.ts";

const c = (scale: number, x: number, y: number): CutCrop => ({ x, y, scale });
const WHIP = (direction: "left" | "right"): SceneTransition => ({
  kind: "whip",
  duration: 0.25,
  direction,
});

/**
 * Colour options (LOOK-V2 13): 120 bpm, 10.5 s. The hook on a two-colour ground (0-1.5), a
 * collage of three photos on cream (1.5-3.0), then four 0.5 s swatch shots that whip in from
 * alternating sides, each flushed with a tinted film wash (rose, amber, blue, green) like a colour
 * chip, the price scene (5.0-7.5) and the end card.
 */
export const RENK_CUT: EditorialCut = {
  id: "renk",
  tr: "Renk seçenekleri",
  en: "Colour options",
  about: {
    tr: "Renkli ışık geçişleriyle hızlı bir renk gösterimi.",
    en: "A quick colour showcase with tinted light washes.",
  },
  bpm: 120,
  priceAt: [5, 7.5],
  // prettier-ignore
  shots: [
    // The hook's slot: the stage (with no cut-out, the macro under the name plate).
    { start: 0, end: 1.5, source: "macro", crop: c(1.2, 0.5, 0.45), motion: { to: c(1.3, 0.5, 0.45), style: "glide" } },
    { start: 1.5, end: 3, source: "photo", cards: 3, crop: c(1.0, 0.5, 0.5), motion: { to: c(1.12, 0.5, 0.5), style: "glide" } },
    { start: 3, end: 3.5, source: "macro", crop: c(1.3, 0.35, 0.4), motion: { to: c(1.5, 0.38, 0.42) }, transition: WHIP("left") },
    { start: 3.5, end: 4, source: "hand", crop: c(1.5, 0.66, 0.6), motion: { to: c(1.28, 0.62, 0.58) }, transition: WHIP("right") },
    { start: 4, end: 4.5, source: "photo", crop: c(1.8, 0.3, 0.6), motion: { to: c(1.95, 0.36, 0.57) }, transition: WHIP("left") },
    { start: 4.5, end: 5, source: "context", crop: c(1.2, 0.7, 0.45), motion: { to: c(1.3, 0.62, 0.45) }, transition: WHIP("right") },
    // The price scene's and the end card's slots.
    { start: 5, end: 7.5, source: "context", crop: c(1.1, 0.4, 0.62), motion: { to: c(1.3, 0.43, 0.6) } },
    { start: 7.5, end: 10.5, source: "hand", crop: c(1.3, 0.45, 0.6), motion: { to: c(1.08, 0.5, 0.58), style: "glide" } },
  ],
  handheld: { drift: 0.005, roll: 0.1 },
  grade: { warmth: 0.04, saturation: 0.12, contrast: 0.08, fade: 0.04 },
  look: { grain: 0.12, vignette: 0.05 },
  leaks: [
    { start: 3, end: 3.4, strength: 0.4, color: "#E8607A" },
    { start: 3.5, end: 3.9, strength: 0.4, color: "#F2A33A" },
    { start: 4, end: 4.4, strength: 0.4, color: "#4FA3D9" },
    { start: 4.5, end: 4.9, strength: 0.4, color: "#6BBF8A" },
  ],
  // The three-card collage.
  poster: 2.5,
};
