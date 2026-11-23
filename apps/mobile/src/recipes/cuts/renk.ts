import type { SceneTransition } from "../../product-templates.ts";
import type { CutCrop, EditorialCut } from "../editorial.ts";

const c = (scale: number, x: number, y: number): CutCrop => ({ x, y, scale });
const WHIP = (direction: "left" | "right"): SceneTransition => ({
  kind: "whip",
  duration: 0.25,
  direction,
});

/**
 * Colour options: 120 bpm, 10.5 s. A photo collage opens, then nine 0.75 s
 * swatch shots whip in from alternating sides, four of them flushed with a
 * tinted film wash (rose, amber, blue, green) like a colour chip. The name sits
 * in the lower third; the closing hand shot glides under the end lockup.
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
  // prettier-ignore
  shots: [
    { start: 0, end: 1.5, source: "photo", cards: 3, crop: c(1.0, 0.5, 0.5), motion: { to: c(1.12, 0.5, 0.5), style: "glide" } },
    { start: 1.5, end: 2.25, source: "macro", crop: c(1.3, 0.35, 0.4), motion: { to: c(1.5, 0.38, 0.42) }, transition: WHIP("left") },
    { start: 2.25, end: 3, source: "hand", crop: c(1.5, 0.66, 0.6), motion: { to: c(1.28, 0.62, 0.58) }, transition: WHIP("right") },
    { start: 3, end: 3.75, source: "photo", crop: c(1.8, 0.3, 0.6), motion: { to: c(1.95, 0.36, 0.57) }, transition: WHIP("left") },
    { start: 3.75, end: 4.5, source: "context", crop: c(1.2, 0.7, 0.45), motion: { to: c(1.3, 0.62, 0.45) }, transition: WHIP("right") },
    { start: 4.5, end: 5.25, source: "macro", crop: c(1.5, 0.6, 0.3), motion: { to: c(1.3, 0.56, 0.32) }, transition: WHIP("left") },
    { start: 5.25, end: 6, source: "photo", crop: c(1.5, 0.7, 0.4), motion: { to: c(1.7, 0.66, 0.42) }, transition: WHIP("right") },
    { start: 6, end: 6.75, source: "hand", crop: c(1.3, 0.4, 0.62), motion: { to: c(1.45, 0.43, 0.6) }, transition: WHIP("left") },
    { start: 6.75, end: 7.5, source: "context", crop: c(1.1, 0.3, 0.55), motion: { to: c(1.3, 0.34, 0.52) }, transition: WHIP("right") },
    { start: 7.5, end: 9, source: "macro", crop: c(1.3, 0.45, 0.6), motion: { to: c(1.15, 0.5, 0.58) }, transition: WHIP("left") },
    // Closing hand shot: a new frame, keeps gliding.
    { start: 9, end: 10.5, source: "hand", crop: c(1.1, 0.56, 0.46), motion: { to: c(1.2, 0.54, 0.46), style: "glide" }, transition: { kind: "blur", duration: 0.25 } },
  ],
  handheld: { drift: 0.005, roll: 0.1 },
  grade: { warmth: 0.04, saturation: 0.12, contrast: 0.08, fade: 0.04 },
  look: { grain: 0.12, vignette: 0.05 },
  leaks: [
    { start: 1.5, end: 2, strength: 0.4, color: "#E8607A" },
    { start: 3, end: 3.5, strength: 0.4, color: "#F2A33A" },
    { start: 4.5, end: 5, strength: 0.4, color: "#4FA3D9" },
    { start: 6, end: 6.5, strength: 0.4, color: "#6BBF8A" },
  ],
  title: {
    start: 0.25,
    end: 1.5,
    y: 0.74,
    font: "modern",
    weight: "bold",
    tracking: 0.04,
    width: 0.6,
    max: 0.1,
    min: 0.07,
    animation: "pop",
    exit: "fade",
  },
  end: {
    start: 9,
    y: 0.2,
    size: 0.11,
    price: 0.052,
    font: "modern",
    weight: "bold",
    tracking: 0.04,
    animation: "pop",
    exit: "fade",
  },
  poster: 3.2,
};
