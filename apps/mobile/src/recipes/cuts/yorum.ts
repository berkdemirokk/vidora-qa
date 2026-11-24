import type { CutCrop, EditorialCut } from "../editorial.ts";

const c = (scale: number, x: number, y: number): CutCrop => ({ x, y, scale });
const BLUR = { kind: "blur", duration: 0.4 } as const;

/**
 * Photo card (LOOK-V2 13): 75 bpm (half beat 0.4 s), 11.2 s. The hook (0-1.6), then slow, warm AI
 * shots with soft blur joins while the seller's first photo sits top-left as a small tilted card
 * with the price on its lower edge (1.6-5.6; never presented as a customer's), the price scene
 * (5.6-8.4), the end card. Only AI shots play full frame so the card is never on top of its own
 * picture, and each is framed right of and below the card. Needs 2 AI shots (else the signature cut).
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
  priceAt: [5.6, 8.4],
  // prettier-ignore
  shots: [
    // The hook's slot: the stage (with no cut-out, the macro under the name plate).
    { start: 0, end: 1.6, source: "macro", crop: c(1.35, 0.7, 0.35), motion: { to: c(1.2, 0.64, 0.4), style: "glide" } },
    { start: 1.6, end: 2.8, source: "hand", crop: c(1.12, 0.4, 0.44), motion: { to: c(1.22, 0.42, 0.45), style: "glide" } },
    { start: 2.8, end: 4, source: "context", crop: c(1.1, 0.36, 0.42), motion: { to: c(1.24, 0.4, 0.43), style: "glide" }, transition: BLUR },
    { start: 4, end: 5.6, source: "macro", crop: c(1.25, 0.36, 0.5), motion: { to: c(1.25, 0.46, 0.48), style: "glide" }, transition: BLUR },
    // The price scene's and the end card's slots.
    { start: 5.6, end: 8.4, source: "context", crop: c(1.3, 0.58, 0.6), motion: { to: c(1.1, 0.54, 0.56), style: "glide" } },
    { start: 8.4, end: 11.2, source: "hand", crop: c(1.3, 0.58, 0.56), motion: { to: c(1.1, 0.6, 0.56), style: "glide" } },
  ],
  handheld: { drift: 0.003, roll: 0.08 },
  grade: { warmth: 0.25, saturation: -0.04, contrast: 0.02, fade: 0.1 },
  look: { grain: 0.22, vignette: 0.1 },
  // The photo card, top-left, after the hook; the price sits on its lower edge.
  inset: { start: 1.6, end: 5.6, x: 0.235, y: 0.225, width: 0.3, rotation: -5, corner: 0.08, shadow: 0.7 },
  insetLabel: "price",
  // An AI shot with the card and its price.
  poster: 3.4,
};
