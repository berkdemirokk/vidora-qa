import {
  LIMITS,
  MAX_CARDS,
  MAX_GRID,
  MIN_GRID,
  gridCells,
  MAX_CAROUSEL,
  buildSpec,
  type AspectRatio,
  type Ease,
  type FontStyle,
  type InsetCard,
  type LightLeak,
  type PaletteId,
  type ProductGrade,
  type ProductKey,
  type ProductQuality,
  type ProductScene,
  type ProductBackground,
  type ProductText,
  type ProductVideoSpec,
  type SceneTransition,
  type TextAnimation,
  trackingFor,
} from "../product-templates.ts";
import {
  estimateLines,
  keysForRatio,
  ratioLayout,
  textHalfHeight,
  textWidth,
  widestLine,
} from "./build.ts";
import { sprint4Native, textCap } from "../native-gate.ts";
import { KARUSEL_CUT } from "./cuts/karusel.ts";
import { KAYDIRMA_CUT } from "./cuts/kaydirma.ts";
import { VITRIN_CUT } from "./cuts/vitrin.ts";
import { KUTU_CUT } from "./cuts/kutu.ts";
import { DORUK_CUT } from "./cuts/doruk.ts";
import { KANIT_CUT } from "./cuts/kanit.ts";
import { POP_CUT } from "./cuts/pop.ts";
import { RENK_CUT } from "./cuts/renk.ts";
import { NEDEN_CUT } from "./cuts/neden.ts";
import { FIYAT_CUT } from "./cuts/fiyat.ts";
import { STOK_CUT } from "./cuts/stok.ts";
import { KARGO_CUT } from "./cuts/kargo.ts";
import { YORUM_CUT } from "./cuts/yorum.ts";

/**
 * "Editoryal": full-frame photo videos from three AI shots (context, hand,
 * macro) and the seller's photos. Each cut (EDITORIAL_CUTS) is data: its
 * shots, grade, look and the two texts. SIGNATURE is the first cut, 13 shots
 * at 120 bpm (13.0 s) after the target video in
 * docs/hedef/yeni-video-v2/shotlist.md: the AI shots play the target's
 * lavender field / vanity, hand and macro images, the seller's photos play
 * the flat lay and spa shots.
 */
export type EditorialInput = {
  /** [context, hand, macro]; null = not made. */
  ai: (string | null)[];
  photos: string[];
  cutouts: (string | null)[];
  name: string;
  price: string;
  /** Struck through under the price line of a cut with `strike` (fiyat); ignored otherwise. */
  oldPrice?: string;
  palette: PaletteId;
  music: { uri: string; volume: number } | null;
  watermark: boolean;
  quality: ProductQuality;
  /**
   * Frame shape; default "9:16" (the shot list's own). 4:5 and 1:1 keep
   * each crop's photo point with a little more zoom and re-band the texts
   * (see ratioLayout in build.ts).
   */
  ratio?: AspectRatio;
  /** The words of a note with a `label` (kaydirma: ÖNCE / SONRA, stok, kargo) in the app's language; absent = the Turkish text of the cut. */
  labels?: Partial<Record<NonNullable<CutNote["label"]>, string>>;
  /**
   * Text places to keep free under the build's cap for a text added after (a Sezon hook, dressSpec):
   * a cut's notes are left out when they would take them (only the old binary's 6 texts are that tight).
   */
  reserve?: number;
};

/**
 * Photo mode: scale = zoom 1...3, x/y = photo point at the frame centre;
 * depth mode: scale = dolly 1...1.4, x/y = camera offset -1...1.
 */
export type CutCrop = { x: number; y: number; scale: number };

export type CutShot = {
  /** Seconds; a shot ends where the next one starts. */
  start: number;
  end: number;
  /** An AI shot (the seller's photos stand in when it is missing) or the next seller photo. */
  source: "context" | "hand" | "macro" | "photo" | "cutout";
  /**
   * source "cutout" only. With a cut-out (input.cutouts) the product pops
   * over `backdrop` along `keys` (scene time; scale = product height / frame
   * height, at most 1.5); without one the shot is a photo shot of `backdrop`
   * with `crop` and `motion` as usual.
   */
  pop?: {
    backdrop: "context" | "hand" | "macro" | "photo";
    keys: {
      t: number;
      x: number;
      y: number;
      scale: number;
      opacity?: number;
      rotation?: number;
      ease?: Ease;
    }[];
  };
  /**
   * Photo shots only: "carousel" makes a cards scene that slides `cards`
   * (3...8) images (seller photos and AI shots in turn, repeated to fill)
   * one slot per beat, tilted -8 degrees. Needs the next native build. With the
   * Sprint 4 native build it is karusel v2 (no 5 s loop, photos come round again).
   * "split": a before/after scene, [first photo, next image] with a divider sweeping
   * over `split`. "grid": `cards` (4...9) images in a collage over `backdrop`
   * (`grid`). Both need the Sprint 4 native build (the cut carries `needs`).
   */
  layout?: "carousel" | "split" | "grid";
  /** layout "split": seconds the sweep starts, takes, and where it stops (0...1 of the width, default 1). */
  split?: { at: number; duration: number; to?: number; line?: boolean };
  /** layout "grid": gap, corner (see ProductScene) and stagger seconds. */
  grid?: { gap?: number; corner?: number; stagger?: number };
  /** Cards scenes (collage or carousel): backdrop colours; default the warm paper. */
  backdrop?: { top: string; bottom: string; glow: string };
  /** Crop at the shot's start, as authored for the AI shot's composition. */
  crop: CutCrop;
  motion: {
    /** Crop at the end. */
    to: CutCrop;
    /**
     * drift (photo default): a linear move with handheld drift and roll on a
     * key every ~0.5 s; glide: one smooth move with `ease` (depth always
     * glides). A settle-and-hold style was dropped: nothing may sit still.
     */
    style?: "drift" | "glide";
    ease?: Ease;
    /** Camera roll at the first key, degrees (±8); level by the last key. */
    roll?: number;
  };
  /** Default "photo". */
  mode?: "photo" | "depth";
  /** How the shot enters; default a hard cut. */
  transition?: SceneTransition;
  /**
   * Photo shots only: with at least two seller photos the shot becomes a
   * collage of this many (2...4) of them in turn; otherwise one photo shot.
   */
  cards?: number;
  /** 0...1 darkening under a text. */
  shade?: number;
};

type CutText = {
  font: FontStyle;
  weight: ProductText["weight"];
  tracking: number;
  /** 9:16 centre; feed shapes re-band it (ratioLayout). */
  y: number;
  animation: TextAnimation;
  exit: TextAnimation;
  /** Horizontal centre (0...1); absent = 0.5. The builder clamps it so the box stays inside the side band. */
  x?: number;
};

