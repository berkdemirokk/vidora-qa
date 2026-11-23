import type { SceneTransition } from "../../product-templates.ts";
import type { CutCrop, EditorialCut } from "../editorial.ts";

const c = (scale: number, x: number, y: number): CutCrop => ({ x, y, scale });
const PUSH: SceneTransition = { kind: "push", duration: 0.25 };

/**
 * Ready to ship: 60 bpm (half beat 0.5 s), 11 s. A conveyor: ten shots
 * (the first and last 1.5 s, the rest 1 s), each pushed in by the next, a steady tick with no speed-up.
 * The name sits low on the left in a clean system face while the product is
 * packed; the closing hand shot glides under the end lockup.
 */
export const KARGO_CUT: EditorialCut = {
  id: "kargo",
  tr: "Kargoya hazır",
  en: "Ready to ship",
  about: {
    tr: "Her saniye bir kare: düzenli, temiz, gönderime hazır.",
    en: "One frame a second: steady, clean, ready to go.",
  },
  bpm: 60,
  // prettier-ignore
  shots: [
    { start: 0, end: 1.5, source: "context", crop: c(1.1, 0.6, 0.5), motion: { to: c(1.25, 0.55, 0.5), style: "glide" } },
    { start: 1.5, end: 2.5, source: "photo", crop: c(1.2, 0.5, 0.5), motion: { to: c(1.4, 0.5, 0.48) }, transition: PUSH },
    { start: 2.5, end: 3.5, source: "hand", crop: c(1.35, 0.6, 0.55), motion: { to: c(1.2, 0.56, 0.55) }, transition: PUSH },
    { start: 3.5, end: 4.5, source: "macro", crop: c(1.5, 0.4, 0.45), motion: { to: c(1.35, 0.46, 0.45) }, transition: PUSH },
    { start: 4.5, end: 5.5, source: "photo", crop: c(1.65, 0.42, 0.6), motion: { to: c(1.85, 0.46, 0.57) }, transition: PUSH },
    { start: 5.5, end: 6.5, source: "context", crop: c(1.4, 0.38, 0.58), motion: { to: c(1.55, 0.4, 0.6) }, transition: PUSH },
    { start: 6.5, end: 7.5, source: "macro", crop: c(1.25, 0.66, 0.55), motion: { to: c(1.25, 0.46, 0.55) }, transition: PUSH },
    { start: 7.5, end: 8.5, source: "hand", crop: c(1.5, 0.5, 0.7), motion: { to: c(1.3, 0.5, 0.68) }, transition: PUSH },
    { start: 8.5, end: 9.5, source: "photo", crop: c(1.35, 0.58, 0.45), motion: { to: c(1.55, 0.56, 0.47) }, transition: PUSH },
    // Closing hand shot: a new frame, keeps gliding.
    { start: 9.5, end: 11, source: "hand", crop: c(1.2, 0.36, 0.5), motion: { to: c(1.3, 0.38, 0.5), style: "glide" }, transition: PUSH },
  ],
  handheld: { drift: 0.002, roll: 0.05 },
  grade: { warmth: 0.02, saturation: -0.08, contrast: 0.06, fade: 0.08 },
  look: { grain: 0.1, vignette: 0.08 },
  title: {
    start: 0.5,
    end: 1.5,
    y: 0.73,
    x: 0.34,
    font: "system",
    weight: "bold",
    tracking: 0.02,
    width: 0.5,
    max: 0.09,
    min: 0.065,
    animation: "slide",
    exit: "cut",
  },
  end: {
    start: 9.5,
    y: 0.2,
    size: 0.11,
    price: 0.052,
    font: "system",
    weight: "bold",
    tracking: 0.02,
    animation: "slide",
    exit: "fade",
  },
  // The promise itself, from the third frame (a Sezon hook has the top band until 2 s) to the lockup.
  notes: [
    { text: "KARGOYA HAZIR", label: "ship", start: 2.5, end: 9.5, x: 0.5, y: 0.14, size: 0.05, font: "system", weight: "bold", tracking: 0.1, animation: "fade", exit: "fade" },
  ],
  poster: 5,
};
