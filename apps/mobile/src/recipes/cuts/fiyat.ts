import type { SceneTransition } from "../../product-templates.ts";
import type { CutCrop, EditorialCut } from "../editorial.ts";

const c = (scale: number, x: number, y: number): CutCrop => ({ x, y, scale });
// A 0.04 s snap (one frame): a longer whip smeared a sampled frame into a blur with a seam.
const UP: SceneTransition = { kind: "whip", duration: 0.04, direction: "up" };
const DOWN: SceneTransition = { kind: "whip", duration: 0.04, direction: "down" };

/**
 * Price first: 80 bpm, 10.5 s. The price is the headline: it opens as a big
 * line right under the name, and the shots whip vertically (up, then down) as
 * if the price were stepping between two tiers. Cool, crisp grade, no grain.
 * With an old price (the Eski fiyat field shows for this cut) it is struck through
 * under the price line.
 */
export const FIYAT_CUT: EditorialCut = {
  id: "fiyat",
  tr: "Fiyat öne çıksın",
  en: "Price first",
  about: {
    tr: "Fiyat öne çıkar, kareler yukarı aşağı kayar.",
    en: "The price leads; the frames whip up and down.",
  },
  bpm: 80,
  strike: true,
  // prettier-ignore
  shots: [
    { start: 0, end: 1.5, source: "hand", crop: c(1.2, 0.35, 0.5), motion: { to: c(1.12, 0.4, 0.5) } },
    { start: 1.5, end: 2.625, source: "photo", crop: c(1.4, 0.6, 0.45), motion: { to: c(1.55, 0.58, 0.47) }, transition: UP },
    { start: 2.625, end: 3.75, source: "macro", crop: c(1.5, 0.3, 0.6), motion: { to: c(1.3, 0.34, 0.58) }, transition: DOWN },
    { start: 3.75, end: 4.875, source: "context", crop: c(1.25, 0.7, 0.4), motion: { to: c(1.4, 0.66, 0.42) }, transition: UP },
    { start: 4.875, end: 6, source: "photo", crop: c(1.7, 0.4, 0.65), motion: { to: c(1.7, 0.56, 0.65) }, transition: DOWN },
    { start: 6, end: 7.125, source: "hand", crop: c(1.6, 0.7, 0.62), motion: { to: c(1.4, 0.66, 0.6) }, transition: UP },
    { start: 7.125, end: 8.25, source: "macro", crop: c(1.35, 0.55, 0.35), motion: { to: c(1.55, 0.5, 0.38) }, transition: DOWN },
    { start: 8.25, end: 9, source: "photo", crop: c(1.5, 0.35, 0.5), motion: { to: c(1.7, 0.4, 0.46) }, transition: UP },
    // Closing context shot: a new frame, keeps gliding.
    { start: 9, end: 10.5, source: "context", crop: c(1.15, 0.4, 0.55), motion: { to: c(1.05, 0.36, 0.55), style: "glide" }, transition: DOWN },
  ],
  handheld: { drift: 0.003, roll: 0.05 },
  grade: { warmth: -0.12, saturation: -0.02, contrast: 0.2, fade: 0.02 },
  look: { grain: 0, vignette: 0 },
  title: {
    start: 0.375,
    end: 4.5,
    y: 0.3,
    font: "modern",
    weight: "regular",
    tracking: 0.06,
    width: 0.55,
    max: 0.075,
    min: 0.06,
    animation: "fade",
    exit: "fade",
  },
  sub: {
    start: 0.375,
    end: 4.5,
    size: 0.13,
    font: "poster",
    weight: "heavy",
    tracking: 0,
    animation: "pop",
    exit: "cut",
  },
  end: {
    start: 9,
    y: 0.2,
    size: 0.11,
    price: 0.052,
    font: "modern",
    weight: "regular",
    tracking: 0.06,
    animation: "fade",
    exit: "fade",
  },
  poster: 0.9,
};