export type EditorialCut = {
  id: string;
  tr: string;
  en: string;
  /** The gallery card's line. */
  about: { tr: string; en: string };
  /** Tempo of the cut (and of its beat music); every cut sits on its half-beat grid. */
  bpm: number;
  /** At most MAX_SCENES; the last one ends the video. */
  shots: CutShot[];
  /**
   * Seller shot k shows photo k; when the photos run out, photo
   * `pairs[k % pairs.length]` (default: from the first again).
   */
  pairs?: number[];
  /** Handheld drift (fraction of the frame) and roll (degrees) at the inner keys. */
  handheld: { drift: number; roll: number };
  grade: ProductGrade;
  look: { grain: number; vignette: number };
  /** Warm film-burns over the finished frame (seconds). */
  leaks?: LightLeak[];
  /** The name: sized to `width` on one line, `max` at most, wraps (two lines) below `min`. Absent = no title. */
  title?: CutText & {
    start: number;
    end: number;
    width: number;
    max: number;
    min: number;
  };
  /**
   * The price on its own line under the title (dropped without a title or a
   * price). No `y`: the builder places it below the title.
   */
  sub?: Omit<CutText, "y"> & { start: number; end: number; size: number };
  /**
   * End lockup from `start` to the end: the name at `size` (title class, two
   * lines at most) with the price in a small line (`price`) under it, in the
   * top band at `y` that the closing shot leaves empty. Absent = none.
   */
  end?: CutText & { start: number; size: number; price: number };
  /**
   * 1-frame giant letters of the name, after the end line (they count toward
   * LIMITS.maxTexts). Strobe i shows letter i of the upper-cased name (letters
   * only, cycling) at `at[i]` (seconds, a multiple of 1/30) on `spots[i % n]`
   * (frame fractions). No name = none. Needs the next native build.
   */
  strobe?: {
    at: number[];
    size: number;
    font: FontStyle;
    spots: { x: number; y: number }[];
  };
  /** Seller photo 1 as a small rounded card over the whole frame; dropped with no AI shot. */
  inset?: Omit<InsetCard, "uri">;
  /** Fixed texts (labels, a caution line): the same words in every language, built as given. */
  notes?: CutNote[];
  /**
   * layout "grid" cuts: a price pill at the foot of each cell, from the price field written as
   * "199 / 249 / 299 / 349" (two or more prices; one price stays the price line).
   */
  cellPrices?: { size: number; font: FontStyle; weight: ProductText["weight"]; fill: string; color: string };
  /** The old price, struck through under the price line (needs a price and an old price). */
  strike?: boolean;
  /** "sprint4": needs the Sprint 4 native build; hidden (availableCuts) and never built without it. */
  needs?: "sprint4";
  /** The gallery poster's moment (seconds). */
  poster: number;
};

/** A fixed text. x, y and size are 9:16 fractions; feed shapes re-band y like the other texts. */
export type CutNote = {
  text: string;
  /** Replaced by the input's `labels` word when given (so the label follows the app's language). */
  label?: "before" | "after" | "stock" | "ship" | "caution";
  start: number;
  end: number;
  x: number;
  y: number;
  size: number;
  font: FontStyle;
  weight: ProductText["weight"];
  tracking?: number;
  animation: TextAnimation;
  exit: TextAnimation;
  shadow?: number;
};

/**
 * Our AI shots are only 768x1344: their zoom stops here in every shape
 * (beyond it they go soft); the photo point is kept. Seller photos keep the
 * cut's zoom.
 */
const AI_ZOOM = 1.3;
/**
 * Rescales a shot's zoom path so its top is AI_ZOOM (multiplicative, so the
 * %/s of a push survives; the floor 1 is the only loss). Not flat-clamped.
 */
function fitZoom(keys: ProductKey[]): ProductKey[] {
  const top = Math.max(...keys.map((k) => k.scale));
  if (top <= AI_ZOOM) return keys;
  const f = AI_ZOOM / top;
  return keys.map((k) => ({ ...k, scale: r4(Math.max(1, k.scale * f)) }));
}
/**
 * The pan that goes with fitZoom, taken from the 9:16 keys so every shape gets
 * the same photo points: the drift grows by the zoom lost, so the frame still
 * travels as far per second (the floor of the cuts' motion).
 */
function fitPan(keys: ProductKey[]): ProductKey[] {
  const top = Math.max(...keys.map((k) => k.scale));
  if (top <= AI_ZOOM) return keys;
  const f = AI_ZOOM / top,
    { x: x0, y: y0 } = keys[0];
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  return keys.map((k) => {
    const g = Math.max(1, k.scale * f) / k.scale;
    return {
      ...k,
      x: r4(clamp(x0 + (k.x - x0) / g)),
      y: r4(clamp(y0 + (k.y - y0) / g)),
    };
  });
}
/** Seller photos are framed around the product: crops pulled halfway to the centre. */
const PULL = 0.5;
const TEXT_COLOR = "#F6F0E6";
const TEXT_FLOOR = 0.035;
const CUT: SceneTransition = { kind: "cut", duration: 0 };
const FLASH: SceneTransition = { kind: "flash", duration: 0 };
const WHIP = (direction: "left" | "right"): SceneTransition => ({
  kind: "whip",
  duration: 0.25,
  direction,
});

const c = (scale: number, x: number, y: number): CutCrop => ({ x, y, scale });

/**
 * The target shot list (docs/hedef/yeni-video-v2/shotlist.md), re-directed in
 * the v2 sprint: pushes of 6-10 %/s, depth on the opening and closing AI
 * shots, a closing hand shot that keeps gliding (about 2-3 %/s) under the end
 * lockup, vignette 0.2.
 */
