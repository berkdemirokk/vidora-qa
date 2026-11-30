import {
  LIMITS,
  MAX_CARDS,
  MAX_GRID,
  MIN_GRID,
  gridCells,
  MAX_CAROUSEL,
  buildSpec,
  frameSize,
  isWholePhotoCutout,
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
  type ProductShake,
  type ProductShape,
  type ProductBackground,
  type ProductText,
  type ProductVideoSpec,
  type SceneTransition,
  type TextAnimation,
  poseAt,
  upperFor,
} from "../product-templates.ts";
import type { Lang } from "../i18n/lang.ts";
import { keysForRatio, mixHex, ratioLayout } from "./build.ts";
import { depthify, shoot3d, shootStage3d, stageLight } from "./camera.ts";
import { look2, sprint4Native, textCap } from "../native-gate.ts";
import { endCardLayout, endCardScene } from "./end-card.ts";
import {
  GAP,
  LABEL_FACE,
  numberFace,
  SIZE_FLOOR,
  boxOf,
  captionPlate,
  chip,
  contrast,
  cutLook,
  discountPct,
  endAt,
  fitLine,
  flatGround,
  groundFor,
  hookScene,
  hookTexts,
  insideX,
  ladder,
  look2Texts,
  nameStyle,
  onGrid,
  palFromBands,
  palFromPalette,
  photoZoom,
  poolGround,
  priceScene,
  priceBeatScene,
  carries,
  priceTexts,
  scaleCap,
  splitGround,
  styledText,
  withAccent,
  type CutLook,
  type LookContext,
  type Px,
  type RawBands,
} from "./look.ts";
import { REASONS_FILM, STAGE_FILMS, buildStageFilm, cutoutTrusted, poseScene, stageFilm, stageGeo, stageLeaks, type Geo } from "./stage.ts";
import { buildPhotoFilm } from "./photo-first.ts";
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
  /**
   * Words in the app's language: a cut's badge (stok, kargo: `stock`, `ship`), the saving pattern
   * (`discount`, "{0}" = the per cent) and the proof label (`real`); absent = the Turkish text.
   */
  labels?: Partial<Record<NonNullable<CutNote["label"]> | "discount" | "real", string>>;
  /** The call line of the end card (the editor's CTA field); empty or absent = none. */
  cta?: string;
  /** The app language: upper case follows it. Default "tr". */
  lang?: Lang;
  /** A season line: a pill above the name on frame 0 (it takes the cut's badge's place). */
  kicker?: string;
  /** The season's colour: the kicker pill's fill (its text is whichever of ink and cream reads on it). */
  kickerFill?: string;
  /**
   * The seller's key points ("Öne çıkan özellikler"): up to 3 short lines of 28 characters. On the
   * next native build they are neden's reasons (three of them) and caption plates on the shots that
   * declare a free zone; the 1.2.0 binary's six texts have no place for them.
   */
  lines?: string[];
  /** The brand kit's accent: replaces the palette's accent (the price colour). */
  brandAccent?: string | null;
  /** The product's own six raw colours (palFromBands); absent = the picked palette's colours. */
  look?: RawBands;
  /** A brand logo will be drawn top-left (withLogo): the name stacks start under it. */
  logo?: boolean;
  /**
   * Text places to keep free under the build's cap for a text added after (a Sezon hook, dressSpec):
   * a cut's notes are left out when they would take them (only the old binary's 6 texts are that tight).
   */
  reserve?: number;
  /**
   * Pixel sizes of `photos` (same order; null = unknown) and of the first cut-out: no source is
   * drawn above its own sharpness (LOOK-V2 10.2). The editor measures both; absent = no caps.
   */
  sizes?: { photos: ((Px & { box?: { x: number; y: number; w: number; h: number } }) | null)[]; cutout?: (Px & { fill?: number; x?: number; y?: number }) | null };
  /**
   * How many of `photos` are pictures of their own, counted from the first (a sample product's
   * second and third files are crops of its first: 1). Default: all of them.
   */
  independent?: number;
  /** The product stands upright (cosmetics, food, home): the cut-out never tilts past 2 degrees. */
  stands?: boolean;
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
  /**
   * Photo shots only: picture `pick` of the material in order (seller photos first, then the AI
   * shots; it wraps), the order a grid's cells and a split's two sides use. Absent = the next
   * seller photo in turn.
   */
  pick?: number;
  /** An AI shot whose frame leaves this band free of the product: a seller line may sit there as a plate (12, F2). */
  zone?: "top" | "low";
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
  /** Seller photo 1 as a small rounded card over the whole frame (9:16 centre and width); dropped with no AI shot. */
  inset?: Omit<InsetCard, "uri">;
  /** What the card says (13): "price" = the price chip sits on its lower edge; "real" = the proof label under it. */
  insetLabel?: "price" | "real";
  /** The price scene's window (seconds) when the cut places it itself; absent = the shot at 35 % of the film (12, F3). */
  priceAt?: [number, number];
  /** Fixed texts (labels, a caution line): the same words in every language, built as given. */
  notes?: CutNote[];
  /**
   * layout "grid" cuts: a price pill at the foot of each cell, from the price field written as
   * "199 / 249 / 299 / 349" (two or more prices; one price stays the price line).
   */
  cellPrices?: { size: number; font: FontStyle; weight: ProductText["weight"]; fill: string; color: string };
  /** The old price, struck through under the price line (needs a price and an old price). */
  strike?: boolean;
  /** The brand kit's type family: replaces the cut's DISPLAY face (withKitFont; a script face stays). */
  kitFont?: FontStyle;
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
function fitZoom(keys: ProductKey[], cap = AI_ZOOM): ProductKey[] {
  const top = Math.max(...keys.map((k) => k.scale));
  if (top <= cap) return keys;
  const f = cap / top;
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
  // The name on its plate over the opening.
  poster: 1.2,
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
    { start: 2.5, end: 3.5, source: "context", zone: "top", crop: c(1.4, 0.65, 0.4), motion: { to: c(1.4, 0.58, 0.4) } },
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
  // The three-card collage.
  poster: 2.6,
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

/**
 * The photo card's box in this frame shape (13): the cut's 9:16 centre and width, the card no
 * taller than a quarter of the frame (0.3 in the feed shapes), its top inside the feed band.
 * `photo`: the picture's pixel size (unknown = as tall as a 9:16 photo, so a label under the card never lands on it).
 */
function insetBox(
  inset: { x: number; y: number; width: number },
  layout: ReturnType<typeof ratioLayout>,
  photo: Px | null | undefined,
): { x: number; y: number; width: number; h: number } {
  const [w, h] = layout.ratio.split(":").map(Number);
  const tall = (photo && photo.width > 0 && photo.height > 0 ? photo.height / photo.width : 16 / 9) * (w / h);
  const width = r4(Math.min(inset.width, (layout.box ? 0.3 : 0.25) / tall));
  const hh = width * tall;
  const y = layout.box ? Math.max(layout.y(inset.y), layout.top + 0.01 + hh / 2) : inset.y;
  return { x: inset.x, y: r4(Math.min(y, 0.965 - hh / 2)), width, h: hh };
}

/** The seller's key points as the builders take them: trimmed, 28 characters, at most three. */
export const cleanLines = (lines: readonly string[] | undefined): string[] =>
  (lines ?? []).map((l) => String(l).trim().slice(0, 28).trim()).filter(Boolean).slice(0, 3);

/** Where an `inOut` sweep has covered `p` (0...1) of its way, as a share of its time (the divider's ease). */
const sweepShare = (p: number): number => (p < 0.5 ? Math.cbrt(p / 4) : 1 - Math.cbrt(2 * (1 - p)) / 2);

/**
 * What a cut lacks for `input`: the carousel and the grid need 3 distinct
 * images, the split 2, the inset cut 2 AI shots to alternate. null = enough.
 * buildEditorialSpec falls back to the signature cut on a shortfall, and the
 * editor says so (create.tsx), so the fallback is never silent.
 */
export function cutShortfall(
  cut: EditorialCut,
  input: { photos: readonly string[]; ai: readonly (string | null)[]; independent?: number },
): { need: "images" | "shots"; count: number } | null {
  const aiCount = input.ai.slice(0, 3).filter(Boolean).length;
  // Crops of one photo (a sample's derived frames) are one picture.
  const own = input.photos.slice(0, Math.max(1, input.independent ?? input.photos.length));
  const distinct = new Set([
    ...own,
    ...input.ai.slice(0, 3).filter(Boolean),
  ]).size;
  const need = (layout: string) => cut.shots.some((s) => s.layout === layout);
  if (need("carousel") && distinct < 3) return { need: "images", count: 3 };
  if (need("grid") && distinct < 3) return { need: "images", count: 3 };
  if (need("split") && distinct < 2) return { need: "images", count: 2 };
  if (cut.inset && aiCount < 2) return { need: "shots", count: 2 };
  return null;
}

/**
 * How a video is made from `input` (LOOK-V2 10.1). Three or more sources (independent seller
 * pictures + AI shots): "photo", the cut's own shot list. One or two: "stage", the cut-out through
 * the cut's stage film (recipes/stage.ts), or "kit", the frame kit, when there is no usable cut-out
 * (none, the whole photo, or too small for the frame). `cut` is the cut really drawn: a cut that
 * needs the next native build plays as the signature cut on an older binary.
 */
export function editorialRoute(
  input: Pick<EditorialInput, "photos" | "ai" | "cutouts" | "independent" | "sizes" | "quality" | "ratio" | "lines">,
  given: EditorialCut = SIGNATURE,
): { route: "photo" | "stage" | "kit" | "lead"; cut: EditorialCut } {
  const gated = given.needs === "sprint4" && !sprint4Native();
  const cut = gated ? (given.kitFont ? { ...SIGNATURE, kitFont: given.kitFont } : SIGNATURE) : given;
  const sources =
    Math.min(input.photos.length, Math.max(1, input.independent ?? input.photos.length)) +
    input.ai.slice(0, 3).filter(Boolean).length;
  // Photo-led: three sources; a cut with no one-photo film (a probe); and the before / after cut with
  // its two photos, whose split is the whole point of it.
  const split = sources === 2 && cut.shots.some((s) => s.layout === "split") && !cutShortfall(cut, input);
  const size = input.sizes?.cutout ?? null;
  const usable =
    !!input.cutouts.find(Boolean) &&
    !(size && isWholePhotoCutout(size, input.sizes?.photos[0])) &&
    stageGeo({ cutoutSize: size, frame: frameSize(input.ratio, input.quality) }) !== null;
  // neden with the seller's three lines plays its reasons film on the cut-out whatever the material (13).
  const reasons = usable && input.photos.length >= 1 && stageFilm(cut.id, cleanLines(input.lines), sprint4Native()) === REASONS_FILM;
  if (reasons) return { route: "stage", cut };
  if (input.photos.length < 1 || sources >= 3 || split || !STAGE_FILMS[cut.id]) return { route: "photo", cut: given };
  // A cut-out that cannot stand on a ground (its backdrop came with it, a small ragged mask): the photo
  // leads the film, big, instead of a card on a poster (photo-first.ts).
  const trusted = cutoutTrusted(size, input.sizes?.photos[0]);
  return { route: usable ? (trusted ? "stage" : "lead") : "kit", cut };
}

/**
 * The moment a cut's poster shows for `input`: the cut's own `poster` (authored on its shot list),
 * or, in a one-photo film, one second after the price lands: the offer on screen, the entrance over.
 */
export function posterTime(input: Parameters<typeof editorialRoute>[0], given: EditorialCut): number {
  const { route, cut } = editorialRoute(input, given);
  return route === "photo" ? given.poster : onePhotoPosterTime(cut);
}
/** The poster's moment in a cut's one-photo film (a sample product's card): the price, landed. */
export const onePhotoPosterTime = (cut: EditorialCut): number =>
  r4(Math.min((STAGE_FILMS[cut.id] ?? STAGE_FILMS.signature).price + 1, endAt(cut) - 0.2));

/** Fewest photos a cut needs with no AI shot (the carousel and the grid 3, the split 2); cutShortfall's image rule. */
export function cutMinPhotos(cut: EditorialCut): number {
  const need = (layout: string) => cut.shots.some((s) => s.layout === layout);
  return need("carousel") || need("grid") ? 3 : need("split") ? 2 : 1;
}

/**
 * The three windows LOOK V2 lays over a cut's shot list (seconds): the hook [0, hook], the price
 * scene `price` with the moment the hero price lands, and the end card [end, duration]. `hero`:
 * the video has a price with a number; without one there is no price scene (price = [end, end]).
 */
export function cutWindows(
  cut: EditorialCut,
  hero = true,
): { hook: number; price: [number, number]; landing: number; end: number } {
  const shots = cut.shots,
    duration = cutDuration(cut),
    beat = 60 / cut.bpm;
  const e0 = endAt(cut);
  const first = shots[0];
  // A long or laid-out first shot (carousel, grid, split) gives the hook its first 1.5 s.
  const h1 = first.layout || first.end > 3 ? onGrid(1.5, cut.bpm) : first.end;
  if (!hero) return { hook: h1, price: [e0, e0], landing: e0, end: e0 };
  // F3: the shot that holds 35 % of the film, with the next ones until the scene is 3 beats long
  // (1.6 s at least: with full material the pictures are the film, the price scene is its peak, not its body).
  // On 1.2.0 (six texts: often no chip to carry the price on) it keeps its 4 beats, 2.4 s at least.
  const short = sprint4Native();
  const minLen = short ? Math.max(3 * beat, 1.6) : Math.max(4 * beat, 2.4);
  const at = 0.35 * duration;
  const i = Math.max(0, shots.findIndex((s) => s.start <= at && at < s.end));
  const sh = shots[i];
  let p0: number, p1: number;
  if (cut.priceAt) {
    // The cut places its price scene itself (13).
    [p0, p1] = [onGrid(cut.priceAt[0], cut.bpm), onGrid(cut.priceAt[1], cut.bpm)];
    // (its last 2 s: the time before it stays with the cut's pictures)
    // (never so late that the price lands past 56 % of the film: 4, rule 3)
    // (and only when that gives the pictures 0.6 s or more: a shorter rest of a shot is a flash)
    const late = Math.min(onGrid(p1 - 2, cut.bpm), onGrid(0.56 * duration - 0.3 - 30 / cut.bpm, cut.bpm));
    if (short && p1 - p0 > 2.2 && late - p0 >= 0.6 - 1e-6) p0 = late;
  } else if (sh.layout || sh.end - sh.start > 8 * beat || sh.start < h1 - 1e-6) {
    // One long shot (carousel, grid, split): the scene is cut out of it, on the beat.
    p0 = Math.max(onGrid(0.3 * duration, cut.bpm, 1), cutLook(cut.id).open === "own" ? 0 : h1);
    p1 = onGrid(p0 + minLen + beat / 4, cut.bpm);
    // (under 1.2 s of the shot left after it: the scene runs to the shot's end, the collage does not come back for a blink)
    if (sh.end - p1 < 1.2 && sh.end > p0) p1 = sh.end;
  } else {
    p0 = sh.start;
    let j = i;
    while (shots[j].end - p0 < minLen - 1e-6 && j + 1 < shots.length && shots[j].end < e0 - 1e-6) j++;
    p1 = shots[j].end;
    // A long shot under it: the scene takes 2 s of it, the rest of the shot plays on (a picture, not the stage).
    const cutAt = onGrid(p0 + 2, cut.bpm);
    if (short && p1 - p0 > 2.2 && p1 - cutAt >= 0.6 - 1e-6 && cutAt - p0 >= 1.6 - 1e-6) p1 = cutAt;
  }
  if (p1 > e0 - 0.5) p1 = e0;
  // The price lands 0.3 s into its scene at the latest: until then the frame holds a small struck old
  // price over a small product.
  let landing = p0 + (cutLook(cut.id).landsAt ?? (onGrid(0.3, cut.bpm) || 0.3));
  // The peak lands between 30 % and 56 % of the film (4, rule 3).
  while (landing < 0.3 * duration - 1e-6) landing += beat / 2;
  return { hook: h1, price: [p0, p1], landing: r4(Math.min(landing, p1 - 1)), end: e0 };
}

/**
 * The cut's own shot list as scenes, one per shot, before LOOK V2 lays its hook, price scene and
 * end card over it (buildEditorialSpec). The shots outside those windows play exactly like this.
 */
export function cutShotScenes(input: EditorialInput, cut: EditorialCut = SIGNATURE): ProductScene[] {
  return shotScenes(input, cut).scenes;
}

function shotScenes(input: EditorialInput, cut: EditorialCut) {
  const aiCount = input.ai.slice(0, 3).filter(Boolean).length;
  // Too little material for the cut (cutShortfall): the signature cut stands in.
  if (cutShortfall(cut, input) || (cut.needs === "sprint4" && !sprint4Native()))
    cut = cut.kitFont ? { ...SIGNATURE, kitFont: cut.kitFont } : SIGNATURE;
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
  // The material in order: the seller's photos, then the AI shots (a grid's cells, a split's two sides, `pick`).
  const ordered = [...new Set([...photos, ...pool])];
  const images: (string | null)[] = shots.map(
    ({ source, cards, layout: lay, pop, pick }, i) => {
      if (source === "photo" && lay) return pool[0];
      const src = source === "cutout" ? (pop?.backdrop ?? "photo") : source;
      if (src !== "photo") return ai[AI_INDEX[src]];
      if (pick !== undefined) return ordered[pick % ordered.length];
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
      scene.images = [ordered[0], ordered[1] ?? ordered[0]];
      scene.dividerAt = shot.split?.at ?? 0.6;
      scene.dividerDuration = shot.split?.duration ?? 1.2;
      if (shot.split?.to !== undefined) scene.dividerTo = shot.split.to;
      if (shot.split?.line === false) scene.dividerLine = false;
    } else if (shot.layout === "grid" && shot.source === "photo") {
      const count = Math.max(MIN_GRID, Math.min(MAX_GRID, shot.cards ?? 4));
      scene.mode = "grid";
      // Seller photos first (a price pill sits on each cell), AI shots only fill the rest.
      scene.images = Array.from({ length: count }, (_, j) => ordered[j % ordered.length]);
      if (shot.grid?.gap !== undefined) scene.gridGap = shot.grid.gap;
      if (shot.grid?.corner !== undefined) scene.gridCorner = shot.grid.corner;
      if (shot.grid?.stagger !== undefined) scene.gridStagger = shot.grid.stagger;
      scene.background = { ...CARDS_BACKDROP, ...shot.backdrop };
    } else if (shot.layout === "carousel" && shot.source === "photo") {
      scene.mode = "cards";
      scene.images = carouselImages(
        Math.max(3, Math.min(MAX_CAROUSEL, shot.cards ?? 7)),
      );
      // Tilted to the right: not the rival's arrangement (13).
      scene.rotations = [6];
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

  return { cut, ai, photos, shots, duration, layout, scenes };
}

/**
 * The words and the look of a film (LOOK V2): the name, the hero price, the old price and the
 * saving, the call line, the kicker, the palette, in the cut's family.
 */
function lookContext(input: EditorialInput, cut: EditorialCut, layout: ReturnType<typeof ratioLayout>) {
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

  // LOOK V2 (docs/look-v2/LOOK-V2.md): the hook, the price scene, the end card and the message
  // ladder replace the cut's own title, price line and end lockup (their data stays in the cut).
  const lang = input.lang ?? "tr";
  const s4 = sprint4Native();
  const beat = 60 / cut.bpm;
  const base = cutLook(cut.id);
  // The brand kit's family is the DISPLAY face; a handwritten name keeps its own.
  const look: CutLook =
    cut.kitFont && base.font !== "script"
      ? { ...base, font: cut.kitFont, tracking: cut.kitFont === "impact" ? -0.04 : 0, alt: undefined }
      : base;
  const pal = withAccent(input.look ? palFromBands(input.look) : palFromPalette(input.palette), input.brandAccent);
  // The hero, the chip and the old price need a number; a price with no digit is a label on the end card.
  // (a list typed into another cut, "199 / 249 / 299", is a label too; "99 TL / adet" is one price)
  const isList = prices.length >= 2 && prices.every((p) => /\d/.test(p));
  const hero = /\d/.test(price) && !isList ? price : "";
  const oldPrice = hero ? (input.oldPrice ?? "").trim().slice(0, LIMITS.maxTextLength) : "";
  const pct = discountPct(hero, oldPrice);
  const saving =
    pct === null
      ? ""
      : upperFor((input.labels?.discount ?? "%{0} indirim").replace("{0}", String(pct)), lang).slice(0, LIMITS.maxTextLength);
  const badge = look.badge
    ? (input.labels?.[look.badge] ?? cut.notes?.find((n) => n.label === look.badge)?.text ?? "")
    : "";
  const ctx: LookContext = {
    look,
    pal,
    layout,
    lang,
    s4,
    beat,
    name,
    price: hero,
    oldPrice,
    saving,
    cta: (input.cta ?? "").trim().slice(0, LIMITS.maxTextLength),
    // Priority for the kicker place: the season line, then the cut's own badge (14).
    kicker: (input.kicker ?? "").trim() || badge,
    ...((input.kicker ?? "").trim() && input.kickerFill ? { kickerFill: input.kickerFill } : {}),
    logo: !!input.logo && s4,
    hookAbove: (input.reserve ?? 0) > 0 && !(input.kicker ?? "").trim(),
    ...(input.stands ? { stands: true } : {}),
  };
  // LOOK V2 native additions (16). A photo-led film takes the text timing, the shake and the shapes of
  // its price scene and end card (band, seal, block: the best material must not get the older look);
  // the dissolves, the panels and the palette flip are the one-photo film's (stageSpec passes `l2`).
  const l2 = { timing: look2("textTiming"), shapes: look2("shapes"), shake: look2("shake"), fade: look2("fade") };
  const any = l2.timing || l2.shapes || l2.shake || l2.fade;
  if (any) ctx.l2 = { ...l2, fade: false };
  return { ctx, look, pal, name, price, prices, perCell, hero, lang, s4, beat, l2: any ? l2 : undefined };
}

export function buildEditorialSpec(
  input: EditorialInput,
  given: EditorialCut = SIGNATURE,
): ProductVideoSpec {
  const plan = editorialRoute(input, given);
  if (plan.route !== "photo") return stageSpec(input, plan.cut, plan.route);
  const { cut, ai, photos, shots, duration, layout, scenes } = shotScenes(input, given);
  const { ctx, look, pal, name, price, prices, perCell, hero, beat, s4, lang } = lookContext(input, cut, layout);
  const frame = frameSize(layout.ratio, input.quality);
  const cap0 = scaleCap(input.sizes?.cutout, frame);
  // The cut-out's own sharpness caps the stage scenes of a photo-led film too (12, F8).
  if (input.sizes?.cutout) ctx.heroCap = cap0;
  const cutoutUri = input.cutouts.find(Boolean) ?? null;
  const geo = cutoutUri ? stageGeo({ cutoutSize: input.sizes?.cutout ?? null, frame }) : null;
  // A tall product (a bottle): the price sits high in its band and the product fills the room under it.
  const high = !!geo && geo.aspect < 0.8;
  if (high) ctx.tall = true;
  if (geo && geo.aspect < 0.6) ctx.slim = true;
  const fam = look.family;
  // A ground the price chip (an accent pill) stands off from (3.2 rule 5).
  const chipReads = (g: string) => contrast(pal.accent, g) >= 1.3;

  // The grounds of the cut's own laid-out scenes come from the film's palette (13): cards, grid and
  // carousel on cream (the carousel's bottom fade then fades into paper), the pop on a flat ground.
  for (const sc of scenes) {
    if (sc.mode === "grid") {
      sc.background = flatGround(pal.cream);
      delete sc.shade;
    } else if (sc.mode === "cards")
      sc.background = sc.layout === "carousel" ? { ...flatGround(pal.cream), bottom: mixHex(pal.cream, pal.light, 0.5) } : flatGround(pal.cream);
    else if (sc.mode === "cutout") {
      // pop: the cut-out pops on a ground the chip reads on, no larger than it stays sharp.
      sc.background = flatGround(groundFor("accent", pal, undefined, chipReads));
      delete sc.shade;
      const f = Math.min(1, cap0 / Math.max(...sc.keys.map((k) => k.scale)));
      if (f < 1) sc.keys = sc.keys.map((k) => ({ ...k, scale: r4(k.scale * f) }));
    }
  }

  // Windows: hook [0, h1], price scene [p0, p1], end card [e0, duration].
  const { hook: h1, price: [p0, p1], landing, end: e0 } = cutWindows(cut, !!hero);
  const first = shots[0];
  const firstSrc = first.source === "cutout" ? (first.pop?.backdrop ?? "photo") : first.source;
  const ownOpen = firstSrc !== "photo" && !first.layout && scenes[0].image === ai[AI_INDEX[firstSrc]];
  // A photo open only in 9:16 and with nothing above the name: in the feed shapes, and under a season
  // line or a logo, the plate came down onto the bottle's cap (12, F1: then the cut opens on the stage).
  const clear = !layout.box && !ctx.kicker && !ctx.hookAbove && !ctx.logo;
  // (the context picture opens the film whichever shot the cut's own list starts with: the wide one leaves the top free)
  const wideOpen = look.open === "photo" && clear && !!ai[0] && !first.layout;
  const hookMode: "own" | "photo" | "stage" =
    look.open === "own" ? "own" : wideOpen || (look.open === "photo" && ownOpen && !cutoutUri) ? "photo" : cutoutUri ? "stage" : "photo";

  // Scenes: the cut's own shots with the three windows cut out of them.
  type Piece = {
    start: number;
    end: number;
    scene: ProductScene;
    /** A free band of the shot's picture (CutShot.zone). */
    zone?: "top" | "low";
    /** Laid by LOOK V2 (hook, price scene, end card, a pose scene): not one of the cut's own shots any more. */
    fixed?: boolean;
  };
  let pieces: Piece[] = scenes.map((scene, i) => ({
    start: shots[i].start,
    end: shots[i].end,
    scene,
    ...(shots[i].zone && scene.image === ai[AI_INDEX[shots[i].source as "context"]] ? { zone: shots[i].zone } : {}),
  }));
  const trim = (p: Piece, from: number, to: number): Piece => {
    const off = from - p.start, len = to - from;
    const keys = [
      { ...poseAt(p.scene.keys, off), t: 0 },
      ...p.scene.keys.filter((k) => k.t > off + 1e-6 && k.t < off + len - 1e-6).map((k) => ({ ...k, t: r4(k.t - off) })),
      { ...poseAt(p.scene.keys, off + len), t: r4(len) },
    ];
    const scene: ProductScene = { ...p.scene, start: from, keys };
    if (off > 0) {
      // The second half of a shot the price scene cut in two: it is already there, so no entrance.
      scene.transition = { ...CUT };
      if (scene.gridStagger) scene.gridStagger = 0;
      if (scene.mode === "split") {
        // The divider is back where it stopped at once.
        scene.dividerAt = 0;
        scene.dividerDuration = 0.2;
      }
    } else if (scene.mode === "split") {
      // The sweep ends before the price scene cuts in.
      const sweep = Math.max(0.2, Math.min(scene.dividerDuration ?? 1.2, len - 0.6));
      scene.dividerDuration = r4(sweep);
      scene.dividerAt = r4(Math.max(0, Math.min(scene.dividerAt ?? 0.6, len - sweep - 0.3)));
    }
    return { ...p, start: from, end: to, scene };
  };
  const replace = (a: number, b: number, scene: ProductScene) => {
    const out: Piece[] = [];
    for (const p of pieces) {
      if (p.end <= a + 1e-6 || p.start >= b - 1e-6) out.push(p);
      else {
        // A sliver of a shot is not a scene: the neighbour holds instead.
        if (p.start < a - 0.25) out.push(trim(p, p.start, a));
        if (p.end > b + 0.25) out.push(trim(p, b, p.end));
      }
    }
    out.push({ start: a, end: b, scene: { ...scene, start: a }, fixed: true });
    pieces = out.sort((x, y) => x.start - y.start);
  };
  const tall = layout.tall;

  // Hook (F1): the name on frame 0.
  const hookGround =
    hookMode !== "stage"
      ? null
      : fam === "retail"
        ? groundFor("dark", pal)
        : fam === "quiet"
          ? pal.deep
          : groundFor(cut.id === "pop" ? "accent" : "light", pal);
  // renk's two-colour hook. December: a panel (the lower colour from 0.56 H down: the renderer draws
  // no glow over it, and the plain name stands on the upper colour alone); before it the split, whose
  // second colour stands off the name's plate too.
  const renkGround = (main: string): ProductBackground => {
    const deco = !!ctx.l2?.shapes && !!ctx.l2.timing;
    const other = groundFor("accent", pal, main, deco ? undefined : (g) => contrast(pal.ink, g) >= 1.3);
    return deco ? { ...flatGround(main), bottom: other, panel: r4(layout.box ? layout.y(0.56) : 0.56) } : splitGround(main, other);
  };
  const hook = hookTexts(ctx, {
    start: 0,
    end: hookMode === "own" ? (hero ? p0 : e0) : h1,
    ground: hookGround,
    low: hookMode === "own",
  });
  if (hookMode === "stage" && cutoutUri && hookGround) {
    const ground =
      fam === "quiet"
        ? poolGround(pal)
        : cut.id === "renk"
          ? renkGround(hookGround)
          : flatGround(hookGround);
    replace(
      0,
      h1,
      hookScene(ctx, { start: 0, end: h1, image: cutoutUri, ground, top: hook.bottom + GAP.name * tall, cutId: cut.id }),
    );
  } else if (hookMode === "photo" && wideOpen && !(ownOpen && firstSrc === "context")) {
    // The cut's list starts on another picture: the context shot takes the hook's slot, a slow push inside 1.15.
    replace(0, h1, { start: 0, image: ai[0] as string, mode: "photo", keys: [key(0, [layout.zoom, 0.5, 0.5]), key(h1, [r4(Math.min(1.15, layout.zoom * 1.08)), 0.5, 0.5])], transition: { ...CUT } });
  } else if (hookMode === "photo" && pieces[0].scene.mode !== "cutout") {
    // The picture stays clean under the plate: no shade, and an AI shot no closer than 1.15.
    const sc = pieces[0].scene;
    delete sc.shade;
    if (ownOpen && (sc.mode === "photo" || sc.mode === "depth")) sc.keys = fitZoom(sc.keys, 1.15);
  }

  // pop (13): the cut's own cut-out scene is one more stage scene in a film that opens, peaks and ends on
  // the stage (9 of its 10 s were the cut-out on a flat ground, one of six pictures shown). With a stage
  // hook the pictures take that slot: hard cuts on the beat, the pictures the film shows least first.
  for (const p of pieces.filter((x) => !x.fixed && x.scene.mode === "cutout" && hookMode === "stage")) {
    const pics = [...new Set([...photos, ...ai.filter((a): a is string => !!a)])];
    const uses = (u: string) => pieces.filter((x) => x !== p && !x.fixed && x.scene.image === u && (x.scene.mode === "photo" || x.scene.mode === "depth")).length;
    const order = pics.map((u, i) => ({ u, i, n: uses(u) })).sort((x, y) => x.n - y.n || x.i - y.i);
    const n = Math.max(1, Math.min(order.length, Math.round((p.end - p.start) / 0.75)));
    const marks = Array.from({ length: n + 1 }, (_, k) => (k === 0 ? p.start : k === n ? p.end : onGrid(p.start + ((p.end - p.start) * k) / n, cut.bpm)));
    const punches: Piece[] = [];
    for (let k = 0; k < n; k++) {
      const [a, b] = [marks[k], marks[k + 1]];
      if (b - a < 0.3) continue;
      const [z0, z1] = k % 2 ? [1.08, 1] : [1, 1.08];
      punches.push({
        start: a,
        end: b,
        scene: { start: a, image: order[k].u, mode: "photo", keys: [key(0, [r4(layout.zoom * z0), 0.5, 0.5]), key(b - a, [r4(layout.zoom * z1), 0.5, 0.5])], transition: { ...CUT } },
      });
    }
    if (punches.length) pieces = pieces.flatMap((x) => (x === p ? punches : [x]));
  }

  // Chips: the stretches before the end card that the hook and the hero leave without a word.
  // (a Sezon line added after the build holds the top band until 2 s: no chip beside it; a cut that
  // opens on its own scene, karusel, has its name low-left: the price is top-right from frame 0)
  const hookEnd = Math.max(hookMode === "own" ? 0 : Math.max(hook.name[0]?.end ?? 0, hook.kicker?.end ?? 0), ctx.hookAbove ? 2 : 0);
  const gaps = hero && !perCell
    ? [
        [hookEnd, p0],
        [p1, e0],
      ].filter(([a, b]) => b - a >= 1)
    : [];
  const chips = gaps.sort((a, b) => b[1] - b[0] - (a[1] - a[0]) || a[0] - b[0]).map(([a, b]) => chip(ctx, a, b));
  // On frame 0 nothing fades in.
  for (const t of chips) if (t.start < 1e-6) t.animation = "cut";
  // A kicker beside a chip (karusel under a Sezon pack: both are on frame 0): the kicker keeps the
  // left margin, and a chip it still reaches goes under its row.
  for (const t of chips)
    if (hook.kicker && t.start < hook.kicker.end - 1e-6) {
      const k = hook.kicker, kb = boxOf(k, layout), cb = boxOf(t, layout);
      k.x = insideX(ctx, k, 0);
      if (k.x + kb.w / 2 + 0.02 > (t.x ?? 0.5) - cb.w / 2) t.y = r4(k.y + kb.h / 2 + GAP.text * tall + cb.h / 2);
    }

  // The photo card (13): the seller's first photo top-left over the AI shots, until the price scene.
  const insetEnd = Math.min(cut.inset?.end ?? 0, hero ? p0 : e0);
  const card =
    cut.inset && input.photos[0] && ai.some(Boolean) && insetEnd - cut.inset.start >= 0.5
      ? { ...insetBox(cut.inset, layout, input.sizes?.photos[0]), start: cut.inset.start, end: insetEnd }
      : null;
  if (card && cut.insetLabel === "price")
    // yorum: the card says the price. The chip of its stretch sits on the card's lower edge.
    for (const t of chips)
      if (t.start >= card.start - 1e-6 && t.end <= card.end + 1e-6) {
        t.x = insideX(ctx, t, card.x);
        t.y = r4(card.y + card.h / 2 - 0.01);
      }

  // The grounds of the price scene and the end card.
  // (the cut's own roles, CutLook.priceGround / endGround: inside a family no two cuts share price beat and end card;
  // plain light type, Quiet's and Social's numeral, needs a ground that carries cream)
  const carriesCream = (g: string) => contrast(pal.cream, g) >= contrast(pal.ink, g) && contrast("#FFFFFF", g) > contrast("#000000", g);
  const priceGround = cutoutUri
    ? groundFor(look.priceGround ?? (fam === "quiet" ? "dark" : "darkest"), pal, hookGround ?? undefined, fam === "retail" ? undefined : carriesCream)
    : null;
  const endGround = !cutoutUri
    ? null
    : look.endGround
      ? groundFor(look.endGround, pal, undefined, fam === "quiet" ? carriesCream : undefined)
      : fam === "retail"
        ? // (December: dark type without a shadow and the accent block let Retail's card stand on the light role, 8.2)
          groundFor(ctx.l2?.shapes && ctx.l2.timing ? "light" : "dark", pal)
        : fam === "quiet"
          ? pal.deep
          : groundFor("light", pal);
  const cap = Math.min(LIMITS.maxTexts, textCap()) - (input.reserve ?? 0);
  const priceAt = { start: p0, end: p1, landing, ground: priceGround, high: high && !!priceGround, ...(ctx.slim ? { bottom: layout.box ? layout.y(0.42) : 0.42 } : {}) };
  const endAtCard = { start: e0, duration, ground: endGround, ...(geo && endGround ? { aspect: geo.aspect } : {}) };
  const cardCtx = { ...ctx, price: hero || price };

  // The cut's own device (13): texts that belong to its grid, its split or its photo card.
  const device: ProductText[] = [];
  const gridPiece = pieces.find((p) => p.scene.mode === "grid");
  let gridEnd = gridPiece ? (hero && p0 > gridPiece.start && p0 < gridPiece.end ? p0 : gridPiece.end) : 0;
  if (gridPiece && !hero && gridPiece.end - gridPiece.start > 3.9) {
    // No hero price (a price list, or none): no price scene is cut out of the collage. With a list
    // the cells come in half a second apart, each with its price. 2.7 s in the collage has
    // been read: the cut-out takes the rest of the slot (7.1: without a hero price scene P plays as
    // a pose), or without one the collage's last picture full frame, so nothing stands frozen.
    if (perCell) gridPiece.scene.gridStagger = 0.5;
    // (with no price at all the collage leaves where the price scene would have cut in)
    const at = perCell ? onGrid(gridPiece.start + 2.7, cut.bpm) : cutWindows(cut, true).price[0], len = gridEnd - at;
    const last = gridPiece.scene.images?.at(-1) ?? gridPiece.scene.image;
    replace(
      at,
      gridEnd,
      cutoutUri && geo
        ? poseScene(ctx, geo, { start: at, end: gridEnd, image: cutoutUri, ground: groundFor("darkest", pal), pose: 0 })
        : { start: at, image: last, mode: "photo", keys: [key(0, [layout.zoom, 0.5, 0.5]), key(len, [r4(layout.zoom * 1.06), 0.5, 0.5])], transition: { ...CUT } },
    );
    gridEnd = at;
  }
  if (gridPiece && name && !perCell) {
    // vitrin: the name on a plate over the crossing of the gutters, so it covers the seam instead of crossing it.
    const [rw, rh] = layout.ratio.split(":").map(Number);
    const n = gridPiece.scene.images?.length ?? MIN_GRID;
    const cells = gridCells(n, gridPiece.scene.gridGap ?? 0.02, rw / rh);
    const cols = n <= 4 ? 2 : 3;
    const ns = nameStyle(ctx, 0.085, 0.085, true);
    const at = r4(gridPiece.start + beat);
    if (cells[cols] && gridEnd - at >= 0.9) {
      // The price under the name on the same crossing: a chip top-right lay on the bottle of that cell.
      const taken = chips.filter((t) => t.start >= gridPiece.start - 1e-6 && t.end <= gridEnd + 1e-6);
      for (const t of taken) chips.splice(chips.indexOf(t), 1);
      const yMid = r4((cells[0].y + cells[0].h + cells[cols].y) / 2);
      const xMid = r4(cells[0].x + cells[0].w + (cells[1].x - cells[0].x - cells[0].w) / 2);
      const plate = styledText(ns.text, at, gridEnd, yMid, {
        font: ns.font,
        tracking: ns.tracking,
        size: fitLine(ns.text, ns.font, ns.tracking, true, Math.max(SIZE_FLOOR, r4(0.085 * layout.text)), SIZE_FLOOR),
        animation: "pop",
        fill: pal.accent,
        color: pal.onAccent,
        x: xMid,
      });
      if (taken.length && hero) {
        const num = numberFace(fam, s4 && !layout.box);
        const tag = styledText(hero, at, gridEnd, 0, {
          font: num.font,
          tracking: num.tracking,
          size: fitLine(hero, num.font, num.tracking, true, Math.max(SIZE_FLOOR, r4(0.07 * layout.text)), SIZE_FLOOR),
          animation: "pop",
          fill: pal.ink,
          color: pal.cream,
          x: xMid,
        });
        const ph = boxOf(plate, layout).h, th = boxOf(tag, layout).h;
        // The pair is centred on the crossing.
        plate.y = r4(yMid - th / 2);
        tag.y = r4(plate.y + ph / 2 + th / 2 - 0.004);
        device.push(plate, tag);
      } else device.push(plate);
    }
  }
  const late: ProductText[] = [];
  const splitPiece = pieces.find((p) => p.scene.mode === "split" && (p.scene.dividerTo ?? 1) >= 0.999);
  if (splitPiece) {
    // kaydirma: no claim, two numbers. The divider comes to the middle in 0.8 s and rests there: both
    // looks side by side (a sweep across the whole frame was a wipe, parked at the edge with half a
    // handle). "01" on the first picture (right), "02" on the second (left) once the line has passed
    // x 0.40, and on over its full-frame shot.
    const sc = splitPiece.scene;
    if (splitPiece.end - splitPiece.start >= 1.2) Object.assign(sc, { dividerAt: 0, dividerDuration: 0.8, dividerTo: 0.5 });
    const to = sc.dividerTo ?? 1;
    const when = (x: number) =>
      x >= to - 1e-6 ? splitPiece.end : r4(splitPiece.start + (sc.dividerAt ?? 0.6) + (sc.dividerDuration ?? 1.2) * sweepShare(x / to));
    const next = pieces.find((p) => Math.abs(p.start - splitPiece.end) < 1e-6);
    const holds = next && !next.fixed && next.scene.mode === "photo" && next.scene.image === sc.images?.[1];
    const pill = (text: string, x: number, start: number, end: number): ProductText =>
      styledText(text, start, end, layout.box ? layout.y(0.71) : 0.71, {
        font: numberFace(fam, s4 && !layout.box).font,
        tracking: numberFace(fam, s4 && !layout.box).tracking,
        size: Math.max(SIZE_FLOOR, r4(0.05 * layout.text)),
        animation: start <= splitPiece.start + 1e-6 ? "cut" : "pop",
        fill: pal.ink,
        color: pal.cream,
        x,
      });
    // With four pictures or more the second one's full-frame slot is a second pair: two more looks.
    const pics = [...new Set([...photos, ...ai.filter((u): u is string => !!u)])];
    const pair = holds && pics.length >= 4 && next.end - next.start >= 1.2 - 1e-6;
    if (pair && next) next.scene = { ...sc, start: next.start, keys: next.scene.keys, image: pics[2], images: [pics[2], pics[3]] };
    device.push(pill("01", 0.76, splitPiece.start, when(0.6)), pill("02", 0.24, when(0.4), holds && !pair ? next.end : splitPiece.end));
    // (the second pair's numbers come after the offer in the ladder: they never cost the saving its place)
    if (pair && next) late.push(pill("03", 0.76, next.start, next.end), pill("04", 0.24, r4(next.start + 0.64), next.end));
  }
  if (card && cut.insetLabel === "real") {
    // kanit: the proof card says what it is.
    const text = upperFor(input.labels?.real ?? "Gerçek foto", lang).slice(0, LIMITS.maxTextLength);
    const t = styledText(text, card.start, card.end, r4(card.y + card.h / 2 + 0.028 * tall), {
      font: LABEL_FACE,
      tracking: 0.04,
      size: fitLine(text, LABEL_FACE, 0.04, true, Math.max(SIZE_FLOOR, r4(0.04 * layout.text)), SIZE_FLOOR),
      animation: "pop",
      fill: pal.cream,
      color: pal.ink,
    });
    const x = insideX(ctx, t, card.x);
    if (x !== 0.5) t.x = x;
    device.push(t);
  }

  // A dry run of the ladder: an old price or a saving that finds no place under the binary's text cap
  // must not take room in the layout either (the cut's own texts come last, so they do not change this).
  const dryPrice = hero ? priceTexts(ctx, priceAt) : null;
  const dryCard = endCardLayout(cardCtx, endAtCard);
  // A cut whose price scene comes late (13: karusel, yorum, kanit, renk, kaydirma) shows its price as
  // a chip before it: the price is on screen before 45 % of the film (4, rule 3), so that chip takes
  // the sixth place, before the old price and before a kicker.
  const early = chips.find((t) => t.start < 0.45 * duration);
  if (early && landing >= 0.45 * duration) chips.unshift(...chips.splice(chips.indexOf(early), 1));
  const own1 = early && landing >= 0.45 * duration ? { chipLead: true } : {};
  const dry = ladder(
    { hook, price: dryPrice, end: dryCard, chips, own: [], device, duration, endAt: e0, oldFirst: !!cut.strike, ...own1 },
    cap,
  );
  const shown = (t: ProductText | null | undefined) => !!t && dry.includes(t);
  const priceCtx = { ...ctx, oldPrice: shown(dryPrice?.old) ? ctx.oldPrice : "", saving: shown(dryPrice?.saving) ? ctx.saving : "" };

  // The "split" price form (CutLook.priceForm): the ground's lower part from 0.56 H in a second colour that carries the product (December panels only).
  const panelUnder = priceGround && look.priceForm === "split" && ctx.l2?.shapes && ctx.l2.timing ? [pal.accent, pal.tone, pal.deep, pal.light].find((g) => carries(g, pal) && contrast(g, priceGround) >= 1.3) : undefined;
  const priceBg = (g: string) => (panelUnder ? { ...flatGround(g), bottom: panelUnder, panel: r4(layout.box ? layout.y(0.56) : 0.56) } : flatGround(g));
  // Price scene (F3).
  let priceParts: ReturnType<typeof priceTexts> | null = null;
  if (hero) {
    const ground = priceGround;
    priceParts = priceTexts(priceCtx, priceAt);
    if (cutoutUri && ground) {
      // karusel: a second price pose as a new scene half way (another ground, the product on the other side).
      const beat = !!cutLook(cut.id).priceBeat && p1 - p0 > 2.2;
      const pm = beat ? r4(p0 + 0.5 * (p1 - p0)) : p1;
      replace(
        p0,
        p1,
        priceScene(ctx, {
          start: p0,
          end: pm,
          landing,
          image: cutoutUri,
          ground: priceBg(ground),
          top: priceParts.bottom,
          join: look.joinPrice,
          high,
        }),
      );
      if (beat) {
        const ink = priceParts.hero.color ?? pal.cream;
        const other = [pal.deep, pal.tone, pal.ink, pal.accent]
          .filter((g) => g !== ground && carries(g, pal) && contrast(ink, g) >= 4.5 && (!priceParts?.old || contrast(priceParts.old.color ?? ink, g) >= 3))
          .sort((a, b) => contrast(b, ground) - contrast(a, ground))[0];
        const first = pieces.find((q) => q.fixed && Math.abs(q.start - p0) < 1e-6);
        if (other && first) {
          first.end = pm;
          pieces.push({
            start: pm,
            end: p1,
            scene: priceBeatScene(ctx, { start: pm, end: p1, image: cutoutUri, ground: flatGround(other), top: priceParts.bottom, high }),
            fixed: true,
          });
          pieces.sort((x, y) => x.start - y.start);
        } else if (first) {
          // (no second ground that holds the type: the one scene, as before)
          pieces.splice(pieces.indexOf(first), 1, { ...first, end: p1, scene: priceScene(ctx, { start: p0, end: p1, landing, image: cutoutUri, ground: priceBg(ground), top: priceParts.bottom, join: look.joinPrice, high, again: true }) });
        }
      }
    }     else {
      // Frame kit (11): the shot's own picture, darkened, under the pills.
      const image = pieces.find((p) => p.start <= p0 + 1e-6 && p0 < p.end)?.scene.image ?? photos[0];
      replace(p0, p1, {
        start: p0,
        image,
        mode: "photo",
        keys: [key(0, [layout.zoom, 0.5, 0.5]), key(p1 - p0, [r4(layout.zoom * 1.06), 0.5, 0.5])],
        transition: { ...CUT },
        shade: 0.55,
      });
    }
  }

  // End card (F4, 8).
  const endCard = endCardLayout({ ...cardCtx, oldPrice: shown(dryCard.old) ? ctx.oldPrice : "" }, endAtCard);
  const before = pieces.filter((p) => p.end <= e0 + 1e-6).pop();
  if (cutoutUri && endGround)
    replace(
      e0,
      duration,
      endCardScene({
        start: e0,
        image: cutoutUri,
        ground: fam === "quiet" && !look.endGround ? poolGround(pal) : flatGround(endGround),
        box: endCard.box,
        // A match cut out of the price scene: only the ground and the type change.
        from: before && before.scene.mode === "cutout" && before.scene.image === cutoutUri && before.end > e0 - 1e-6
          ? poseAt(before.scene.keys, before.end - before.start)
          : null,
        join: look.joinEnd,
        until: r4(duration - e0),
        // (side by side the product may be as tall as its box: its sharpness and its column cap it)
        ...(endCard.box.fill
          ? { cap: scaleCap(input.sizes?.cutout, frame, endCard.box.wide ?? 0.42, 0.7), aspect: geo?.aspect ?? 1, frame: frame.width / frame.height }
          : ctx.heroCap
            ? { cap: ctx.heroCap }
            : {}),
      }),
    );
  else
    replace(e0, duration, {
      start: e0,
      image: photos[0],
      mode: "photo",
      keys: [key(0, [layout.zoom, 0.5, 0.5]), key(duration - e0, [layout.zoom, 0.5, 0.5])],
      transition: look.joinEnd === "flash" ? { ...FLASH } : { ...CUT },
      shade: 0.45,
    });
  pieces[0].scene.transition = { ...CUT };

  // F5-F7 (12): a seller photo plays no closer than it stays sharp; two framings of one picture join
  // with a hard cut and a real change of scale, or are one shot; a picture is full frame twice at
  // most: its third turn is the cut-out on the next ground.
  const sizeOf = new Map(input.photos.map((u, i) => [u, input.sizes?.photos[i] ?? null] as const));
  const full = (sc: ProductScene) => sc.mode === "photo" || sc.mode === "depth";
  const groundOf = (p: Piece | undefined) => (p && p.scene.mode === "cutout" ? p.scene.background?.top : undefined);
  const seen = new Map<string, number>();
  const laid: Piece[] = [];
  let poses = 0;
  for (const [i, p] of pieces.entries()) {
    const sc = p.scene, prev = laid.at(-1);
    if (!full(sc)) {
      laid.push(p);
      continue;
    }
    const times = (seen.get(sc.image) ?? 0) + 1;
    if (p.fixed) {
      seen.set(sc.image, times);
      laid.push(p);
      continue;
    }
    const zF = input.sizes && sizeOf.has(sc.image) ? photoZoom(sizeOf.get(sc.image), frame) : null;
    if (cutoutUri && geo && (times > 2 || (zF !== null && zF < 1))) {
      const roles = ["light", "darkest", "light2", "dark"] as const;
      const beside = [groundOf(prev), groundOf(pieces[i + 1])];
      const grounds = roles.map((_, k) => groundFor(roles[(poses + k) % roles.length], pal, beside[0], chipReads));
      const ground = grounds.find((g) => !beside.includes(g)) ?? grounds[0];
      laid.push({ start: p.start, end: p.end, fixed: true, scene: poseScene(ctx, geo, { start: p.start, end: p.end, image: cutoutUri, ground, pose: poses++ }) });
      continue;
    }
    if (zF !== null && sc.mode === "photo") sc.keys = fitZoom(sc.keys, Math.max(1, zF));
    // The feed shapes crop a 9:16 picture's top and bottom already: with the cut's punch-in on top the
    // product lost its cap. There a picture plays no closer than 1.05 of the shape's own zoom, its
    // point pulled halfway to the middle.
    if (layout.box && sc.mode === "photo") {
      const f = Math.min(1, (layout.zoom * 1.05) / Math.max(...sc.keys.map((k) => k.scale)));
      if (f < 1) sc.keys = sc.keys.map((k) => ({ ...k, scale: r4(Math.max(1, k.scale * f)), x: r4(0.5 + (k.x - 0.5) / 2), y: r4(0.5 + (k.y - 0.5) / 2) }));
    }
    if (prev && !prev.fixed && full(prev.scene) && prev.scene.image === sc.image) {
      const a = prev.scene.keys[prev.scene.keys.length - 1].scale, b = sc.keys[0].scale;
      const apart = sc.mode === "photo" && prev.scene.mode === "photo" ? Math.max(a, b) / Math.min(a, b) : 1.6;
      if (apart < 1.6 - 1e-6) {
        // Not a new shot: the one before holds on (its move stretched over both).
        const f = (p.end - prev.start) / (prev.end - prev.start);
        prev.scene.keys = prev.scene.keys.map((k) => ({ ...k, t: r4(k.t * f) }));
        prev.end = p.end;
        continue;
      }
      sc.transition = { ...CUT };
    }
    seen.set(sc.image, times);
    laid.push(p);
  }
  pieces = laid;
  const built = pieces.map((p) => p.scene);

  // The cut's own texts: a price pill per grid cell, the strobe letters, the seller's lines.
  const own: ProductText[] = [...late];
  const gridScene = gridPiece?.scene;
  if (perCell && cut.cellPrices && gridScene) {
    const cp = cut.cellPrices,
      [rw, rh] = layout.ratio.split(":").map(Number);
    const cells = gridCells(
      gridScene.images?.length ?? MIN_GRID,
      gridScene.gridGap ?? 0.02,
      rw / rh,
    );
    const seenCell = new Set<string>();
    cells.slice(0, prices.length).forEach((cell, i) => {
      // A repeated photo carries one price only.
      const img = gridScene.images?.[i] ?? "";
      if (seenCell.has(img)) return;
      seenCell.add(img);
      own.push({
        text: prices[i],
        start: r4(gridScene.start + (gridScene.gridStagger ?? 0) * i + 0.35),
        // The pills leave with their collage.
        end: gridEnd,
        // Below 0.8 sits under the platform's caption and buttons: that row's pill goes to the cell top.
        y: r4(cell.y + cell.h - 0.045 > 0.8 ? cell.y + 0.045 : cell.y + cell.h - 0.045),
        x: r4(cell.x + cell.w / 2),
        size: Math.max(cp.size, 0.04),
        weight: "heavy",
        color: cp.color,
        fill: cp.fill,
        animation: "fade",
        exit: "cut",
        font: cp.font,
        tracking: 0,
      });
    });
  }
  // (doruk's 1-frame giant letters are gone: single letters cropped by the frame's edge read as a render glitch)
  if (s4) {
    // A seller line on each shot whose picture leaves a band free (F2), in order, while lines last.
    const lines = cleanLines(input.lines);
    let k = 0;
    for (const p of pieces)
      if (p.zone && !p.fixed && full(p.scene) && p.end - p.start >= 0.7 && k < lines.length)
        own.push(captionPlate(ctx, lines[k++], p.start, p.end, p.zone, null));
  }
  const texts = ladder(
    {
      hook,
      price: priceParts,
      end: endCard,
      chips,
      own,
      device,
      duration,
      endAt: e0,
      oldFirst: !!cut.strike,
      ...own1,
    },
    // The reserved places (a Sezon hook, dressSpec) stay free.
    cap,
  );

  // December shapes (16, S2): the band under Retail's price, Social's seal, the block of the end card;
  // each stays only with the text it carries.
  const shapes: ProductShape[] = [];
  if (priceParts?.band && texts.includes(priceParts.hero)) shapes.push({ ...priceParts.band, start: priceParts.hero.start, end: priceParts.hero.end });
  if (priceParts?.saving && texts.includes(priceParts.saving)) shapes.push(...(priceParts.shapes ?? []));
  if (endCard.price && texts.includes(endCard.price)) shapes.push(...(endCard.shapes ?? []));
  const stage = (a: number, b: number) => built.some((s) => s.mode === "cutout" && s.start >= a - 1e-6 && s.start < b);
  // Light sweeps (9.5): the hook, Quiet's price scene, the end card.
  const sweeps = [
    ...(hookMode === "stage" ? [{ start: 0.3, duration: 0.9 }] : []),
    ...(hero && cutoutUri && fam === "quiet" && p0 + 2.5 * beat < p1 - 0.9 ? [{ start: r4(p0 + 2.5 * beat), duration: 0.9 }] : []),
    ...(cutoutUri ? [{ start: r4(e0 + 0.3), duration: 0.7 }] : []),
  ];
  // A tinted burn would repaint a designed ground: leaks stay on the photo shots.
  const windows = pieces.filter((p) => p.scene.mode === "cutout").map((p) => [p.start, p.end] as const);
  // (the tinted wash of the strobe cut, doruk's red peak, went with its letters: it turned the product pink)
  const leaks = (cut.leaks ?? []).filter((l) => !(cut.strobe && l.color) && windows.every(([a, b]) => l.end <= a + 1e-6 || l.start >= b - 1e-6));

  const hasStage = stage(0, duration);
  return finishSpec(input, cut, layout, {
    scenes: built,
    lit: hasStage,
    calm: pieces.filter((p) => p.zone).map((p) => p.scene.start),
    texts: look2Texts(ctx, texts, false),
    // The hit as the price stamps onto its ground (16, S4).
    ...(ctx.l2?.shake && priceParts?.hero.animation === "stamp" && landing > 0.05 ? { shakes: [{ t: r4(landing + 0.133), amount: 0.015 }] } : {}),
    sweeps,
    leaks,
    ...(shapes.length ? { shapes } : {}),
    insets: card && cut.inset
      ? [{ uri: input.photos[0], ...cut.inset, start: card.start, end: card.end, x: card.x, y: card.y, width: card.width }]
      : [],
    // The cut-out stands on its ground: a soft contact shadow, no cast one.
    shadow: hasStage,
    // The grade is drawn over the designed grounds too (3.2 rule 6): with stage scenes in the film
    // the cut keeps the direction of its grade at 40 % and lifts no blacks, so a dark ground stays dark
    // and an accent true.
    grade: {
      ...(hasStage
        ? {
            warmth: r4(cut.grade.warmth * 0.4),
            saturation: r4(cut.grade.saturation * 0.4),
            contrast: r4(Math.max(0, cut.grade.contrast) * 0.4),
            fade: 0,
          }
        : cut.grade),
      blackPoint: 0.8,
      match: 0.7,
      sharpen: 0.7,
    },
    look: cut.look,
  });
}

/**
 * A one-photo film (LOOK-V2 10, 11): the cut-out through the cut's stage film, or the frame kit
 * when the cut-out cannot carry it. The cut's tempo, length and music stay; its shot list is not used.
 */
function stageSpec(input: EditorialInput, cut: EditorialCut, route: "stage" | "kit" | "lead"): ProductVideoSpec {
  const layout = ratioLayout(input.ratio);
  const { ctx, look, hero, l2 } = lookContext(input, cut, layout);
  const duration = cutDuration(cut),
    e0 = endAt(cut);
  const frame = frameSize(layout.ratio, input.quality);
  const own = Math.max(1, Math.min(input.photos.length, input.independent ?? input.photos.length));
  // The photo beat shows a second picture when there is one (a second seller photo, else an AI shot).
  const second = own >= 2 ? 1 : -1;
  const photo = second > 0 ? input.photos[second] : (input.ai.find(Boolean) ?? input.photos[0]);
  const at = {
    cutId: cut.id,
    bpm: cut.bpm,
    duration,
    endAt: e0,
    photo,
    photoSize: photo === input.photos[0] ? (input.sizes?.photos[0] ?? null) : second > 0 ? (input.sizes?.photos[second] ?? null) : null,
    frame,
    cap: Math.min(LIMITS.maxTexts, textCap()) - (input.reserve ?? 0),
    oldFirst: !!cut.strike,
    own: [],
    joinEnd: look.joinEnd,
    lines: cleanLines(input.lines),
  };
  const cutout = input.cutouts.find(Boolean);
  const cutoutSize = input.sizes?.cutout ?? null;
  const geo = stageGeo({ cutoutSize, frame });
  if (route === "lead") {
    // The cut-out cannot stand on a ground: the photo leads, big (photo-first.ts). A tight crop of it plays
    // as a second picture when its size is known and it is sharp enough for the frame.
    const sources = [{ uri: input.photos[0], size: input.sizes?.photos[0] ?? null }];
    if (own === 1 && input.photos[1] && input.sizes?.photos[1]) sources.push({ uri: input.photos[1], size: input.sizes.photos[1], ...(input.sizes.photos[1].box ? { box: input.sizes.photos[1].box } : {}) });
    const subject = cutoutSize && cutoutSize.x !== undefined && cutoutSize.y !== undefined ? { x: cutoutSize.x, y: cutoutSize.y } : undefined;
    const p0 = sources[0].size;
    const extent = cutoutSize && p0 && p0.width > 0 && p0.height > 0 ? { w: Math.min(1, cutoutSize.width / p0.width), h: Math.min(1, cutoutSize.height / p0.height) } : undefined;
    const lead = buildPhotoFilm(
      { ...ctx, ...(l2 ? { l2 } : {}) },
      { duration, bpm: cut.bpm, endAt: at.endAt, frame, cap: at.cap, sources, ...(subject ? { subject } : {}), ...(extent ? { extent } : {}), ...(at.lines.length ? { lines: at.lines } : {}) },
    );
    return finishSpec(input, cut, layout, {
      ...lead,
      leaks: [],
      shadow: true,
      grade: { warmth: 0, saturation: 0, contrast: 0.04, fade: 0, blackPoint: 0, match: 0, sharpen: 0.7 },
      look: { grain: 0, vignette: 0 },
    });
  }
  if (route === "kit" || !cutout || !geo) {
    // The frame kit (11): no cut-out can stand on a ground, so the photo itself does, as a card. It
    // plays the cut's stage film: the name, the price and the end card stand on the ground beside the
    // card, never on the picture (plates over the photo landed on the product, and the dim behind
    // them greyed it), and the photo beat shows it full frame, clean.
    const card = input.photos[0],
      cardSize = input.sizes?.photos[0] ?? null;
    const kitGeo = stageGeo({ cutoutSize: cardSize, frame }) ?? (stageGeo({ cutoutSize: null, frame }) as Geo);
    const kit = buildStageFilm(
      { ...ctx, price: hero, heroCap: kitGeo.hero, ...(l2 ? { l2 } : {}) },
      { ...at, photo: input.photos[0], photoSize: input.sizes?.photos[0] ?? null, cutout: card, cutoutSize: cardSize },
      kitGeo,
    );
    return finishSpec(input, cut, layout, {
      ...kit,
      flat: true,
      leaks: [],
      shadow: true,
      grade: { warmth: 0, saturation: 0, contrast: 0.04, fade: 0, blackPoint: 0, match: 0, sharpen: 0.7 },
      look: { grain: 0, vignette: 0 },
    });
  }
  const film = buildStageFilm({ ...ctx, heroCap: geo.hero, ...(l2 ? { l2 } : {}) }, { ...at, cutout, cutoutSize }, geo);
  // LOOK V2 "photo3d": a trusted cut-out may turn one of its scenes into the 3D shot.
  const own3 = input.cutouts.indexOf(cutout);
  const stage3d =
    film.codes && own3 >= 0 && own3 < own && cutoutTrusted(cutoutSize, input.sizes?.photos[own3])
      ? { codes: film.codes, geo, photo: input.photos[own3], cutout, cutoutPx: cutoutSize, photoPx: input.sizes?.photos[own3] ?? null, pal: ctx.pal, logo: ctx.logo }
      : undefined;
  return finishSpec(input, cut, layout, {
    ...film,
    ...(stage3d ? { stage3d } : {}),
    lit: true,
    // Round A: the warm burn on Quiet's films, and a background that lags the punches (1.2.0 fields both).
    leaks: stageLeaks(cutLook(cut.id).family, film.scenes, film.codes, duration),
    parallax: 0.5,
    shadow: true,
    // Neutral: the grade is drawn over the grounds and would shift the product's own colours (3.2 rule 6).
    grade: { warmth: 0, saturation: 0, contrast: 0.04, fade: 0, blackPoint: 0, match: 0, sharpen: 0.7 },
    look: { grain: 0, vignette: 0 },
  });
}

/** The video spec around built scenes and texts (shared by the photo-led and the one-photo films). */
function finishSpec(
  input: EditorialInput,
  cut: EditorialCut,
  layout: ReturnType<typeof ratioLayout>,
  film: {
    scenes: ProductScene[];
    /** Scene starts whose picture leaves a band free for a text: a smaller dolly. */
    calm?: number[];
    /** A cut-out stands on a designed ground in the film (not the frame kit or the photo-led film): it gets the stage light. */
    lit?: boolean;
    /** No 3D shot in this film (look2 "photo3d"): no cut-out stands (the frame kit). */
    flat?: boolean;
    /** A stage film of a trusted cut-out: one of its cut-out scenes may play the shot (camera.ts shootStage3d). */
    stage3d?: Omit<Parameters<typeof shootStage3d>[3], "layout" | "shift" | "calm">;
    texts: ProductText[];
    sweeps: { start: number; duration: number }[];
    leaks: LightLeak[];
    insets: InsetCard[];
    shapes?: ProductShape[];
    shakes?: ProductShake[];
    shadow: boolean;
    grade: ProductGrade;
    look: { grain: number; vignette: number };
    /** look.parallax (default 0): the background zooms less than the product on a camera cut. */
    parallax?: number;
  },
): ProductVideoSpec {
  // The photo scenes play as depth scenes: a dolly or a truck with parallax instead of a flat push.
  const sizes = new Map(input.photos.map((u, i) => [u, input.sizes?.photos[i] ?? null] as const));
  const sharpFrame = frameSize(layout.ratio, input.quality);
  const shift = [...cut.id].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 4;
  const duration = cutDuration(cut);
  const depthed = depthify(film.scenes, layout, { sharp: (u) => photoZoom(sizes.get(u), sharpFrame), calm: new Set(film.calm), shift });
  // look2 "photo3d": one depth scene of a photo with a cut-out plays as a 3D shot (off = the scenes as before).
  const own3d = Math.max(1, Math.min(input.photos.length, input.independent ?? input.photos.length));
  const at3d = (u: string) => input.photos.slice(0, own3d).indexOf(u);
  // (photo-first films of an untrusted cut-out play it too: the native shot locates the cut-out in the photo, repairs its mask and falls back to the depth scene)
  let built = look2("photo3d") && !film.flat
    ? shoot3d(depthed, {
        duration,
        ratio: layout.ratio,
        frameWidth: sharpFrame.width,
        shift,
        calm: new Set(film.calm),
        cutoutOf: (u) => (at3d(u) >= 0 ? input.cutouts[at3d(u)] : null),
        boxOf: (u) => input.sizes?.photos[at3d(u)]?.box,
        sizeOf: (u) => input.sizes?.photos[at3d(u)],
        texts: film.texts,
        layout,
        aspect: input.sizes?.cutout && input.sizes.cutout.height > 0 ? input.sizes.cutout.width / input.sizes.cutout.height : 1,
      })
    : depthed;
  let texts = film.texts;
  let sweeps = film.sweeps;
  let shapes = film.shapes;
  if (look2("photo3d") && film.stage3d && !built.some((sc) => sc.shot3d)) {
    // no depth scene qualified: a run of scenes of the trusted stage film (its photo beat, if it can) turns into the shot
    const turned = shootStage3d(built, texts, film.shapes ?? [], { ...film.stage3d, layout, shift, calm: new Set(film.calm) });
    if (turned) {
      built = turned.scenes;
      texts = turned.texts;
      if (shapes) shapes = turned.shapes;
      // (a light sweep is a cut-out effect: none starts in the shot)
      const from = built[turned.index].start;
      const end = built[turned.index + 1].start;
      sweeps = sweeps.filter((w) => w.start < from - 1e-6 || w.start >= end - 1e-6);
    }
  }
  const light = film.lit ? stageLight(cutLook(cut.id).family, built, sweeps, duration, !!input.stands) : null;
  const baseSpec = buildSpec({
    template: "campaign",
    palette: input.palette,
    product: built[0].image,
    headline: input.name.trim().slice(0, LIMITS.maxTextLength) || " ",
    price: "",
    badge: "",
    cta: "",
    quality: input.quality,
    watermark: false,
    music: null,
    ratio: layout.ratio,
  });
  const rest = baseSpec.keys[baseSpec.keys.length - 1];
  const hold = (t: number): ProductKey => ({ ...rest, t, ease: "linear" });
  // The renderer keeps a text, a shape or a card while t <= end and starts a scene at start <= t: one
  // that ends on a scene's start (a frame time) would be drawn on that scene's first frame, the old
  // title over the new picture. It ends half a frame earlier. (A fading exit has reached zero by then.)
  const starts = built.slice(1).map((sc) => sc.start);
  const early = <T extends { end: number }>(t: T): T => (starts.some((at) => Math.abs(at - t.end) < 1e-6) ? { ...t, end: r4(t.end - 1 / 60) } : t);
  const hard = (t: ProductText) => (t.exit || t.animation) === "cut";

  return {
    product: built[0].image,
    quality: baseSpec.quality,
    duration,
    fps: 30,
    bitrate: baseSpec.bitrate,
    background: baseSpec.background,
    camera: { zoomFrom: 1, zoomTo: 1 },
    keys: [hold(0), hold(duration)],
    shadow: film.shadow ? true : baseSpec.shadow,
    ...(film.shadow ? { shadowStyle: "contact" as const } : {}),
    reflection: !!light,
    sweeps: light ? light.sweeps : sweeps,
    sparkles: null,
    texts: texts.map((t) => (hard(t) ? early(t) : t)),
    watermark: input.watermark === true,
    music: input.music ?? null,
    relief: light ? light.relief : 0,
    ratio: layout.ratio,
    shots: [],
    scenes: built,
    look: {
      ...(baseSpec.look ?? { sceneBlur: 0, parallax: 0, harmonize: 0 }),
      grain: film.look.grain,
      vignette: film.look.vignette,
      // A strong ground must not tint the product; a still end card needs a still backdrop.
      harmonize: 0.12,
      parallax: film.parallax ?? 0,
      ...(light ? { reflectionStrength: light.reflectionStrength } : {}),
    },
    grade: film.grade,
    ...(film.leaks.length ? { leaks: film.leaks.map((l) => ({ ...l })) } : {}),
    ...(film.insets.length ? { insets: film.insets.map(early) } : {}),
    ...(shapes?.length ? { shapes: shapes.map(early) } : {}),
    ...(film.shakes?.length ? { shakes: film.shakes } : {}),
  };
}
