import type { SceneTransition } from "../../product-templates.ts";
import type { CutCrop, EditorialCut } from "../editorial.ts";

const c = (scale: number, x: number, y: number): CutCrop => ({ x, y, scale });
const FLASH: SceneTransition = { kind: "flash", duration: 0 };

/**
 * Last pieces: 150 bpm (half beat 0.2 s), 10 s. A countdown: the shots shrink
 * from 1.4 s to 0.4 s, three amber warning pulses mark the last third, and
 * a flash cuts into the closing context glide. The name pops in the lower
 * third at the start, urgent but not shouting.
 */
export const STOK_CUT: EditorialCut = {
  id: "stok",
  tr: "Stok bitiyor",
  en: "Last pieces",
  about: {
    tr: "Geri sayım gibi hızlanan kesimler ve sarı uyarı ışıkları.",
    en: "Countdown cuts that speed up, with amber warning pulses.",
  },
  bpm: 150,
  // prettier-ignore
  shots: [
    { start: 0, end: 1.4, source: "photo", crop: c(1.9, 0.75, 0.3), motion: { to: c(1.7, 0.7, 0.34) } },
    { start: 1.4, end: 2.4, source: "hand", crop: c(1.3, 0.5, 0.65), motion: { to: c(1.5, 0.54, 0.6) } },
    { start: 2.4, end: 3.4, source: "macro", crop: c(1.2, 0.65, 0.5), motion: { to: c(1.4, 0.6, 0.48) } },
    { start: 3.4, end: 4.2, source: "context", crop: c(1.7, 0.3, 0.45), motion: { to: c(1.45, 0.34, 0.47) } },
    { start: 4.2, end: 5, source: "photo", crop: c(1.5, 0.3, 0.55), motion: { to: c(1.5, 0.5, 0.55) } },
    { start: 5, end: 5.6, source: "hand", crop: c(1.7, 0.4, 0.75), motion: { to: c(1.5, 0.45, 0.72) } },
    { start: 5.6, end: 6.2, source: "macro", crop: c(1.5, 0.35, 0.62), motion: { to: c(1.7, 0.4, 0.6) } },
    { start: 6.2, end: 6.8, source: "photo", crop: c(1.3, 0.55, 0.6), motion: { to: c(1.5, 0.6, 0.55) } },
    { start: 6.8, end: 7.2, source: "context", crop: c(1.5, 0.7, 0.6), motion: { to: c(1.3, 0.66, 0.58) } },
    { start: 7.2, end: 7.6, source: "hand", crop: c(1.2, 0.6, 0.55), motion: { to: c(1.4, 0.55, 0.52) } },
    { start: 7.6, end: 8, source: "macro", crop: c(1.4, 0.55, 0.3), motion: { to: c(1.6, 0.6, 0.34) } },
    { start: 8, end: 8.4, source: "photo", crop: c(1.6, 0.5, 0.35), motion: { to: c(1.4, 0.5, 0.42) } },
    // Closing context shot: a new frame, keeps gliding. y 0.47 (was 0.52): at 0.52 the bottle cap rose into
    // the price line of the end lockup (run 45: dark ink on a black cap).
    { start: 8.4, end: 10, source: "context", crop: c(1.2, 0.52, 0.47), motion: { to: c(1.3, 0.5, 0.47), style: "glide" }, transition: FLASH },
  ],
  handheld: { drift: 0.008, roll: 0.25 },
  grade: { warmth: 0.1, saturation: 0.02, contrast: 0.18, fade: 0 },
  look: { grain: 0.25, vignette: 0.15 },
  leaks: [
    { start: 5, end: 5.4, strength: 0.4, color: "#FFB000" },
    { start: 6.2, end: 6.6, strength: 0.45, color: "#FFB000" },
    { start: 7.2, end: 7.5, strength: 0.5, color: "#FFB000" },
  ],
  title: {
    start: 0.2,
    end: 1.4,
    y: 0.74,
    x: 0.5,
    font: "poster",
    weight: "heavy",
    tracking: 0.02,
    width: 0.62,
    max: 0.11,
    min: 0.075,
    animation: "cut",
    exit: "cut",
  },
  end: {
    start: 8.4,
    y: 0.2,
    size: 0.11,
    price: 0.052,
    font: "poster",
    weight: "heavy",
    tracking: 0.02,
    animation: "cut",
    exit: "fade",
  },
  // The promise itself, on the amber pulses; gone when the lockup takes the top band.
  notes: [
    { text: "SON ÜRÜNLER", label: "stock", start: 5, end: 8.4, x: 0.5, y: 0.14, size: 0.07, font: "poster", weight: "heavy", tracking: 0.06, animation: "cut", exit: "cut" },
  ],
  poster: 5.2,
};