export const SIGNATURE: EditorialCut = {
  id: "signature",
  tr: "İmza",
  en: "Signature",
  about: {
    tr: "Yapay zekâ çekimleri ve senin fotoğraflarınla dergi tadında bir video.",
    en: "A magazine-style video from AI shots and your own photos.",
  },
  bpm: 120,
  // One shot per line, like the shot lists.
  // prettier-ignore
  shots: [
    // 1 lavender field, wide, title: a slow dolly with a small orbit (a little
    // darker: the engine has no top gradient for photo scenes, so this stands
    // in for the target's)
    { start: 0, end: 2, source: "context", mode: "depth", crop: c(1.0, 0, 0), motion: { to: c(1.25, 0.2, -0.05) }, shade: 0.16 },
    // 2 hand, medium: the dolly the other way
    { start: 2, end: 3, source: "hand", mode: "depth", crop: c(1.0, 0, 0), motion: { to: c(1.15, -0.2, 0.05) } },
    // 3 macro, cap
    { start: 3, end: 3.75, source: "macro", crop: c(1.6, 0.63, 0.24), motion: { to: c(1.7, 0.6, 0.26) } },
    // 4 vanity wall, pushes in from the left third
    { start: 3.75, end: 4.75, source: "context", crop: c(1.5, 0.37, 0.3), motion: { to: c(1.5, 0.3, 0.3) } },
    // 5 flat lay detail
    { start: 4.75, end: 5.5, source: "photo", crop: c(2.15, 0.64, 0.33), motion: { to: c(2.0, 0.62, 0.36) } },
    // 6 spa, medium
    { start: 5.5, end: 6.5, source: "photo", crop: c(1.42, 0.47, 0.57), motion: { to: c(1.3, 0.46, 0.55) } },
    // 7 hand detail
    { start: 6.5, end: 7.25, source: "hand", crop: c(1.4, 0.62, 0.7), motion: { to: c(1.7, 0.6, 0.68) } },
    // 8 flowers detail from the right third, blurs out
    { start: 7.25, end: 8, source: "context", crop: c(1.4, 0.67, 0.62), motion: { to: c(1.7, 0.66, 0.6) } },
    // 9 macro droplets, pulls back, blur in
    { start: 8, end: 8.5, source: "macro", crop: c(1.7, 0.3, 0.64), motion: { to: c(1.5, 0.32, 0.62) }, transition: { kind: "blur", duration: 0.25 } },
    // 10 spa detail
    { start: 8.5, end: 9, source: "photo", crop: c(2.2, 0.8, 0.78), motion: { to: c(2.4, 0.78, 0.76) } },
    // 11 flat lay wide, flash: a slow dolly with a small orbit, the roll
    // levels out over the shot
    { start: 9, end: 10, source: "photo", mode: "depth", crop: c(1, 0, 0), motion: { to: c(1.08, 0.25, -0.1), roll: -1.6 }, transition: FLASH },
    // 12 vanity detail from the left third
    { start: 10, end: 11.25, source: "context", crop: c(1.5, 0.36, 0.68), motion: { to: c(1.7, 0.34, 0.67) } },
    // 13 closing hand shot: a new frame (the opening is the field), keeps
    // gliding (about 2.5 %/s) under the end lockup
    { start: 11.25, end: 13, source: "hand", crop: c(1.05, 0.47, 0.5), motion: { to: c(1.14, 0.5, 0.5), style: "glide" }, shade: 0.1 },
  ],
  // Target pairing of the 4 seller shots (flat lay, spa, spa, flat lay).
  pairs: [0, 1, 1, 0],
  handheld: { drift: 0.006, roll: 0.18 },
  // Warm, a little faded and less saturated (the target's pre-graded photos).
  grade: { warmth: 0.35, saturation: -0.2, contrast: 0.1, fade: 0.15 },
  look: { grain: 0.35, vignette: 0.2 },
  title: {
    start: 0.2,
    end: 2,
    y: 0.3,
    font: "editorial",
    weight: "regular",
    tracking: 0.01,
    width: 0.55,
    max: 0.11,
    min: 0.075,
    animation: "fade",
    exit: "fade",
  },
  end: {
    start: 11.5,
    y: 0.2,
    size: 0.11,
    price: 0.052,
    font: "editorial",
    weight: "regular",
    tracking: 0.02,
    animation: "fade",
    exit: "fade",
  },
  // The closing hand shot with the end lockup.
  poster: 12.2,
};

/**
 * Energetic: 120 bpm, a 1.5 s open, 1 s shots with a dense 0.5 s climax around
 * the second flash (bars 3 and 5), two whips, a 1.75 s glide to close.
 */
const RITIM: EditorialCut = {
  id: "ritim",
  tr: "Ritim",
  en: "Rhythm",
  about: {
    tr: "Vuruşa oturan hızlı kesimler, iki flaş ve kalın bir başlık.",
    en: "Fast cuts on the beat, two flashes and a bold title.",
  },
  bpm: 120,
  // One shot per line, like the shot lists.
  // prettier-ignore
  shots: [
    { start: 0, end: 1.5, source: "hand", crop: c(1.1, 0.55, 0.55), motion: { to: c(1.25, 0.57, 0.56) }, shade: 0.18 },
    { start: 1.5, end: 2.5, source: "photo", crop: c(1.5, 0.45, 0.55), motion: { to: c(1.65, 0.46, 0.53) }, shade: 0.12 },
    { start: 2.5, end: 3.5, source: "macro", crop: c(1.4, 0.52, 0.44), motion: { to: c(1.2, 0.5, 0.45) } },
    { start: 3.5, end: 4, source: "photo", crop: c(2.2, 0.62, 0.36), motion: { to: c(2.35, 0.64, 0.34) }, transition: WHIP("left") },
    // Bar 3's downbeat.
    { start: 4, end: 5, source: "context", crop: c(1.3, 0.67, 0.32), motion: { to: c(1.3, 0.6, 0.32) }, transition: FLASH },
    { start: 5, end: 6, source: "photo", mode: "depth", crop: c(1, 0, 0), motion: { to: c(1.15, 0.3, -0.05), roll: 2 }, transition: WHIP("right") },
    { start: 6, end: 7, source: "hand", crop: c(1.7, 0.62, 0.7), motion: { to: c(1.4, 0.6, 0.68) } },
    { start: 7, end: 7.5, source: "photo", crop: c(1.55, 0.38, 0.6), motion: { to: c(1.7, 0.4, 0.58), roll: -4 } },
    { start: 7.5, end: 8, source: "macro", crop: c(1.4, 0.63, 0.24), motion: { to: c(1.6, 0.6, 0.26) } },
    // Bar 5's downbeat.
    { start: 8, end: 8.5, source: "photo", crop: c(1.05, 0.55, 0.45), motion: { to: c(1.2, 0.54, 0.46), roll: 3 }, transition: FLASH },
    { start: 8.5, end: 9, source: "context", crop: c(1.4, 0.36, 0.68), motion: { to: c(1.6, 0.35, 0.67) } },
    { start: 9, end: 10, source: "photo", crop: c(2.35, 0.68, 0.68), motion: { to: c(2.2, 0.7, 0.7) } },
    // Closing context shot: a new frame, keeps gliding under the lockup.
    { start: 10, end: 11.75, source: "context", crop: c(1.25, 0.66, 0.5), motion: { to: c(1.33, 0.7, 0.5), style: "glide" }, shade: 0.12 },
  ],
  handheld: { drift: 0.008, roll: 0.3 },
  // Cooler, a touch more contrast.
  grade: { warmth: -0.1, saturation: -0.05, contrast: 0.22, fade: 0.05 },
  look: { grain: 0.25, vignette: 0.2 },
  title: {
    start: 0,
    end: 1.5,
    y: 0.28,
    font: "modern",
    weight: "heavy",
    tracking: 0,
    width: 0.62,
    max: 0.12,
    min: 0.07,
    animation: "pop",
    exit: "fade",
  },
  end: {
    start: 10.25,
    y: 0.2,
    size: 0.11,
    price: 0.052,
    font: "modern",
    weight: "bold",
    tracking: 0.02,
    animation: "pop",
    exit: "fade",
  },
  // The bold title over the opening.
  poster: 0.8,
};

/**
 * Luxury calm: 100 bpm, 0.9-1.5 s shots (1.5 s open, 1.8 s close), slow
 * push-ins, hard cuts and short blurs (no wipes), the last shot glides.
 */
