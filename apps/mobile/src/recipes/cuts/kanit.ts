import type { EditorialCut, CutCrop } from "../editorial.ts";

const c = (scale: number, x: number, y: number): CutCrop => ({ x, y, scale });
const BLUR = { kind: "blur", duration: 0.25 } as const;

/**
 * "Photo to ad" (LOOK-V2 13): 96 bpm (half beat 0.3125 s), 10 s. The hook (0-1.25), then AI shots
 * of 0.9 s that push, pull and truck while the seller's original photo sits top-left as the proof
 * card with its label under it (1.25-5.0), the price scene (5.0-7.5), the end card.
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
  priceAt: [5, 7.5],
  // prettier-ignore
  shots: [
    // The hook's slot: the stage (with no cut-out, the seller's photo under the name plate).
    { start: 0, end: 1.25, source: "photo", crop: c(1.0, 0.5, 0.5), motion: { to: c(1.12, 0.5, 0.5), style: "glide" } },
    { start: 1.25, end: 2.1875, source: "context", crop: c(1.1, 0.42, 0.44), motion: { to: c(1.18, 0.4, 0.45), style: "glide" } },
    { start: 2.1875, end: 3.125, source: "hand", crop: c(1.22, 0.42, 0.46), motion: { to: c(1.14, 0.41, 0.45), style: "glide" } },
    { start: 3.125, end: 4.0625, source: "macro", crop: c(1.1, 0.45, 0.42), motion: { to: c(1.18, 0.43, 0.43), style: "glide" }, transition: BLUR },
    // A lateral truck.
    { start: 4.0625, end: 5, source: "context", crop: c(1.25, 0.36, 0.5), motion: { to: c(1.25, 0.44, 0.5), style: "glide" } },
    // The price scene's and the end card's slots.
    { start: 5, end: 7.5, source: "hand", crop: c(1.15, 0.46, 0.58), motion: { to: c(1.3, 0.54, 0.57), style: "glide" } },
    { start: 7.5, end: 10, source: "macro", crop: c(1.1, 0.45, 0.4), motion: { to: c(1.3, 0.47, 0.41), style: "glide" } },
  ],
  handheld: { drift: 0, roll: 0 },
  grade: { warmth: -0.08, saturation: -0.12, contrast: -0.06, fade: 0.12 },
  look: { grain: 0.15, vignette: 0.12 },
  // The proof card, top-left, after the hook (on the half-beat grid: 1.25 = 4 x 0.3125), labelled.
  inset: { start: 1.25, end: 5, x: 0.21, y: 0.215, width: 0.24, rotation: -4, corner: 0.08, shadow: 0.7 },
  insetLabel: "real",
  // An AI shot with the proof card and its label.
  poster: 3.0,
};
