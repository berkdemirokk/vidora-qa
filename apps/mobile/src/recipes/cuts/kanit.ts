import type { EditorialCut, CutCrop } from "../editorial.ts";

const c = (scale: number, x: number, y: number): CutCrop => ({ x, y, scale });
const BLUR = { kind: "blur", duration: 0.25 } as const;

/**
 * "Photo to ad", re-directed in the v2 sprint: 96 bpm, 10 s. It opens on the
 * seller's original photo full frame (1.25 s); then the photo drops into the
 * corner as the proof card and AI shots of 0.9-1.25 s push, pull and truck over
 * it (6-10 %/s), the last one a gliding hand shot under the end lockup.
 */
export const KANIT_CUT: EditorialCut = {
  id: "kanit",
  tr: "Fotoğraftan reklama",
  en: "Photo to ad",
  about: {
    tr: "Yapay zekâ çekimleri tam ekran, köşede senin orijinal fotoğrafın.",
    en: "AI shots full frame, your original photo in the corner.",
  },
  bpm: 96,
  // prettier-ignore
  shots: [
    { start: 0, end: 1.25, source: "photo", crop: c(1.0, 0.5, 0.5), motion: { to: c(1.12, 0.5, 0.5), style: "glide" } },
    { start: 1.25, end: 2.1875, source: "context", crop: c(1.15, 0.62, 0.55), motion: { to: c(1.22, 0.58, 0.55), style: "glide" }, transition: BLUR },
    { start: 2.1875, end: 3.125, source: "hand", crop: c(1.5, 0.58, 0.56), motion: { to: c(1.4, 0.57, 0.55), style: "glide" } },
    { start: 3.125, end: 4.0625, source: "macro", crop: c(1.1, 0.55, 0.45), motion: { to: c(1.18, 0.57, 0.44), style: "glide" }, transition: BLUR },
    { start: 4.0625, end: 5.3125, source: "context", crop: c(1.6, 0.38, 0.62), motion: { to: c(1.5, 0.4, 0.6), style: "glide" } },
    { start: 5.3125, end: 6.25, source: "macro", crop: c(1.2, 0.45, 0.4), motion: { to: c(1.28, 0.47, 0.41), style: "glide" }, transition: BLUR },
    // A lateral truck.
    { start: 6.25, end: 7.5, source: "hand", crop: c(1.25, 0.46, 0.58), motion: { to: c(1.25, 0.56, 0.57), style: "glide" } },
    { start: 7.5, end: 8.4375, source: "context", crop: c(1.3, 0.62, 0.45), motion: { to: c(1.38, 0.58, 0.46), style: "glide" }, transition: BLUR },
    // Closing hand shot: a new frame, keeps gliding (about 2.5 %/s).
    { start: 8.4375, end: 10, source: "hand", crop: c(1.2, 0.44, 0.48), motion: { to: c(1.2, 0.52, 0.48), style: "glide" }, transition: BLUR, shade: 0.08 },
  ],
  handheld: { drift: 0, roll: 0 },
  grade: { warmth: -0.08, saturation: -0.12, contrast: -0.06, fade: 0.12 },
  look: { grain: 0.15, vignette: 0.12 },
  // The proof card drops in after the opening photo (on the half-beat grid: 1.25 = 4 x 0.3125).
  inset: { start: 1.25, end: 10, x: 0.17, y: 0.855, width: 0.22, rotation: 0, corner: 0.07, shadow: 0.6 },
  // Top, away from the card; on the half-beat grid (8.4375 = 27 x 0.3125).
  end: {
    start: 8.4375,
    y: 0.2,
    size: 0.11,
    price: 0.052,
    font: "editorial",
    weight: "regular",
    tracking: 0.04,
    animation: "fade",
    exit: "fade",
  },
  poster: 6.0,
};