const SAKIN_LUKS: EditorialCut = {
  id: "sakin-luks",
  tr: "Sakin lüks",
  en: "Quiet luxury",
  about: {
    tr: "Yavaş yaklaşmalar, yumuşak geçişler ve sıcak, sakin renkler.",
    en: "Slow push-ins, soft transitions and warm, calm colours.",
  },
  bpm: 100,
  // One shot per line, like the shot lists.
  // prettier-ignore
  shots: [
    { start: 0, end: 1.5, source: "context", crop: c(1.3, 0.4, 0.55), motion: { to: c(1.2, 0.42, 0.55), style: "glide", ease: "inOut" }, shade: 0.18 },
    { start: 1.5, end: 2.7, source: "photo", crop: c(1.45, 0.46, 0.55), motion: { to: c(1.58, 0.47, 0.56), style: "glide" }, transition: { kind: "blur", duration: 0.3 }, shade: 0.12 },
    { start: 2.7, end: 3.6, source: "macro", crop: c(1.0, 0.55, 0.4), motion: { to: c(1.14, 0.58, 0.36), style: "glide" } },
    { start: 3.6, end: 4.8, source: "photo", crop: c(2.0, 0.62, 0.36), motion: { to: c(2.18, 0.63, 0.35), style: "glide" }, transition: { kind: "blur", duration: 0.25 } },
    { start: 4.8, end: 6, source: "photo", mode: "depth", crop: c(1, 0, 0), motion: { to: c(1.12, 0.15, -0.08), ease: "inOut" }, transition: { kind: "blur", duration: 0.3 } },
    { start: 6, end: 6.9, source: "hand", crop: c(1.5, 0.58, 0.58), motion: { to: c(1.64, 0.58, 0.56), style: "glide" } },
    { start: 6.9, end: 8.1, source: "photo", crop: c(1.05, 0.5, 0.5), motion: { to: c(1.18, 0.5, 0.49), style: "glide" }, transition: { kind: "blur", duration: 0.25 } },
    { start: 8.1, end: 9, source: "context", crop: c(1.4, 0.36, 0.68), motion: { to: c(1.4, 0.41, 0.68), style: "glide" } },
    { start: 9, end: 10.2, source: "photo", crop: c(1.1, 0.55, 0.45), motion: { to: c(1.25, 0.56, 0.46), style: "glide" }, transition: { kind: "blur", duration: 0.25 } },
    { start: 10.2, end: 11.4, source: "macro", crop: c(1.3, 0.3, 0.6), motion: { to: c(1.5, 0.32, 0.58), style: "glide" } },
    // Closing hand shot: a new frame, keeps gliding under the lockup.
    { start: 11.4, end: 13.2, source: "hand", crop: c(1.3, 0.55, 0.5), motion: { to: c(1.2, 0.57, 0.5), style: "glide" }, transition: { kind: "blur", duration: 0.4 }, shade: 0.12 },
  ],
  handheld: { drift: 0, roll: 0 },
  // Warm, low contrast, more fade.
  grade: { warmth: 0.4, saturation: -0.25, contrast: -0.08, fade: 0.28 },
  look: { grain: 0.25, vignette: 0.2 },
  // One warm burn across the depth shot.
  leaks: [{ start: 4.8, end: 6, strength: 0.55 }],
  title: {
    start: 0.4,
    end: 2.7,
    y: 0.32,
    font: "elegant",
    weight: "regular",
    tracking: 0.02,
    width: 0.6,
    max: 0.1,
    min: 0.07,
    animation: "fade",
    exit: "fade",
  },
  end: {
    start: 11.7,
    y: 0.2,
    size: 0.11,
    price: 0.052,
    font: "elegant",
    weight: "regular",
    tracking: 0.04,
    animation: "fade",
    exit: "fade",
  },
  // The serif title over the wide opening.
  poster: 1.5,
};

/** Macro-led: close-ups and context take turns, depth in the middle, a zoom into the macro, a hand shot to close. */
const DETAY: EditorialCut = {
  id: "detay",
  tr: "Detay hikâyesi",
  en: "Detail story",
  about: {
    tr: "Yakın çekimlerle ürünün dokusunu ve ayrıntılarını anlatır.",
    en: "Tells the product's texture and details in close-ups.",
  },
  bpm: 120,
  // One shot per line, like the shot lists.
  // prettier-ignore
  shots: [
    { start: 0, end: 1.5, source: "macro", crop: c(1.0, 0.55, 0.45), motion: { to: c(1.14, 0.57, 0.43) }, shade: 0.14 },
    { start: 1.5, end: 2.5, source: "photo", crop: c(2.2, 0.62, 0.36), motion: { to: c(2.35, 0.64, 0.34) }, shade: 0.12 },
    { start: 2.5, end: 3.5, source: "context", crop: c(1.4, 0.65, 0.4), motion: { to: c(1.4, 0.58, 0.4) } },
    { start: 3.5, end: 4.25, source: "macro", crop: c(1.5, 0.63, 0.24), motion: { to: c(1.7, 0.61, 0.26) }, transition: { kind: "zoom", duration: 0.35 } },
    { start: 4.25, end: 5, source: "photo", crop: c(1.45, 0.46, 0.55), motion: { to: c(1.6, 0.47, 0.57) } },
    { start: 5, end: 6, source: "hand", crop: c(1.7, 0.62, 0.7), motion: { to: c(1.45, 0.6, 0.68) } },
    { start: 6, end: 7.25, source: "photo", mode: "depth", crop: c(1, 0, 0), motion: { to: c(1.12, -0.2, -0.1), roll: 1.2 } },
    { start: 7.25, end: 8, source: "macro", crop: c(1.5, 0.3, 0.64), motion: { to: c(1.7, 0.32, 0.62) } },
    { start: 8, end: 8.75, source: "photo", crop: c(1.1, 0.5, 0.5), motion: { to: c(1.25, 0.5, 0.48) } },
    { start: 8.75, end: 9.75, source: "context", crop: c(1.7, 0.36, 0.62), motion: { to: c(1.45, 0.38, 0.6) } },
    { start: 9.75, end: 11.25, source: "macro", crop: c(1.15, 0.58, 0.45), motion: { to: c(1.45, 0.6, 0.44) }, transition: { kind: "blur", duration: 0.25 } },
    // Closing hand shot: a new frame (the opening is a macro), keeps gliding.
    { start: 11.25, end: 13, source: "hand", crop: c(1.3, 0.66, 0.5), motion: { to: c(1.4, 0.62, 0.5), style: "glide" }, shade: 0.1 },
  ],
  handheld: { drift: 0.004, roll: 0.12 },
  grade: { warmth: 0.15, saturation: -0.1, contrast: 0.18, fade: 0.08 },
  look: { grain: 0.4, vignette: 0.2 },
  title: {
    start: 0.3,
    end: 2.3,
    y: 0.72,
    font: "modern",
    weight: "regular",
    tracking: 0.14,
    width: 0.5,
    max: 0.07,
    min: 0.05,
    animation: "fade",
    exit: "fade",
  },
  end: {
    start: 11.5,
    y: 0.2,
    size: 0.11,
    price: 0.052,
    font: "modern",
    weight: "regular",
    tracking: 0.06,
    animation: "fade",
    exit: "fade",
  },
  // Inside the zoom into the macro.
  poster: 3.9,
};

