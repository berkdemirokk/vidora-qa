import type { CutCrop, EditorialCut } from "../editorial.ts";

const c = (scale: number, x: number, y: number): CutCrop => ({ x, y, scale });

/**
 * Unboxing (docs/hedef/rakip-sokumu-video.md section 2), re-directed in the v2
 * sprint: 120 bpm, 11.25 s, ten hard cuts of about 1 s (1.5 s open, 1.75 s
 * close), a handwritten name over the first 1.43 s only, hand and macro
 * textures, and a closing context shot that keeps gliding under the end lockup.
 */
export const KUTU_CUT: EditorialCut = {
  id: "kutu",
  tr: "El yazısı",
  en: "Handwritten",
  about: {
    tr: "El yazısı açılış, dokular ve süzülen bir kahraman karesi.",
    en: "A handwritten opener, textures and a gliding hero frame.",
  },
  bpm: 120,
  // One shot per line, like the shot lists.
  // prettier-ignore
  shots: [
    { start: 0, end: 1.5, source: "macro", crop: c(1.5, 0.4, 0.55), motion: { to: c(1.5, 0.48, 0.55) }, shade: 0.14 },
    { start: 1.5, end: 2.5, source: "photo", crop: c(1.6, 0.55, 0.45), motion: { to: c(1.78, 0.56, 0.44) } },
    { start: 2.5, end: 3.5, source: "context", zone: "top", crop: c(1.3, 0.65, 0.4), motion: { to: c(1.55, 0.63, 0.42) } },
    { start: 3.5, end: 5, source: "photo", mode: "depth", crop: c(1, 0, 0), motion: { to: c(1.2, -0.2, -0.05) } },
    { start: 5, end: 6, source: "macro", crop: c(1.2, 0.55, 0.45), motion: { to: c(1.45, 0.57, 0.43) } },
    { start: 6, end: 7, source: "hand", crop: c(1.7, 0.6, 0.66), motion: { to: c(1.4, 0.6, 0.64) } },
    { start: 7, end: 8.5, source: "photo", crop: c(1.4, 0.4, 0.5), motion: { to: c(1.4, 0.58, 0.5) } },
    // The climax: two half-second shots, then the 1.75 s close.
    { start: 8.5, end: 9, source: "macro", crop: c(1.25, 0.3, 0.6), motion: { to: c(1.17, 0.31, 0.6) } },
    { start: 9, end: 9.5, source: "photo", crop: c(1.8, 0.6, 0.4), motion: { to: c(1.86, 0.59, 0.4) } },
    { start: 9.5, end: 11.25, source: "context", crop: c(1.4, 0.6, 0.5), motion: { to: c(1.28, 0.58, 0.5), style: "glide" }, shade: 0.1 },
  ],
  handheld: { drift: 0.008, roll: 0.3 },
  grade: { warmth: 0.22, saturation: -0.05, contrast: 0.05, fade: 0.06 },
  look: { grain: 0.2, vignette: 0.15 },
  // The handwritten name leaves two frames before the cut.
  title: {
    start: 0,
    end: 1.43,
    y: 0.2,
    x: 0.56,
    font: "script",
    weight: "bold",
    tracking: 0,
    width: 0.52,
    max: 0.11,
    min: 0.075,
    animation: "cut",
    exit: "cut",
  },
  end: {
    start: 9.75,
    y: 0.2,
    size: 0.11,
    price: 0.052,
    font: "editorial",
    weight: "regular",
    tracking: 0.04,
    animation: "fade",
    exit: "fade",
  },
  poster: 0.8,
};
