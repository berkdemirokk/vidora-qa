import type { EditorialCut } from "../editorial.ts";

/** The Reklam Kurulu caution under every before/after (the pictures stand for the result). */
export const REKLAM_KURULU_NOTE = "Görseller temsilidir; sonuçlar kişiden kişiye değişebilir.";

/**
 * "Önce / Sonra": a divider sweeps over the seller's first photo (ÖNCE, right) and the
 * next image (SONRA, left) and stops in the middle. 100 bpm (half beat 0.3 s), 10.2 s.
 * The revealed left side is images[1], so SONRA is the left label. Needs the Sprint 4
 * native build (split scene); without it the cut is hidden and falls back to signature.
 */
export const KAYDIRMA_CUT: EditorialCut = {
  id: "kaydirma",
  tr: "Önce / Sonra çizgisi",
  en: "Before / After slider",
  about: {
    tr: "Bir çizgi fotoğrafın üstünden kayar: sağda önce, solda sonra.",
    en: "A divider sweeps across: before on the right, after on the left.",
  },
  bpm: 100,
  needs: "sprint4",
  shots: [
    {
      start: 0,
      end: 10.2,
      source: "photo",
      layout: "split",
      split: { at: 1.2, duration: 6, to: 0.5, line: true },
      shade: 0.12,
      crop: { scale: 1, x: 0.5, y: 0.5 },
      motion: { to: { scale: 1, x: 0.5, y: 0.5 } },
    },
  ],
  handheld: { drift: 0, roll: 0 },
  grade: { warmth: 0.02, saturation: 0, contrast: 0.04, fade: 0 },
  look: { grain: 0.1, vignette: 0.12 },
  title: {
    start: 0.3,
    end: 10.2,
    y: 0.2,
    font: "editorial",
    weight: "regular",
    tracking: 0.04,
    width: 0.7,
    max: 0.1,
    min: 0.06,
    animation: "fade",
    exit: "fade",
  },
  sub: {
    start: 0.3,
    end: 10.2,
    size: 0.04,
    font: "modern",
    weight: "bold",
    tracking: 0.04,
    animation: "fade",
    exit: "fade",
  },
  notes: [
    // Before stays whole on the right; after shows on the left once the divider passes it (4.7 s).
    { text: "ÖNCE", label: "before", start: 0.3, end: 10.2, x: 0.76, y: 0.56, size: 0.052, font: "modern", weight: "heavy", tracking: 0.12, animation: "fade", exit: "fade", shadow: 0.8 },
    { text: "SONRA", label: "after", start: 4.7, end: 10.2, x: 0.24, y: 0.56, size: 0.052, font: "modern", weight: "heavy", tracking: 0.12, animation: "fade", exit: "fade", shadow: 0.8 },
    { text: REKLAM_KURULU_NOTE, label: "caution", start: 0, end: 10.2, x: 0.5, y: 0.9, size: 0.026, font: "modern", weight: "regular", tracking: 0.02, animation: "cut", exit: "cut", shadow: 0.9 },
  ],
  // Divider about half way, both labels on screen.
  poster: 6.9,
};