/** Soft shadow on every editorial text so thin type holds over bright photo areas. */
const TEXT_SHADOW = 0.5;
/** The small end line sits on bright sky in most cuts: full-strength shadow. */
const END_SHADOW = 1;

/** Warm neutral paper behind card collages (not the campaign template's pink). */
const CARDS_BACKDROP: ProductBackground = {
  top: "#EFE6DA",
  bottom: "#DCCFBF",
  glow: "#F6EFE6",
  floor: false,
  image: "",
  imageX: 0,
  imageWidth: 1,
};

/**
 * Seller-photo-led: 96 bpm, opens on the flat lay (the seller's photo), one
 * photo a beat (each one at least once), one depth, closes on a gliding
 * context shot.
 */
const LOOKBOOK: EditorialCut = {
  id: "lookbook",
  tr: "Lookbook",
  en: "Lookbook",
  about: {
    tr: "Fotoğraflarının hepsini ritimle sıralayan bir katalog videosu.",
    en: "A catalogue video that lines up all your photos on the beat.",
  },
  bpm: 96,
  // One shot per line, like the shot lists.
  // prettier-ignore
  shots: [
    { start: 0, end: 1.25, source: "photo", crop: c(1.3, 0.6, 0.5), motion: { to: c(1.18, 0.58, 0.5) }, shade: 0.16 },
    { start: 1.25, end: 1.875, source: "photo", crop: c(1.4, 0.5, 0.5), motion: { to: c(1.55, 0.5, 0.48) } },
    // Two beats: a card collage of three photos (one plain photo shot with fewer than two photos).
    { start: 1.875, end: 3.125, source: "photo", crop: c(1.05, 0.4, 0.45), motion: { to: c(1.18, 0.41, 0.46) }, cards: 3 },
    { start: 3.125, end: 3.75, source: "hand", crop: c(1.5, 0.6, 0.66), motion: { to: c(1.7, 0.6, 0.64) } },
    { start: 3.75, end: 4.375, source: "photo", crop: c(1.1, 0.45, 0.5), motion: { to: c(1.25, 0.46, 0.49) } },
    { start: 4.375, end: 5, source: "photo", crop: c(1.55, 0.6, 0.4), motion: { to: c(1.7, 0.59, 0.41) } },
    { start: 5, end: 6.25, source: "photo", mode: "depth", crop: c(1, 0, 0), motion: { to: c(1.12, 0.2, -0.08) }, transition: { kind: "push", duration: 0.3 } },
    { start: 6.25, end: 6.875, source: "macro", crop: c(1.2, 0.55, 0.45), motion: { to: c(1.4, 0.56, 0.44) } },
    { start: 6.875, end: 7.5, source: "photo", crop: c(1.6, 0.42, 0.58), motion: { to: c(1.75, 0.43, 0.57) } },
    { start: 7.5, end: 8.4375, source: "photo", crop: c(1.6, 0.62, 0.4), motion: { to: c(1.6, 0.5, 0.4) } },
    // Closing context shot: a new frame (the opening is the flat lay), keeps gliding.
    { start: 8.4375, end: 10, source: "context", crop: c(1.15, 0.46, 0.55), motion: { to: c(1.15, 0.54, 0.55), style: "glide" }, shade: 0.1 },
  ],
  handheld: { drift: 0.005, roll: 0.15 },
  grade: { warmth: 0.18, saturation: -0.12, contrast: 0.1, fade: 0.1 },
  look: { grain: 0.3, vignette: 0.2 },
  title: {
    start: 0.2,
    end: 1.25,
    // Top band, in line with the other cuts' titles.
    y: 0.2,
    // Handwritten accent: a normal name fits one line, a long one wraps to
    // two (never upper case, never letter-spaced).
    font: "script",
    weight: "bold",
    tracking: 0,
    width: 0.64,
    max: 0.12,
    min: 0.075,
    animation: "fade",
    exit: "fade",
  },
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
  // The closing context shot with the end lockup.
  poster: 9.4,
};

/** The Editoryal shelf, in order. */
export const EDITORIAL_CUTS: readonly EditorialCut[] = [
  SIGNATURE,
  RITIM,
  SAKIN_LUKS,
  DETAY,
  LOOKBOOK,
  KARUSEL_CUT,
  KUTU_CUT,
  DORUK_CUT,
  KANIT_CUT,
  POP_CUT,
  RENK_CUT,
  NEDEN_CUT,
  FIYAT_CUT,
  STOK_CUT,
  KARGO_CUT,
  YORUM_CUT,
  KAYDIRMA_CUT,
  VITRIN_CUT,
];

/**
 * The cuts this build can render: the ones that need the Sprint 4 native build
 * (split and grid scenes) are left out without it. Gallery, editor, chooser and
 * batch list these; `cutById` still finds every cut (an old draft stays openable).
 */
export const availableCuts = (): readonly EditorialCut[] =>
  EDITORIAL_CUTS.filter((cut) => cut.needs !== "sprint4" || sprint4Native());

/** The cut with `id`; unknown or absent (older drafts) = SIGNATURE. */
export function cutById(id: string | null | undefined): EditorialCut {
  return EDITORIAL_CUTS.find((cut) => cut.id === id) ?? SIGNATURE;
}

/**
 * The id of the cut this build actually renders for `id`: a cut it cannot render
 * (needs Sprint 4 on an older binary) opens as SIGNATURE, the video
 * buildEditorialSpec makes, so beat, music, highlight and draft match it.
 */
export function renderableCutId(id: string | null | undefined): string {
  const cut = cutById(id);
  return availableCuts().includes(cut) ? cut.id : SIGNATURE.id;
}

/** A cut's length in seconds. */
export const cutDuration = (cut: EditorialCut): number =>
  cut.shots[cut.shots.length - 1].end;

export const EDITORIAL_DURATION = cutDuration(SIGNATURE);
export const EDITORIAL_GRADE: ProductGrade = SIGNATURE.grade;

type Crop = [scale: number, x: number, y: number];
const AI_INDEX = { context: 0, hand: 1, macro: 2 } as const;

const r4 = (n: number) => Math.round(n * 10000) / 10000;
const key = (
  t: number,
  [scale, x, y]: Crop,
  ease: ProductKey["ease"] = "linear",
  rotation = 0,
): ProductKey => ({
  t: r4(t),
  x: r4(x),
  y: r4(y),
  scale: r4(scale),
  rotation: r4(rotation),
  opacity: 1,
  yaw: 0,
  ease,
});

/** Largest size up to `start` at which `text` takes at most two lines. */
function fit(
  text: string,
  start: number,
  font: FontStyle,
  track: number,
): number {
  let size = start;
  while (size > TEXT_FLOOR && estimateLines(text, size, font, track) > 2)
    size = Math.max(TEXT_FLOOR, r4(size - 0.0025));
  return size;
}

