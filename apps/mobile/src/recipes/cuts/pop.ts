import type { SceneTransition } from "../../product-templates.ts";
import type { CutCrop, EditorialCut } from "../editorial.ts";

const c = (scale: number, x: number, y: number): CutCrop => ({ x, y, scale });
const CUT: SceneTransition = { kind: "cut", duration: 0 };
const WHIP = (direction: "left" | "right"): SceneTransition => ({
  kind: "whip",
  duration: 0.25,
  direction,
});

/**
 * Product pop (docs/hedef/rakip-sokumu-video.md section 5): AI shots full
 * frame with whip / blur / zoom transitions; in shot 2 the cut-out pops over
 * the context photo small to big, floats, then shrinks and flies up. Bright,
 * airy grade; no title, only an optional small end line.
 */
export const POP_CUT: EditorialCut = {
  id: "pop",
  tr: "Ürün pop",
  en: "Product pop",
  about: {
    tr: "Ürünün dekupesi sahnenin üstünde belirir, süzülür ve uçar.",
    en: "Your cut-out pops over the scene, floats and flies off.",
  },
  bpm: 120,
  // One shot per line, like the shot lists.
  // prettier-ignore
  shots: [
    { start: 0, end: 1.5, source: "hand", crop: c(1.45, 0.4, 0.6), motion: { to: c(1.32, 0.42, 0.6) } },
    // Pop: without a cut-out this is a plain photo shot of the context image.
    {
      start: 1.5, end: 3, source: "cutout", crop: c(1.0, 0.5, 0.5), motion: { to: c(1.08, 0.5, 0.5) },
      pop: {
        backdrop: "context",
        keys: [
          { t: 0, x: 0.5, y: 0.52, scale: 0.04, opacity: 0 },
          { t: 0.25, x: 0.5, y: 0.52, scale: 0.5, opacity: 1, ease: "back" },
          { t: 0.9, x: 0.5, y: 0.49, scale: 0.52, ease: "inOut" },
          { t: 1.2, x: 0.55, y: 0.3, scale: 0.2, ease: "inOut" },
          { t: 1.5, x: 0.6, y: -0.05, scale: 0.08, opacity: 0, ease: "inOut" },
        ],
      },
    },
    { start: 3, end: 4, source: "macro", crop: c(1.2, 0.55, 0.45), motion: { to: c(1.45, 0.56, 0.44) }, transition: WHIP("left") },
    { start: 4, end: 5, source: "photo", crop: c(1.4, 0.5, 0.5), motion: { to: c(1.55, 0.5, 0.48) }, transition: { kind: "blur", duration: 0.3 } },
    { start: 5, end: 6, source: "hand", crop: c(1.7, 0.62, 0.7), motion: { to: c(1.7, 0.6, 0.68) }, transition: CUT },
    { start: 6, end: 7, source: "photo", crop: c(1.2, 0.45, 0.55), motion: { to: c(1.3, 0.46, 0.54) }, transition: WHIP("right") },
    { start: 7, end: 8.5, source: "macro", crop: c(1.2, 0.4, 0.55), motion: { to: c(1.5, 0.42, 0.53) }, transition: { kind: "zoom", duration: 0.3 } },
    // Closing context shot: a new frame (the opening is the hand), keeps gliding.
    { start: 8.5, end: 10, source: "context", crop: c(1.25, 0.44, 0.5), motion: { to: c(1.17, 0.47, 0.5), style: "glide" }, transition: { kind: "blur", duration: 0.3 } },
  ],
  handheld: { drift: 0.004, roll: 0.1 },
  // Bright and airy: lifted blacks, low contrast.
  grade: { warmth: 0.06, saturation: -0.04, contrast: -0.12, fade: 0.2 },
  look: { grain: 0.1, vignette: 0 },
  end: {
    start: 8.75,
    y: 0.2,
    size: 0.11,
    price: 0.052,
    font: "modern",
    weight: "regular",
    tracking: 0.06,
    animation: "fade",
    exit: "fade",
  },
  poster: 2.0,
};
