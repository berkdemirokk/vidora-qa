import type { CutCrop, EditorialCut } from "../editorial.ts";
import type { SceneTransition } from "../../product-templates.ts";

const c = (scale: number, x: number, y: number): CutCrop => ({ x, y, scale });
const FLASH: SceneTransition = { kind: "flash", duration: 0 };

/**
 * Peak: 80 bpm (half beat 0.375), 13.125 s, 13 shots whose
 * cuts speed up from 1.5 s to 0.75 s, an opening film burn, a red-wash
 * climax with one flash (into the depth shot) and four 1-frame giant letters (the end lockup takes the other two text
 * slots), then a calm 1.5 s closing shot that keeps gliding. No title. Needs the next native build.
 */
export const DORUK_CUT: EditorialCut = {
  id: "doruk",
  tr: "Doruk",
  en: "Peak",
  about: {
    tr: "Hızlanan kesimler, film yanığı ve kırmızı bir doruk anı.",
    en: "Accelerating cuts, film burn and a red peak.",
  },
  bpm: 80,
  // One shot per line, like the shot lists.
  // prettier-ignore
  shots: [
    { start: 0, end: 1.5, source: "hand", crop: c(1.6, 0.62, 0.7), motion: { to: c(1.4, 0.6, 0.68) } },
    { start: 1.5, end: 2.625, source: "photo", crop: c(1.6, 0.6, 0.4), motion: { to: c(1.7, 0.64, 0.4) } },
    { start: 2.625, end: 3.75, source: "context", crop: c(1.3, 0.65, 0.4), motion: { to: c(1.3, 0.57, 0.4) } },
    { start: 3.75, end: 4.875, source: "hand", crop: c(1.65, 0.57, 0.58), motion: { to: c(1.45, 0.58, 0.6) } },
    { start: 4.875, end: 5.625, source: "photo", crop: c(2.0, 0.62, 0.36), motion: { to: c(2.1, 0.64, 0.34) } },
    { start: 5.625, end: 6.375, source: "hand", crop: c(1.4, 0.58, 0.6), motion: { to: c(1.5, 0.57, 0.58) } },
    { start: 6.375, end: 7.125, source: "photo", crop: c(1.2, 0.5, 0.5), motion: { to: c(1.1, 0.5, 0.5) } },
    { start: 7.125, end: 7.875, source: "macro", crop: c(1.6, 0.63, 0.24), motion: { to: c(1.7, 0.6, 0.26) }, transition: { kind: "whip", duration: 0.25, direction: "left" } },
    { start: 7.875, end: 8.625, source: "photo", crop: c(1.5, 0.45, 0.55), motion: { to: c(1.6, 0.46, 0.53), roll: -8 } },
    { start: 8.625, end: 9.375, source: "macro", crop: c(1.2, 0.4, 0.6), motion: { to: c(1.3, 0.42, 0.58) } },
    { start: 9.375, end: 10.125, source: "photo", crop: c(2.2, 0.7, 0.7), motion: { to: c(2.3, 0.68, 0.68) } },
    { start: 10.125, end: 11.625, source: "photo", mode: "depth", crop: c(1, 0, 0), motion: { to: c(1.12, 0.25, -0.08) }, transition: FLASH },
    // Closing context shot: a new frame (the opening is a macro), keeps gliding.
    { start: 11.625, end: 13.125, source: "context", crop: c(1.0, 0.5, 0.5), motion: { to: c(1.1, 0.5, 0.5), style: "glide" }, shade: 0.12 },
  ],
  handheld: { drift: 0.01, roll: 0.35 },
  grade: { warmth: -0.05, saturation: 0.04, contrast: 0.26, fade: 0 },
  look: { grain: 0.3, vignette: 0.2 },
  leaks: [
    // Opening film burn, then the climax's red wash.
    { start: 0.15, end: 0.75, strength: 0.5, color: "#FF4A1C" },
    { start: 8.625, end: 9.375, strength: 0.65, color: "#E3262B" },
  ],
  strobe: {
    at: [8.8, 9.1, 9.5, 9.8],
    size: 0.9,
    font: "poster",
    spots: [
      { x: 0.28, y: 0.16 },
      { x: 0.78, y: 0.82 },
      { x: 0.3, y: 0.7 },
      { x: 0.72, y: 0.25 },
    ],
  },
  end: {
    start: 11.75,
    y: 0.2,
    size: 0.11,
    price: 0.052,
    font: "modern",
    weight: "bold",
    tracking: 0.04,
    animation: "fade",
    exit: "fade",
  },
  // Inside the red wash.
  poster: 8.9,
};