/** Keep a 9:16 photo's card above the bottom edge in wider frames (9:16 unchanged). */
function insetY(
  inset: { y: number; width: number },
  ratio: AspectRatio,
): number {
  const [w, h] = ratio.split(":").map(Number);
  const width = insetWidth(inset.width, ratio);
  return Math.min(inset.y, r4(0.965 - (width * (16 / 9) * (w / h)) / 2));
}

/** A 9:16 photo's card at most 0.6 of the frame tall, below the top lockup (yorum in 1:1; 9:16 and 4:5 unchanged). */
function insetWidth(width: number, ratio: AspectRatio): number {
  const [w, h] = ratio.split(":").map(Number);
  return Math.min(width, r4(0.6 / ((16 / 9) * (w / h))));
}

/**
 * What a cut lacks for `input`: the carousel and the grid need 3 distinct
 * images, the split 2, the inset cut 2 AI shots to alternate. null = enough.
 * buildEditorialSpec falls back to the signature cut on a shortfall, and the
 * editor says so (create.tsx), so the fallback is never silent.
 */
export function cutShortfall(
  cut: EditorialCut,
  input: { photos: readonly string[]; ai: readonly (string | null)[] },
): { need: "images" | "shots"; count: number } | null {
  const aiCount = input.ai.slice(0, 3).filter(Boolean).length;
  const distinct = new Set([
    ...input.photos,
    ...input.ai.slice(0, 3).filter(Boolean),
  ]).size;
  const need = (layout: string) => cut.shots.some((s) => s.layout === layout);
  if (need("carousel") && distinct < 3) return { need: "images", count: 3 };
  if (need("grid") && distinct < 3) return { need: "images", count: 3 };
  if (need("split") && distinct < 2) return { need: "images", count: 2 };
  if (cut.inset && aiCount < 2) return { need: "shots", count: 2 };
  return null;
}

/** Fewest photos a cut needs with no AI shot (the carousel and the grid 3, the split 2); cutShortfall's image rule. */
export function cutMinPhotos(cut: EditorialCut): number {
  const need = (layout: string) => cut.shots.some((s) => s.layout === layout);
  return need("carousel") || need("grid") ? 3 : need("split") ? 2 : 1;
}

