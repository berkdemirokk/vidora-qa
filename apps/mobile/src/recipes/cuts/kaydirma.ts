import type { CutCrop, EditorialCut } from "../editorial.ts";

const c = (scale: number): CutCrop => ({ x: 0.5, y: 0.5, scale });

/**
 * The Reklam Kurulu caution of a before / after claim. This cut makes no such claim any more
 * (LOOK-V2 13); the classic "Önce / Sonra" recipe still carries the line.
 */
export const REKLAM_KURULU_NOTE = "Görseller temsilidir; sonuçlar kişiden kişiye değişebilir.";

/**
 * "İki kare" (LOOK-V2 13): two looks of one product, no claim. 100 bpm (half beat 0.3 s), 10.2 s.
 * The hook (0-1.8), a divider that crosses the whole frame from the first photo to the second
 * (1.8-3.6; "01" on the right until the line reaches it, "02" on the left once it has passed),
 * the second photo full frame (3.6-4.8: the split ends on exactly this picture, so the cut is
 * invisible), the price scene (4.8-7.5), the end card. Needs the Sprint 4 native build (split
 * scene); without it the cut is hidden and falls back to signature.
 */
export const KAYDIRMA_CUT: EditorialCut = {
  id: "kaydirma",
  tr: "İki kare",
  en: "Two looks",
  about: {
    tr: "Bir çizgi karenin üstünden geçer: önce biri, sonra öbürü.",
    en: "A divider crosses the frame: one look, then the other.",
  },
  bpm: 100,
  needs: "sprint4",
  priceAt: [4.8, 7.5],
  // prettier-ignore
  shots: [
    // The hook's slot: the stage (with no cut-out, the first photo under the name plate).
    { start: 0, end: 1.8, source: "photo", pick: 0, crop: c(1), motion: { to: c(1.06), style: "glide" } },
    { start: 1.8, end: 3.6, source: "photo", layout: "split", split: { at: 0.3, duration: 1.2, to: 1, line: true }, crop: c(1), motion: { to: c(1) } },
    { start: 3.6, end: 4.8, source: "photo", pick: 1, crop: c(1), motion: { to: c(1.06), style: "glide" } },
    // The price scene's and the end card's slots.
    { start: 4.8, end: 7.5, source: "photo", pick: 0, crop: c(1.06), motion: { to: c(1), style: "glide" } },
    { start: 7.5, end: 10.2, source: "photo", pick: 1, crop: c(1), motion: { to: c(1.04), style: "glide" } },
  ],
  handheld: { drift: 0, roll: 0 },
  grade: { warmth: 0.02, saturation: 0, contrast: 0.04, fade: 0 },
  look: { grain: 0.1, vignette: 0 },
  // The divider half way, both numbers on screen.
  poster: 2.7,
};
