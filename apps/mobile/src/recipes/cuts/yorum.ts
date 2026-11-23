import type { CutCrop, EditorialCut } from "../editorial.ts";

const c = (scale: number, x: number, y: number): CutCrop => ({ x, y, scale });
const BLUR = { kind: "blur", duration: 0.4 } as const;

/**
 * Photo card: 75 bpm (half beat 0.4 s), 11.2 s. Slow, warm AI shots
 * with soft blur joins; from 1.6 s a large tilted photo card (the seller's
 * first photo, never presented as a customer's) sits low right and stays while the
 * frames glide behind it. Only AI shots play full frame so the card is never on
 * top of its own picture. Needs 2 AI shots (else the signature cut).
 */
export const YORUM_CUT: EditorialCut = {
  id: "yorum",
  tr: "Fotoğraf kartı",
  en: "Photo card",
  about: {
    tr: "Sıcak, yavaş kareler ve köşede eğik bir fotoğraf kartı.",
    en: "Warm, slow frames with a tilted photo card in the corner.",
  },
  bpm: 75,
  // prettier-ignore
  shots: [
    { start: 0, end: 1.6, source: "macro", crop: c(1.35, 0.7, 0.35), motion: { to: c(1.2, 0.64, 0.4), style: "glide" } },
    { start: 1.6, end: 3.2, source: "hand", crop: c(1.2, 0.4, 0.5), motion: { to: c(1.35, 0.46, 0.5), style: "glide" }, transition: BLUR },
    { start: 3.2, end: 4.8, source: "context", crop: c(1.1, 0.35, 0.45), motion: { to: c(1.3, 0.4, 0.46), style: "glide" }, transition: BLUR },
    { start: 4.8, end: 6.4, source: "macro", crop: c(1.4, 0.26, 0.6), motion: { to: c(1.4, 0.44, 0.58), style: "glide" }, transition: BLUR },
    { start: 6.4, end: 8, source: "hand", crop: c(1.5, 0.62, 0.68), motion: { to: c(1.3, 0.58, 0.64), style: "glide" }, transition: BLUR },
    { start: 8, end: 9.6, source: "context", crop: c(1.25, 0.58, 0.58), motion: { to: c(1.12, 0.64, 0.58), style: "glide" }, transition: BLUR },
    // Closing hand shot: a new frame, keeps gliding.
    { start: 9.6, end: 11.2, source: "hand", crop: c(1.3, 0.3, 0.52), motion: { to: c(1.2, 0.34, 0.52), style: "glide" }, transition: BLUR },
  ],
  handheld: { drift: 0.003, roll: 0.08 },
  grade: { warmth: 0.25, saturation: -0.04, contrast: 0.02, fade: 0.1 },
  look: { grain: 0.22, vignette: 0.1 },
  // The review card, after the opening.
  inset: { start: 1.6, end: 11.2, x: 0.7, y: 0.72, width: 0.42, rotation: -4, corner: 0.08, shadow: 0.7 },
  title: {
    start: 0.4,
    end: 1.6,
    y: 0.2,
    x: 0.5,
    font: "script",
    weight: "bold",
    tracking: 0,
    width: 0.6,
    max: 0.12,
    min: 0.075,
    animation: "rise",
    exit: "fade",
  },
  end: {
    start: 9.6,
    y: 0.2,
    size: 0.11,
    price: 0.052,
    font: "script",
    weight: "bold",
    tracking: 0,
    animation: "fade",
    exit: "fade",
  },
  poster: 5,
};