export function buildEditorialSpec(
  input: EditorialInput,
  cut: EditorialCut = SIGNATURE,
): ProductVideoSpec {
  const aiCount = input.ai.slice(0, 3).filter(Boolean).length;
  // Too little material for the cut (cutShortfall): the signature cut stands in.
  if (cutShortfall(cut, input) || (cut.needs === "sprint4" && !sprint4Native()))
    cut = SIGNATURE;
  const ai = [0, 1, 2].map((i) => input.ai[i] || null);
  // Only AI shots and no photo: they stand in for the photos.
  const photos =
    input.photos.length > 0 ? input.photos : ai.filter((a): a is string => !!a);
  if (photos.length < 1) throw new Error("editorial needs a photo");
  const n = photos.length;
  const shots = cut.shots;
  const duration = cutDuration(cut);
  const layout = ratioLayout(input.ratio);

  // Images: AI shots and seller shots first, then missing AI shots from the
  // photos in turn (from the first one the seller shots left unused), avoiding
  // the neighbours' photo where possible.
  let seller = 0;
  const collage = new Map<number, string[]>();
  // Carousel pool: seller photos and AI shots in turn, no duplicates.
  const pool: string[] = [];
  const aiShots = ai.filter((a): a is string => !!a);
  for (let j = 0; j < Math.max(photos.length, aiShots.length); j++)
    for (const u of [photos[j], aiShots[j]])
      if (u && !pool.includes(u)) pool.push(u);
  const carouselImages = (count: number) => {
    const out = Array.from({ length: count }, (_, j) => pool[j % pool.length]);
    // The loop seam: the last card must not repeat the first (pool of 3+).
    if (out[count - 1] === out[0])
      out[count - 1] =
        pool.find((p) => p !== out[0] && p !== out[count - 2]) ??
        out[count - 1];
    return out;
  };
  const images: (string | null)[] = shots.map(
    ({ source, cards, layout: lay, pop }, i) => {
      if (source === "photo" && lay) return pool[0];
      const src = source === "cutout" ? (pop?.backdrop ?? "photo") : source;
      if (src !== "photo") return ai[AI_INDEX[src]];
      if (source === "photo" && cards && input.photos.length >= 2) {
        const count = Math.min(cards, MAX_CARDS, n);
        collage.set(
          i,
          Array.from({ length: count }, (_, j) => photos[(seller + j) % n]),
        );
        seller += count;
        return photos[(seller - count) % n];
      }
      const k = seller++;
      if (k < n) return photos[k];
      return photos[(cut.pairs ? cut.pairs[k % cut.pairs.length] : k) % n];
    },
  );
  // Inset cut: every AI shot alternates over the AI shots when fewer than 3
  // exist (a seller-photo shot, like the opening, stays the photo).
  if (cut.inset && aiCount < 3) {
    const have = ai.filter((a): a is string => !!a);
    let k = 0;
    images.forEach((_, i) => {
      if (shots[i].source !== "photo") images[i] = have[k++ % have.length];
    });
  }
  let next = seller % n;
  images.forEach((img, i) => {
    if (img) return;
    const penalty = (p: string) =>
      (p === images[i - 1] ? 2 : 0) +
      (p === images[i + 1] ? 1 : 0) +
      (i === images.length - 1 && p === images[0] ? 3 : 0);
    let best = next;
    for (let j = 1; j < n; j++) {
      const cand = (next + j) % n;
      if (penalty(photos[cand]) < penalty(photos[best])) best = cand;
    }
    images[i] = photos[best];
    next = (best + 1) % n;
  });

  // Seeded -1...1 sequences: the same input always gives the same video. The
  // roll has its own, so the x/y drift stays as before.
  const seeded = (seed: number) => () => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 2147483647) * 2 - 1;
  };
  const rnd = seeded(7),
    roll = seeded(11);
  const { drift, roll: wobble } = cut.handheld;

  const scenes: ProductScene[] = shots.map((shot, i) => {
    const image = images[i] as string;
    const len = shot.end - shot.start;
    const src =
      shot.source === "cutout" ? (shot.pop?.backdrop ?? "photo") : shot.source;
    const own =
      src !== "photo" &&
      (image === ai[AI_INDEX[src]] || (!!cut.inset && ai.includes(image)));
    const mode = shot.mode ?? "photo";
    const { motion } = shot;
    const style = mode === "depth" ? "glide" : (motion.style ?? "drift");
    const r0 = motion.roll ?? 0;
    // Depth crops are camera moves; our AI shots stop at AI_ZOOM, seller
    // photos are pulled toward the centre.
    const pull = ({ scale: s, x, y }: CutCrop): Crop =>
      mode === "depth"
        ? [s, x, y]
        : own
          ? [s, x, y]
          : [s, 0.5 + (x - 0.5) * PULL, 0.5 + (y - 0.5) * PULL];
    const a = pull(shot.crop),
      b = pull(motion.to);
    let keys: ProductKey[];
    if (style === "glide") {
      keys = [key(0, a, "linear", r0), key(len, b, motion.ease ?? "linear")];
    } else {
      // Linear push/pan plus handheld drift and roll at the inner keys
      // (level on the cuts, besides the shot's own roll).
      const segs = Math.max(2, Math.round(len / 0.5));
      keys = Array.from({ length: segs + 1 }, (_, j) => {
        const f = j / segs;
        const s = a[0] + (b[0] - a[0]) * f;
        const inner = j > 0 && j < segs;
        const wob = inner ? drift / s : 0;
        return key(
          len * f,
          [
            s,
            a[1] + (b[1] - a[1]) * f + rnd() * wob,
            a[2] + (b[2] - a[2]) * f + rnd() * wob,
          ],
          "linear",
          (inner ? roll() * wobble : 0) + r0 * (1 - f),
        );
      });
    }
    const cutoutUri =
      shot.source === "cutout" ? input.cutouts.find(Boolean) : undefined;
    if (cutoutUri && shot.pop) {
      const popKeys = shot.pop.keys.map((k) => ({
        ...key(k.t, [k.scale, k.x, k.y], k.ease ?? "linear", k.rotation ?? 0),
        opacity: k.opacity ?? 1,
      }));
      const popScene: ProductScene = {
        start: shot.start,
        image: cutoutUri,
        mode: "cutout",
        keys: keysForRatio(popKeys, "cutout", layout),
        transition: { ...(shot.transition ?? CUT) },
        background: { ...CARDS_BACKDROP, image, shade: 0 },
      };
      if (shot.shade !== undefined) popScene.shade = shot.shade;
      return popScene;
    }
    const scene: ProductScene = {
      start: shot.start,
      image,
      mode,
      // Wider frames: same photo point, a little more zoom (9:16 unchanged).
      // Our AI shots are rescaled into AI_ZOOM, keeping the move's direction.
      keys: own
        ? fitZoom(
            keysForRatio(mode === "depth" ? keys : fitPan(keys), mode, layout),
          )
        : keysForRatio(keys, mode, layout),
      transition: { ...(shot.transition ?? CUT) },
    };
    if (shot.shade !== undefined) scene.shade = shot.shade;
    const cards = collage.get(i);
    if (shot.layout === "split" && shot.source === "photo") {
      scene.mode = "split";
      // Before / after are the seller's own photos; an AI shot only fills a missing second one.
      scene.images = [photos[0], photos[1] ?? pool.find((p) => p !== photos[0]) ?? pool[1]];
      scene.dividerAt = shot.split?.at ?? 0.6;
      scene.dividerDuration = shot.split?.duration ?? 1.2;
      if (shot.split?.to !== undefined) scene.dividerTo = shot.split.to;
      if (shot.split?.line === false) scene.dividerLine = false;
    } else if (shot.layout === "grid" && shot.source === "photo") {
      const count = Math.max(MIN_GRID, Math.min(MAX_GRID, shot.cards ?? 4));
      scene.mode = "grid";
      // Seller photos first (a price pill sits on each cell), AI shots only fill the rest.
      const gridPool = [...new Set([...photos, ...pool])];
      scene.images = Array.from({ length: count }, (_, j) => gridPool[j % gridPool.length]);
      if (shot.grid?.gap !== undefined) scene.gridGap = shot.grid.gap;
      if (shot.grid?.corner !== undefined) scene.gridCorner = shot.grid.corner;
      if (shot.grid?.stagger !== undefined) scene.gridStagger = shot.grid.stagger;
      scene.background = { ...CARDS_BACKDROP, ...shot.backdrop };
    } else if (shot.layout === "carousel" && shot.source === "photo") {
      scene.mode = "cards";
      scene.images = carouselImages(
        Math.max(3, Math.min(MAX_CAROUSEL, shot.cards ?? 7)),
      );
      scene.rotations = [-8];
      scene.layout = "carousel";
      scene.step = 60 / cut.bpm;
      if (sprint4Native()) scene.carouselVersion = 2;
      scene.background = { ...CARDS_BACKDROP, ...shot.backdrop };
    } else if (cards) {
      scene.mode = "cards";
      scene.images = cards;
      scene.background = { ...CARDS_BACKDROP, ...shot.backdrop };
    }
    return scene;
  });

  const name = input.name.trim().slice(0, LIMITS.maxTextLength);
  // A price field written "199 / 249 / 299 / 349" gives a pill per grid cell (cellPrices).
  const prices = input.price
    .split(/[/|;]/)
    .map((p) => p.trim().slice(0, 20))
    .filter(Boolean);
  // Only a list where every part has a digit ("99 TL / adet" is one price).
  const perCell =
    !!cut.cellPrices && prices.length >= 2 && prices.every((p) => /\d/.test(p));
  // The whole price (the field allows 48): a 20 cut ended "199 / 249 / 299 / 349" mid-number.
  const price = perCell ? "" : input.price.trim().slice(0, LIMITS.maxTextLength);
  const text = (
    t: string,
    start: number,
    end: number,
    size916: number,
    style: CutText,
  ): ProductText => {
    // Feed shapes: the shape's text factor (two lines at most still holds,
    // smaller type never wraps more) and the whole box inside FEED_BAND.
    let y = style.y,
      size = size916;
    if (layout.box) {
      size = r4(size916 * layout.text);
      const lines = estimateLines(t, size, style.font, style.tracking);
      const half = textHalfHeight(lines, size, false, layout.tall);
      const lo = Math.ceil((layout.top + half) * 10000) / 10000,
        hi = Math.floor((layout.bottom - half) * 10000) / 10000;
      y = Math.max(lo, Math.min(hi, layout.y(style.y)));
    }
    let x: number | undefined;
    if (style.x !== undefined) {
      // Keep the box inside the side band; too wide for it = centred.
      // The widest wrapped line, not the one-line width.
      const half =
        Math.min(widestLine(t, size, style.font, style.tracking), 0.86) / 2;
      x =
        half <= 0.43
          ? r4(Math.max(0.07 + half, Math.min(0.93 - half, style.x)))
          : 0.5;
    }
    return {
      text: t,
      start,
      end,
      y,
      ...(x !== undefined ? { x } : {}),
      size,
      weight: style.weight,
      color: TEXT_COLOR,
      fill: "",
      animation: style.animation,
      exit: style.exit,
      font: style.font,
      tracking: trackingFor(style.font, style.tracking),
      shadow: TEXT_SHADOW,
    };
  };
  const texts: ProductText[] = [];
  const { title, end, sub, strobe } = cut;
  if (name && title) {
    const one = title.width / textWidth(name, 1, title.font, title.tracking);
    const size = Math.min(title.max, Math.max(title.min, one));
    const titleSize = fit(name, r4(size), title.font, title.tracking);
    texts.push(text(name, title.start, title.end, titleSize, title));
    if (sub && price) {
      const half = (t: string, sz: number, f: FontStyle, tr: number) =>
        textHalfHeight(estimateLines(t, sz, f, tr), sz, false);
      const subSize = fit(price, sub.size, sub.font, sub.tracking);
      const y = r4(
        title.y +
          half(name, titleSize, title.font, title.tracking) +
          0.012 +
          half(price, subSize, sub.font, sub.tracking),
      );
      texts.push(text(price, sub.start, sub.end, subSize, { ...sub, y }));
      // Whole, like the price line: a 20 cut ended "1.499 TL yerine 1.249 TL" mid-number.
      const old = (input.oldPrice ?? "").trim().slice(0, LIMITS.maxTextLength);
      if (cut.strike && old) {
        const oldSize = fit(old, r4(subSize * 0.4), sub.font, sub.tracking);
        const oy = r4(
          y +
            half(price, subSize, sub.font, sub.tracking) +
            0.012 +
            half(old, oldSize, sub.font, sub.tracking),
        );
        texts.push({
          ...text(old, sub.start, sub.end, oldSize, { ...sub, y: oy }),
          strike: true,
        });
      }
    }
  }
  if ((name || price) && end) {
    // The lockup: the name in title size (the price alone when there is no
    // name), the price small under it, both in the top band.
    const main = name || price;
    const mainSize = fit(main, end.size, end.font, end.tracking);
    texts.push({
      ...text(main, end.start, duration, mainSize, end),
      shadow: END_SHADOW,
      lockup: true,
    });
    if (name && price) {
      const half = (t: string, sz: number, f: FontStyle, tr: number) =>
        textHalfHeight(estimateLines(t, sz, f, tr), sz, false);
      // About half the name's size, never under 0.037 of the width (40 px at 1080).
      const priceSize = fit(price, Math.min(end.price, Math.max(0.037, r4(mainSize * 0.5))), end.font, end.tracking);
      const y = r4(
        end.y +
          half(name, mainSize, end.font, end.tracking) +
          0.012 +
          half(price, priceSize, end.font, end.tracking),
      );
      texts.push({
        // Feed shapes shrink the type: the price keeps 0.037 of the width after that factor.
        ...text(price, end.start, duration, Math.max(priceSize, r4(0.037 / layout.text)), { ...end, y }),
        shadow: END_SHADOW,
        lockup: true,
      });
    }
  }
  // Whole or not at all: a count that stops at 2 says nothing.
  const notes = cut.notes ?? [];
  const noteRoom =
    !input.reserve ||
    texts.length + notes.length + input.reserve <= Math.min(LIMITS.maxTexts, textCap());
  for (const note of noteRoom ? notes : [])
    texts.push({
      ...text((note.label && input.labels?.[note.label]) || note.text, note.start, Math.min(note.end, duration), Math.max(note.size, 0.022 / layout.text), {
        font: note.font,
        weight: note.weight,
        tracking: note.tracking ?? 0,
        y: note.y,
        x: note.x,
        animation: note.animation,
        exit: note.exit,
      }),
      ...(note.shadow !== undefined ? { shadow: note.shadow } : {}),
    });
  const gridScene = scenes.find((s) => s.mode === "grid");
  if (perCell && cut.cellPrices && gridScene) {
    const cp = cut.cellPrices,
      [rw, rh] = layout.ratio.split(":").map(Number);
    const cells = gridCells(
      gridScene.images?.length ?? MIN_GRID,
      gridScene.gridGap ?? 0.02,
      rw / rh,
    );
    const seen = new Set<string>();
    cells.slice(0, prices.length).forEach((cell, i) => {
      // A repeated photo carries one price only.
      const img = gridScene.images?.[i] ?? "";
      if (seen.has(img)) return;
      seen.add(img);
      texts.push({
        text: prices[i],
        start: r4(gridScene.start + (gridScene.gridStagger ?? 0) * i + 0.35),
        end: duration,
        // Below 0.8 sits under the platform's caption and buttons: that row's pill goes to the cell top.
        y: r4(cell.y + cell.h - 0.045 > 0.8 ? cell.y + 0.045 : cell.y + cell.h - 0.045),
        x: r4(cell.x + cell.w / 2),
        size: cp.size,
        weight: cp.weight,
        color: cp.color,
        fill: cp.fill,
        animation: "fade",
        exit: "cut",
        font: cp.font,
        tracking: 0,
      });
    });
  }
  if (strobe) {
    const letters = [...name.toLocaleUpperCase("tr")].filter((ch) =>
      /\p{L}/u.test(ch),
    );
    if (letters.length > 0 && strobe.spots.length > 0)
      strobe.at.forEach((at, i) => {
        // The reserved places (a Sezon hook) stay free here too, like the notes above.
        if (texts.length >= Math.min(LIMITS.maxTexts, textCap()) - (input.reserve ?? 0)) return;
        const spot = strobe.spots[i % strobe.spots.length];
        texts.push({
          text: letters[i % letters.length],
          start: at,
          end: r4(at + 1 / 30),
          y: spot.y,
          x: spot.x,
          size: strobe.size,
          weight: "heavy",
          color: "#FFFFFF",
          fill: "",
          animation: "cut",
          exit: "cut",
          font: strobe.font,
          tracking: 0,
        });
      });
  }

  const base = buildSpec({
    template: "campaign",
    palette: input.palette,
    product: scenes[0].image,
    headline: name || " ",
    price: "",
    badge: "",
    cta: "",
    quality: input.quality,
    watermark: false,
    music: null,
    ratio: layout.ratio,
  });
  const rest = base.keys[base.keys.length - 1];
  const hold = (t: number): ProductKey => ({ ...rest, t, ease: "linear" });

  return {
    product: scenes[0].image,
    quality: base.quality,
    duration,
    fps: 30,
    bitrate: base.bitrate,
    background: base.background,
    camera: { zoomFrom: 1, zoomTo: 1 },
    keys: [hold(0), hold(duration)],
    shadow: scenes.some((sc) => sc.mode === "cutout") ? false : base.shadow,
    reflection: false,
    sweeps: [],
    sparkles: null,
    texts,
    watermark: input.watermark === true,
    music: input.music ?? null,
    relief: 0,
    ratio: layout.ratio,
    shots: [],
    scenes,
    look: {
      ...(base.look ?? { sceneBlur: 0, parallax: 0, harmonize: 0 }),
      grain: cut.look.grain,
      vignette: cut.look.vignette,
    },
    grade: { ...cut.grade, blackPoint: 0.8, match: 0.7, sharpen: 0.7 },
    ...(cut.leaks ? { leaks: cut.leaks.map((l) => ({ ...l })) } : {}),
    ...(cut.inset && input.photos[0] && ai.some(Boolean)
      ? {
          insets: [
            {
              uri: input.photos[0],
              ...cut.inset,
              width: insetWidth(cut.inset.width, layout.ratio),
              y: insetY(cut.inset, layout.ratio),
            },
          ],
        }
      : {}),
  };
}
