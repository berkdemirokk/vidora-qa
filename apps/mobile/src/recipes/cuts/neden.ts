import type { SceneTransition } from "../../product-templates.ts";
import type { CutCrop, EditorialCut } from "../editorial.ts";

const c = (scale: number, x: number, y: number): CutCrop => ({ x, y, scale });
const ZOOM: SceneTransition = { kind: "zoom", duration: 0.3 };
const PUSH: SceneTransition = { kind: "push", duration: 0.3 };

/**
 * Three reasons: 100 bpm, 12.3 s in three acts. Each act opens on a wide glide
 * (1.5 s), then two quick hard-cut details (1.2 s, 0.9 s); the acts join with a
 * zoom and a push, so the video counts to three. The name stays on the left in
 * a slim elegant face while the product shows its first reason.
 */
export const NEDEN_CUT: EditorialCut = {
  id: "neden",
  tr: "3 neden",
  en: "3 reasons",
  about: {
    tr: "Geniş bir plan, iki yakın çekim; üç kez tekrar.",
    en: "One wide shot, two close-ups; three times over.",
  },
  bpm: 100,
  // prettier-ignore
  shots: [
    { start: 0, end: 1.5, source: "macro", crop: c(1.15, 0.3, 0.7), motion: { to: c(1.0, 0.36, 0.64), style: "glide" } },
    { start: 1.5, end: 2.7, source: "hand", crop: c(1.5, 0.35, 0.55), motion: { to: c(1.7, 0.42, 0.54) } },
    { start: 2.7, end: 3.6, source: "photo", crop: c(1.6, 0.62, 0.4), motion: { to: c(1.75, 0.56, 0.42) } },
    { start: 3.6, end: 5.1, source: "context", crop: c(1.1, 0.35, 0.5), motion: { to: c(1.28, 0.4, 0.5), style: "glide" }, transition: ZOOM },
    { start: 5.1, end: 6.3, source: "macro", crop: c(1.7, 0.7, 0.35), motion: { to: c(1.5, 0.64, 0.38) } },
    { start: 6.3, end: 7.2, source: "photo", crop: c(2.0, 0.36, 0.7), motion: { to: c(2.0, 0.48, 0.7) } },
    { start: 7.2, end: 8.7, source: "hand", crop: c(1.0, 0.55, 0.5), motion: { to: c(1.22, 0.5, 0.5), style: "glide" }, transition: PUSH },
    { start: 8.7, end: 9.9, source: "context", crop: c(1.6, 0.66, 0.62), motion: { to: c(1.3, 0.6, 0.6) } },
    { start: 9.9, end: 10.8, source: "photo", crop: c(1.35, 0.5, 0.55), motion: { to: c(1.6, 0.5, 0.5) } },
    // Closing context shot: a new frame, keeps gliding.
    { start: 10.8, end: 12.3, source: "context", crop: c(1.05, 0.58, 0.52), motion: { to: c(1.12, 0.55, 0.52), style: "glide" }, transition: { kind: "blur", duration: 0.3 } },
  ],
  handheld: { drift: 0.004, roll: 0.1 },
  grade: { warmth: 0.08, saturation: -0.06, contrast: 0.14, fade: 0.05 },
  look: { grain: 0.18, vignette: 0.1 },
  title: {
    start: 0.3,
    end: 1.5,
    y: 0.73,
    x: 0.36,
    font: "elegant",
    weight: "regular",
    tracking: 0.02,
    width: 0.5,
    max: 0.095,
    min: 0.07,
    animation: "slide",
    exit: "fade",
  },
  end: {
    start: 10.8,
    y: 0.2,
    size: 0.11,
    price: 0.052,
    font: "elegant",
    weight: "regular",
    tracking: 0.02,
    animation: "rise",
    exit: "fade",
  },
  // The count itself: one numeral per act on the left, under the top band (a Sezon hook's), until the lockup.
  notes: [
    { text: "1", start: 0, end: 3.6, x: 0.14, y: 0.3, size: 0.16, font: "elegant", weight: "regular", animation: "fade", exit: "fade" },
    { text: "2", start: 3.6, end: 7.2, x: 0.14, y: 0.3, size: 0.16, font: "elegant", weight: "regular", animation: "fade", exit: "fade" },
    { text: "3", start: 7.2, end: 10.8, x: 0.14, y: 0.3, size: 0.16, font: "elegant", weight: "regular", animation: "fade", exit: "fade" },
  ],
  poster: 4.2,
};
