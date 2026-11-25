/**
 * LOOK V2 (docs/look-v2/LOOK-V2.md): the shared colour, type, price and ladder system of the
 * editorial cuts. Pure. Section numbers in the comments are that document's.
 *
 * One palette per film from the product's own colours (3), three film characters (2), a hook
 * that is a finished poster on frame 0, the price as the peak (7), a message ladder that fits
 * the binary's text cap (6) and a still end card (8, in end-card.ts).
 */
import {
  paletteById,
  ratioHeight,
  textHeight,
  textLines,
  textWidth as boxWidth,
  upperFor,
  type FontStyle,
  type PaletteId,
  type ProductBackground,
  type ProductKey,
  type ProductScene,
  type ProductShape,
  type ProductText,
  type TextAnimation,
} from "../product-templates.ts";
import type { Lang } from "../i18n/lang.ts";
import { BRAND_LOGO } from "../native-gate.ts";
import {
  estimateLines,
  luminance,
  mixHex,
  textHalfHeight,
  textWidth as looseWidth,
  tones,
  type RatioLayout,
} from "./build.ts";

const r4 = (n: number) => Math.round(n * 10000) / 10000;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// MARK: Colour (3)

/** The seven tokens of a film (3.1). `mid` is the product's own colour: never a ground. */
export type Pal = {
  ink: string;
  deep: string;
  mid: string;
  light: string;
  cream: string;
  tone: string;
  accent: string;
  onAccent: string;
  /** The grounds must keep 1.6:1 off `mid` (a palette measured from the product). */
  own: boolean;
};

/** Six raw colours of a cut-out: luma bands 0-5, 5-25, 40-60, 75-95, 95-100 % and the saturated cluster. */
export type RawBands = readonly [string, string, string, string, string, string];

type RGB = [number, number, number];
const rgbOf = (hex: string): RGB => [0, 1, 2].map((i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)) as RGB;
const hexOf = (c: RGB) =>
  "#" + c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("").toUpperCase();
const mixRgb = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as RGB;

/** [h, s, l], each 0...1. */
function hsl([r, g, b]: RGB): RGB {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l <= 0.5 ? d / (max + min) : d / (2 - max - min);
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [h / 6, s, l];
}
function rgb(h: number, s: number, l: number): RGB {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l <= 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => {
    t = ((t % 1) + 1) % 1;
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
  };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}
const lumRgb = (c: RGB) => luminance(hexOf(c));

/** WCAG contrast of two #RRGGBB colours (1...21). */
export function contrast(a: string, b: string): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
const cr = (a: RGB, b: RGB) => contrast(hexOf(a), hexOf(b));

/** Whichever of ink, cream and white reads best on `fill`. */
const bestOn = (fill: string, ink: string, cream: string) =>
  [ink, cream, "#FFFFFF"].reduce((best, c) => (contrast(c, fill) > contrast(best, fill) ? c : best));

/** The palette of a cut-out from its six raw colours (3.1; the tool is docs/look-v2/tools/palette_bands.py). */
export function palFromBands(raw: RawBands): Pal {
  const [b0, b1, b2, b3, b4, sat] = raw.map(rgbOf);
  const W: RGB = [255, 255, 255];
  let [h, s, l] = hsl(b0);
  const ink = rgb(h, Math.min(s, 0.8), Math.min(l, 0.09));
  [h, s, l] = hsl(b1);
  const deep = rgb(h, Math.min(s, 0.8), clamp(l, 0.12, 0.2));
  [h, s, l] = hsl(mixRgb(b4, W, 0.7));
  const cream = rgb(h, Math.min(s, 0.35), Math.max(l, 0.93));
  [h, s, l] = hsl(sat);
  const neutral = s < 0.25;
  const best = (c: RGB) => [ink, cream, W].reduce((a, t) => (cr(t, c) > cr(a, c) ? t : a));
  let accent = cream, on = ink;
  if (!neutral) {
    accent = rgb(h, Math.max(s, 0.8), clamp(l, 0.45, 0.7));
    on = best(accent);
    // Lightness moves until the text on it reaches 4.5:1.
    for (let i = 0; i < 20 && cr(on, accent) < 4.5; i++) {
      const [ah, as, al] = hsl(accent);
      accent = rgb(ah, as, clamp(al + (lumRgb(on) < 0.2 ? 0.02 : -0.02), 0.2, 0.8));
      on = best(accent);
    }
  }
  [h, s, l] = hsl(b3);
  let light = rgb(h, s, clamp(l, 0.55, 0.72));
  if (cr(light, b2) < 1.6) light = mixRgb(cream, neutral ? deep : accent, neutral ? 0.18 : 0.25);
  return {
    ink: hexOf(ink),
    deep: hexOf(deep),
    mid: hexOf(b2),
    light: hexOf(light),
    cream: hexOf(cream),
    tone: hexOf(mixRgb(deep, b2, 0.4)),
    accent: hexOf(accent),
    onAccent: hexOf(on),
    own: true,
  };
}

/** A user photo before the December build: the picked palette's colours in the same seven roles (3.1). */
export function palFromPalette(id: PaletteId, brandAccent?: string | null): Pal {
  const p = paletteById(id), { paper, night } = tones(p);
  const pal: Pal = {
    ink: mixHex(night, "#000000", 0.35),
    deep: night,
    mid: p.accent,
    light: mixHex(paper, p.accent, 0.25),
    cream: paper,
    tone: mixHex(night, p.accent, 0.4),
    accent: p.accent,
    onAccent: p.onAccent,
    own: false,
  };
  return withAccent(pal, brandAccent);
}

/** The brand kit's accent in place of the palette's (`onAccent` recomputed). */
export function withAccent(pal: Pal, accent?: string | null): Pal {
  if (!accent || !/^#[0-9a-f]{6}$/i.test(accent)) return pal;
  const a = accent.toUpperCase();
  return { ...pal, accent: a, onAccent: bestOn(a, pal.ink, pal.cream) };
}

export type GroundRole = "light" | "light2" | "dark" | "darkest" | "accent" | "tone";
const ROLE_ORDER: Record<GroundRole, (keyof Pal)[]> = {
  light: ["cream", "light", "tone"],
  light2: ["light", "cream", "tone"],
  dark: ["deep", "ink"],
  darkest: ["ink", "deep"],
  accent: ["accent", "light", "tone"],
  // Quiet's turn: the mid-dark of the product where light type still reads on it.
  tone: ["tone", "ink", "deep"],
};
/** A ground carries the product only at 1.6:1 or more against the product's own colour (3.2 rule 1). */
const carriesLoose = (ground: string, pal: Pal): boolean => !pal.own || contrast(ground, pal.mid) >= 1.6;
/** HSL chroma (0...1): how much colour a tone really shows (a near-white or near-black one shows none). */
const chroma = ([, s, l]: RGB) => s * (1 - Math.abs(2 * l - 1));
/**
 * The same rule with the hue guard: a coloured ground in the product's own hue (within 25 degrees:
 * a red shoe on dark red, a tan bag on terracotta) parts from it only by its highlights, so it needs
 * 2.5:1. Near-black and near-white tones of that hue show no colour and pass at 1.6:1.
 */
export const carries = (ground: string, pal: Pal): boolean => {
  if (!carriesLoose(ground, pal)) return false;
  if (!pal.own || contrast(ground, pal.mid) >= 2.5) return true;
  const g = hsl(rgbOf(ground)), m = hsl(rgbOf(pal.mid));
  const d = Math.abs(g[0] - m[0]);
  return !(chroma(g) >= 0.2 && chroma(m) >= 0.2 && Math.min(d, 1 - d) < 25 / 360);
};

/**
 * The colour of a ground role: the first of its candidates that carries the product and is not
 * `avoid` (the neighbouring scene's ground, 3.2 rule 3); the first candidate when none does.
 */
export function groundFor(role: GroundRole, pal: Pal, avoid?: string, ok?: (ground: string) => boolean): string {
  const list = ROLE_ORDER[role].map((k) => pal[k] as string);
  // An accent ground the product cannot stand on falls to the light role: a darker tone of the
  // product's own hue (a red shoe on maroon) would not part from it either.
  // (a palette with no light ground left for it, the coffee bag's: the dark role)
  if (role === "accent" && !carries(pal.accent, pal)) {
    const light = groundFor("light", pal, avoid, ok);
    // (its own light tone before a dark ground no text on screen reads on)
    const dark = groundFor("dark", pal, avoid, ok);
    const fine = (g: string) => g !== avoid && (!ok || ok(g));
    return fine(light) && carries(light, pal) ? light : fine(dark) && carries(dark, pal) ? dark : fine(light) && carriesLoose(light, pal) ? light : dark;
  }
  const good = (c: string) => carries(c, pal) && c !== avoid;
  // `ok` (3.2 rule 5: the texts already on screen stay readable): the role's colours first, then every other ground.
  // (of the others, the one furthest from the neighbour's ground: a new ground is a new shot)
  const far = (c: string) => (avoid ? contrast(c, avoid) : 1);
  const others = [pal.cream, pal.light, pal.tone, pal.deep, pal.ink].sort((a, b) => far(b) - far(a));
  const fits = ok && [...list, ...others].find((c) => good(c) && ok(c));
  // (a palette whose every tone of the role is the product's own hue: that tone, before the neighbour's ground again;
  // a role with no ground left but the neighbour's: any other ground, a new ground is a new shot)
  // (of those own-hue tones the one furthest from the product: the dark red before the mid red)
  const loose = list
    .filter((c) => carriesLoose(c, pal) && c !== avoid && (!ok || ok(c)))
    .sort((a, b) => contrast(b, pal.mid) - contrast(a, pal.mid))[0];
  return (
    fits ||
    (list.find(good) ?? (ok ? undefined : others.find(good)) ?? loose ?? list.find((c) => carries(c, pal)) ?? list.find((c) => carriesLoose(c, pal)) ?? list[0])
  );
}

const BG = { floor: false, image: "", imageX: 0, imageWidth: 1 } as const;
/** A flat ground (3.2): one colour, no floor, no glow of its own. */
export const flatGround = (color: string): ProductBackground => ({ ...BG, top: color, bottom: color, glow: color });
/** The one soft ground, Quiet's cover and end card (3.2). */
export const poolGround = (pal: Pal): ProductBackground => ({
  ...BG,
  top: pal.deep,
  bottom: mixHex(pal.deep, pal.ink, 0.6),
  glow: mixHex(pal.deep, pal.light, 0.4),
});
/** Hard two-colour ground: `left` up to the frame's middle, `right` after it. */
export const splitGround = (left: string, right: string): ProductBackground => ({
  ...BG,
  top: left,
  bottom: right,
  glow: left,
  split: 0.5,
});

/** A colour that keeps `min`:1 on `ground`: `color` itself, else moved toward cream or ink. */
export function readable(color: string, ground: string, pal: Pal, min = 4.5): string {
  if (contrast(color, ground) >= min) return color;
  const to = contrast(pal.cream, ground) >= contrast(pal.ink, ground) ? pal.cream : pal.ink;
  for (let t = 0.2; t < 1; t += 0.2) {
    const c = mixHex(color, to, t);
    if (contrast(c, ground) >= min) return c;
  }
  return to;
}
/**
 * A pill of `fill` stands off from `ground` (3.2 rule 5): 1.3:1 in luminance, or a clear step in
 * colour (a saturated tag on a muted ground of its own lightness, the bag's orange on its tan,
 * reads by hue; a quarter of the range on one channel).
 */
export function standsOff(fill: string, ground: string, min = 1.3): boolean {
  if (contrast(fill, ground) >= min) return true;
  const a = rgbOf(fill), b = rgbOf(ground);
  return Math.max(...a.map((v, i) => Math.abs(v - b[i]))) >= 64;
}
/** The plain type colour for a ground: cream on dark, ink on light. */
export const typeOn = (ground: string, pal: Pal): string =>
  contrast(pal.cream, ground) >= contrast(pal.ink, ground) ? pal.cream : pal.ink;
/** A pill's colours on a ground: the wanted pair, or the cream / ink pair when the fill is within 1.3:1 of it (3.2 rule 5). */
export function pillOn(
  ground: string | null,
  fill: string,
  color: string,
  pal: Pal,
  /** The stand-off the wanted fill must keep (a stage film's name plate asks for more than rule 5's 1.3). */
  min = 1.3,
): { fill: string; color: string } {
  if (!ground || contrast(fill, ground) >= min) return { fill, color };
  return contrast(pal.cream, ground) >= contrast(pal.ink, ground)
    ? { fill: pal.cream, color: pal.ink }
    : { fill: pal.ink, color: pal.cream };
}

// MARK: The cuts' look (2, 5.1, 12)

export type Family = "retail" | "quiet" | "social";
export type CutLook = {
  family: Family;
  /** DISPLAY face of the name (5.1). */
  font: FontStyle;
  upper?: boolean;
  tracking?: number;
  /** Hook name size, 1.2.0 (5.2): written max / min; under `min` the name is set in `alt`. */
  max: number;
  min: number;
  alt?: FontStyle;
  /** Hook name size cap with `fitWidth` (next build), plain names only. */
  wide?: number;
  /** How a full-material video starts (12): its first AI shot with a name plate, the stage, or the cut's own first scene. */
  open: "photo" | "stage" | "own";
  /** The cut's claim as a badge pill above the name (13): a `labels` key. */
  badge?: "stock" | "ship";
  /** Named accent joins (9.1). */
  joinPrice?: "flash";
  joinEnd?: "flash";
  /**
   * The cut's own price beat and end card inside its family, so no two cuts of a family share hook,
   * price and end: the ground role of the price scene and of the end card (absent = the family's),
   * and `mirror` (the product stands on the other side: the price scene's drift, a side-by-side card).
   */
  priceGround?: GroundRole;
  endGround?: GroundRole;
  mirror?: boolean;
  /** Seconds into the price scene the price lands at (absent = 0.3 s on the grid; 0 = in on the cut: stok, no near-empty frame). */
  landsAt?: number;
  /**
   * The cut's price scene and end card, so no two cuts of a family share both: `priceForm` band = tilted accent band,
   * seal = plain numeral with the saving disc, giant = plain numeral with the struck old price at display size first,
   * plain = plain numeral with the saving pill, split = plain numeral on a two-colour panel ground (absent = the family's own);
   * `endForm` stack = name, price tag, product, call pill; row = old price beside the price pill; under = the price under the product;
   * side = product on one side (`mirror`), the texts on the other (absent = the family's, side for a tall product).
   */
  priceForm?: "band" | "seal" | "giant" | "plain" | "split";
  endForm?: "stack" | "row" | "under" | "side";
  /** The card a wide product plays where `endForm` is "side" (a side card needs a tall product). */
  endWide?: "stack" | "row" | "under";
  /** A second move half way through a long price scene (karusel: the product slides left and tilts over). */
  priceBeat?: boolean;
};

const RETAIL = { family: "retail", font: "impact", upper: true, tracking: -0.04, max: 0.2, min: 0.12, wide: 0.3 } as const;
const QUIET = { family: "quiet", font: "elegant", max: 0.18, min: 0.11, wide: 0.33 } as const;
const SOCIAL = { family: "social", font: "modern", max: 0.13, min: 0.085, wide: 0.26 } as const;

/**
 * Look data per cut, kept out of the cut files so their data pin holds (18). `open`: "photo" = the
 * wide context picture under a one-line name plate at the top of the frame (signature, sakin-luks,
 * lookbook; 9:16 only, and with no season line or logo above the name). Over a hand shot, and as a
 * two-line plate, the plate landed on the product in the preview strips, so the other cuts open on
 * the stage (12, F1).
 */
export const CUT_LOOK: Readonly<Record<string, CutLook>> = {
  stok: { ...RETAIL, font: "poster", tracking: 0, max: 0.16, min: 0.1, wide: 0.24, open: "stage", badge: "stock", landsAt: 0, priceForm: "band", endForm: "stack" },
  fiyat: { ...RETAIL, open: "stage", endGround: "light", mirror: true, priceForm: "giant", endForm: "side", endWide: "stack" },
  kargo: { ...RETAIL, open: "stage", badge: "ship", priceGround: "light", endGround: "darkest", priceForm: "split", endForm: "row" },
  doruk: { ...RETAIL, open: "stage", joinEnd: "flash", priceGround: "dark", mirror: true, priceForm: "giant", endForm: "row" },
  neden: { ...RETAIL, open: "stage", priceGround: "tone", endGround: "light", priceForm: "band", endForm: "row" },
  vitrin: { ...RETAIL, open: "stage", endGround: "darkest", mirror: true, priceForm: "split", endForm: "stack" },
  // (Playfair capitals, lightly tracked: the thin tracked Cormorant read small and faint in the frames)
  signature: { ...QUIET, upper: true, tracking: 0.04, max: 0.16, min: 0.11, open: "photo", priceForm: "plain", endForm: "under" },
  "sakin-luks": { ...QUIET, open: "photo", priceGround: "tone", mirror: true, priceForm: "giant", endForm: "stack" },
  detay: { ...QUIET, font: "modern", max: 0.16, min: 0.1, wide: 0.26, open: "stage", priceGround: "darkest", priceForm: "split", endForm: "row" },
  kutu: { ...QUIET, font: "script", min: 0.13, alt: "elegant", open: "stage", endGround: "tone", mirror: true, priceForm: "band", endForm: "side", endWide: "under" },
  lookbook: { ...QUIET, open: "photo", priceGround: "darkest", endGround: "darkest", priceForm: "seal", endForm: "stack" },
  ritim: { ...SOCIAL, upper: true, open: "stage", joinPrice: "flash", priceForm: "seal", endForm: "row" },
  pop: { ...SOCIAL, upper: true, open: "stage", priceGround: "dark", endGround: "accent", mirror: true, priceForm: "band", endForm: "side", endWide: "row" },
  renk: { ...SOCIAL, open: "stage", priceGround: "tone", endGround: "light2", priceForm: "giant", endForm: "stack" },
  karusel: { ...SOCIAL, max: 0.11, min: 0.08, open: "own", endGround: "darkest", priceBeat: true, priceForm: "split", endForm: "under" },
  yorum: { ...SOCIAL, font: "script", max: 0.15, min: 0.11, alt: "modern", wide: undefined, open: "stage", mirror: true, priceForm: "plain", endForm: "row" },
  kaydirma: { ...SOCIAL, open: "stage", priceGround: "dark", endGround: "darkest", mirror: true, priceForm: "band", endForm: "stack" },
  kanit: { ...SOCIAL, open: "stage", endGround: "tone", priceForm: "seal", endForm: "side", endWide: "stack" },
};
export const cutLook = (id: string): CutLook => CUT_LOOK[id] ?? CUT_LOOK.signature;

/** NUMBER face per family (5.1): never Playfair or Cormorant, whose figures are old-style. */
export const NUMBER_FACE: Record<Family, { font: FontStyle; tracking: number }> = {
  retail: { font: "impact", tracking: -0.04 },
  quiet: { font: "modern", tracking: 0 },
  social: { font: "poster", tracking: 0 },
};
/**
 * The NUMBER face of a film. Social on the next build: Anton, whose figures stand twice as tall as
 * Archivo Black's at the same fitted width (the targets' stamped numeral). On 1.2.0, where a size
 * stops at 0.20 and nothing is fitted, and in the feed shapes, whose type band is too short for tall
 * figures, Archivo Black keeps the price wide: callers pass `s4` false there.
 */
export const numberFace = (fam: Family, s4: boolean): { font: FontStyle; tracking: number } =>
  fam === "social" && s4 ? { font: "impact", tracking: -0.04 } : NUMBER_FACE[fam];
/** The 9:16 hook's width cap, up from the cut's `wide` (the feed shapes keep it). */
const WIDE_UP = 1.2;
/** Social's stacked name plates: the largest size a plate line may take. */
const SOCIAL_PLATE_MAX = 0.19;
/** How much larger the short line of a two-line name may be set than the long one. */
const LINE_HERO = 1.6, LINE_HERO_QUIET = 1.9;
/** Line pitch in ems of a name set one item per line (capital height plus a little air). */
export const LINE_PITCH: Partial<Record<FontStyle, number>> = { impact: 1.02, poster: 0.95, editorial: 0.95, script: 1.1 };
/** LABEL face: old price, saving, chip, call line, kicker, badge. */
export const LABEL_FACE: FontStyle = "modern";
/** Nothing is set smaller (4, rule 8). */
export const SIZE_FLOOR = 0.04;
/** Label sizes (5.2). */
export const SIZES = { old: 0.07, endOld: 0.05, saving: 0.055, cta: 0.05, chip: 0.05, kicker: 0.045, endName: 0.13, endNameImpact: 0.15 } as const;
/** Gaps in frame heights (5.4). */
export const GAP = { text: 0.012, price: 0.016, product: 0.025, name: 0.03 } as const;
/** 9:16 zones (5.4); other shapes map every y with `layout.y`. */
export const ZONE = { top: 0.105, kicker: 0.155, typeBottom: 0.43, productTop: 0.45, productBottom: 0.78, side: 0.07, chipY: 0.125 } as const;

// MARK: Measuring and fitting (5.2)

export type Box = { w: number; h: number; lines: number };
type Face = Pick<ProductText, "font" | "tracking" | "fill" | "rotation" | "fitWidth">;
const probe = (text: string, size: number, face: Face): ProductText => ({
  text,
  start: 0,
  end: 1,
  y: 0.5,
  size,
  weight: "heavy",
  color: "#000000",
  animation: "cut",
  ...face,
  fill: face.fill ?? "",
});

/**
 * A text's drawn box in frame widths and heights: the wider of the two estimators in the tree
 * (the renderer's metrics in product-templates.ts, the recipes' in build.ts). A pill's height is
 * its real box (the fill is ink); a plain text's is the recipes' estimate, which follows the glyphs.
 */
export function boxOf(t: ProductText, layout: RatioLayout, full = false): Box {
  const pill = !!t.fill, font = t.font ?? "system", tracking = t.tracking ?? 0;
  const lines = Math.max(textLines(t), estimateLines(t.text, t.size, font, tracking, pill));
  let w = boxWidth(t);
  // A pill within 4 % of the wrap width: the renderer may keep on one line what the estimate wraps
  // (its padding is outside the wrap width, so that line is a plate from edge to edge). The wider reading counts.
  if (pill) w = Math.max(w, (boxWidth({ ...t, size: t.size * 0.96 }) - 1.4 * t.size * 0.96) / 0.96 + 1.4 * t.size);
  let h = 2 * textHalfHeight(lines, t.size, pill, layout.tall);
  // `full`: the whole line box of a plain text too (what withLogo tests against the logo's corner).
  if (pill || full) h = Math.max(h, textHeight(t, layout.ratio));
  const a = (Math.abs(t.rotation ?? 0) * Math.PI) / 180;
  if (a > 0) {
    // The turned box's extents; widths and heights are in different units (frame height / width).
    const k = (9 / 16) * layout.tall;
    [w, h] = [w * Math.cos(a) + (h / k) * Math.sin(a), h * Math.cos(a) + w * k * Math.sin(a)];
  }
  return { w, h, lines };
}

/**
 * The largest size on the 0.0025 grid from `max` down to `min` that `fits` (a smaller size always
 * fits when a larger one does), or `min` when none does. A search, not a walk: a long name is fitted
 * on every keystroke.
 */
function largest(max: number, min: number, fits: (size: number) => boolean): number {
  if (max <= min || fits(max)) return max;
  const at = (k: number) => Math.max(min, r4(max - k * 0.0025));
  let lo = 0,
    hi = Math.ceil((max - min) / 0.0025 - 1e-9);
  if (!fits(at(hi))) return min;
  // fits(at(hi)), not fits(at(lo)).
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (fits(at(mid))) hi = mid;
    else lo = mid;
  }
  return at(hi);
}

const longestWord = (text: string, size: number, face: Face) =>
  Math.max(...text.split(/\s+/).filter(Boolean).map((w) => boxWidth(probe(w, size, { ...face, fill: "" }))), 0);

/**
 * The largest size from `max` down to `min` (0.0025 steps) at which `text` takes at most two lines
 * with no word broken (5.2); a text that still does not fit keeps shrinking to SIZE_FLOOR for the
 * two lines alone. `plate`: the text sits in a pill.
 */
export function fitDisplay(
  text: string,
  max: number,
  min: number,
  font: FontStyle,
  tracking = 0,
  plate = false,
): number {
  const face: Face = { font, tracking, fill: plate ? "#000000" : "" };
  const lines = (size: number) =>
    Math.max(textLines(probe(text, size, face)), estimateLines(text, size, font, tracking, plate));
  const room = (size: number) => (plate ? Math.min(0.78, 0.86 - 1.4 * size) : 0.84);
  const fits = (size: number) => lines(size) <= 2 && longestWord(text, size, face) <= room(size);
  const size = largest(max, min, fits);
  return size > min || lines(size) <= 2 ? size : largest(size, SIZE_FLOOR, (x) => lines(x) <= 2);
}

/**
 * The largest size from `max` down to `floor` (0.0025 steps) at which `text` is one line and its
 * box, pill included, at most `room` (0.84 W) wide by both estimators.
 */
export function fitLine(text: string, font: FontStyle, tracking: number, pill: boolean, max: number, floor: number, room = 0.84): number {
  const face: Face = { font, tracking, fill: pill ? "#000000" : "" };
  const fits = (size: number) =>
    Math.max(boxWidth(probe(text, size, face)), looseWidth(text, size, font, tracking) + (pill ? 1.4 * size : 0)) <= room &&
    Math.max(textLines(probe(text, size, face)), estimateLines(text, size, font, tracking, pill)) <= 1;
  return largest(max, floor, fits);
}

/** The hero price's size (7.2): up to `max` (0.20), floor 0.12; a price that still wraps there goes down to the smallest size. */
export function fitPrice(text: string, font: FontStyle, tracking = 0, pill = false, max = 0.2, floor = 0.12): number {
  const size = fitLine(text, font, tracking, pill, max, floor);
  return size > floor ? size : fitLine(text, font, tracking, pill, floor, SIZE_FLOOR);
}

// MARK: Price (7.1)

/** The number in a price field, or null (no digit, or a list like "199 / 249 / 299"). */
export function parsePrice(text: string): number | null {
  if (/[/|;]/.test(text)) return null;
  const s = text.replace(/[^\d.,]/g, "").replace(/^[.,]+|[.,]+$/g, "");
  if (!/\d/.test(s)) return null;
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ""));
  const m = /^(.*?)[.,](\d{1,2})$/.exec(s);
  const n = m ? Number(m[1].replace(/[.,]/g, "") + "." + m[2]) : Number(s.replace(/[.,]/g, ""));
  return Number.isFinite(n) ? n : null;
}

/** The saving in whole per cent, shown from 5 to 90 (7.1); null otherwise. */
export function discountPct(price: string, oldPrice: string): number | null {
  const now = parsePrice(price), old = parsePrice(oldPrice);
  if (now === null || old === null || !(old > now) || now < 0) return null;
  const pct = Math.round((1 - now / old) * 100);
  return pct >= 5 && pct <= 90 ? pct : null;
}

// MARK: Time (8.1, 9.1)

type Timed = { bpm: number; shots: readonly { start: number; end: number }[] };
/** `t` on the cut's half-beat grid (30 / bpm), ties earlier. */
export function onGrid(t: number, bpm: number, step = 0.5): number {
  const g = (60 / bpm) * step, k = t / g;
  return r4(Math.max(0, Math.ceil(k - 0.5 - 1e-9)) * g);
}
/**
 * When the end card starts (8.1): the cut's shot boundary inside [duration - 3.0, duration - 2.5]
 * nearest to duration - 2.6; with none, the half-beat grid point nearest to it. Ties go earlier.
 */
export function endAt(cut: Timed): number {
  const d = cut.shots[cut.shots.length - 1].end, want = d - 2.6;
  const inside = cut.shots
    .map((s) => s.start)
    .filter((t) => t >= d - 3.0 - 1e-9 && t <= d - 2.5 + 1e-9)
    .sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || a - b);
  return inside.length ? r4(inside[0]) : onGrid(want, cut.bpm);
}

// MARK: Sharpness caps (10.2)

export type Px = { width: number; height: number };
/** Cut-out scale (product height / frame height) that draws at most `perPx` frame pixels per source pixel. */
const pixelCap = (cutout: Px, frame: Px, perPx: number) => (perPx * cutout.height) / frame.height;
/**
 * The hero scale of a cut-out (10.2): at most `max` (0.44), `wide` (0.84) of the frame width and
 * 1.2 frame pixels per source pixel; a small cut-out may go to 1.5 before it is too small for the
 * stage (under 0.26: the frame kit). Size unknown = `max` (the renderer's own 0.9 W fit still holds).
 */
export function scaleCap(cutout: Px | null | undefined, frame: Px, wide = 0.84, max = 0.44): number {
  if (!cutout || !(cutout.width > 0) || !(cutout.height > 0)) return max;
  const width = (wide * (frame.width / frame.height) * cutout.height) / cutout.width;
  const s = Math.min(max, width, pixelCap(cutout, frame, 1.2));
  return r4(s >= 0.26 ? s : Math.min(max, width, pixelCap(cutout, frame, 1.5)));
}
/**
 * The camera zoom a detail beat may reach on a cut-out drawn at `scale`: 1.2 frame pixels per source
 * pixel, scale and zoom together (at 1.5 a small mask came out soft and stepped); 1.4 when the size is unknown.
 */
export function detailZoom(scale: number, cutout: Px | null | undefined, frame: Px): number {
  if (!cutout || !(cutout.height > 0)) return 1.4;
  return r4(Math.min(2.5, pixelCap(cutout, frame, 1.2) / scale));
}
/** The zoom a photo may play full frame at: 1.5 frame pixels per source pixel, never above 1.5 (1.3 when the size is unknown, like an AI shot). */
export function photoZoom(photo: Px | null | undefined, frame: Px): number {
  if (!photo || !(photo.width > 0) || !(photo.height > 0)) return 1.3;
  return r4(Math.min(1.5, 1.5 / Math.max(frame.width / photo.width, frame.height / photo.height)));
}

// MARK: Texts

export type LookContext = {
  look: CutLook;
  pal: Pal;
  layout: RatioLayout;
  lang: Lang;
  /** The next native build: rotation, fitWidth, 12 texts. */
  s4: boolean;
  /** Seconds per beat. */
  beat: number;
  name: string;
  /** The hero price ("" = none: no digit, a list, or empty). */
  price: string;
  oldPrice: string;
  /** The saving line, already worded ("%17 İNDİRİM"), or "". */
  saving: string;
  cta: string;
  /** Season line or the cut's badge, already worded; "" = none. */
  kicker: string;
  /** A season line's own colour: the kicker pill's fill (14); absent = the cream / ink pair. */
  kickerFill?: string;
  /** The top-left corner is the brand logo's: stacks start lower (8.5). */
  logo: boolean;
  /** A line is added above the name after the build (a Sezon hook, dressSpec): the hook's stack starts lower. */
  hookAbove?: boolean;
  /** The cut-out's hero scale cap (scaleCap); absent = the zone alone decides. */
  heroCap?: number;
  /** The product stands (a jar, a bottle, a bag of coffee): it never tilts past 2 degrees. */
  stands?: boolean;
  /** A tall cut-out (width / height under 0.8), in a photo-led film's stage scenes. */
  tall?: boolean;
  /** A slim cut-out (width / height under 0.6, a bottle): its stage zone runs 0.50 H, the price stack ends at 0.42. */
  slim?: boolean;
  /**
   * LOOK V2 native additions this film may use (16; native-gate look2): `timing` = entrance lengths,
   * stamp, shadow-free dark type; `shapes` = band, block, seal, panels; `shake`; `fade` = dissolves
   * and bleed. Absent = none: the film of the builds before December.
   */
  l2?: { timing: boolean; shapes: boolean; shake: boolean; fade: boolean };
};
/** Shape-backed type (16, S2): a shape carries dark type only where that type has no drop shadow. */
const backed = (c: LookContext): boolean => !!c.l2?.shapes && !!c.l2.timing;
/** Frame widths to frame heights in this shape. */
const perH = (c: LookContext) => (9 / 16) * c.layout.tall;

/**
 * The December finish of a film's texts (16, S1 and S4): pops and stickers enter in 0.27 s, stamps in
 * 0.13 s, rises in 0.3 s; dark plain type, and every plain text of a stage film (flat grounds), has
 * no drop shadow; an old price's strike draws on. Without the capabilities the texts come back as they are.
 */
export function look2Texts(c: LookContext, texts: ProductText[], stage: boolean): ProductText[] {
  const l2 = c.l2;
  if (!l2 || (!l2.timing && !l2.shake)) return texts;
  const enter: Partial<Record<TextAnimation, number>> = { pop: 0.27, stamp: 0.13, rise: 0.3 };
  return texts.map((t) => ({
    ...t,
    ...(l2.timing && enter[t.animation] ? { enter: t.animation === "rise" && (t.text === c.price || t.text === c.cta) ? 0.12 : enter[t.animation] } : {}),
    ...(l2.timing && !t.fill && !t.lockup && (stage || luminance(t.color) < 0.18) ? { noShadow: true } : {}),
    // (0.1 s: an old price never reads as the price, not for half a second either)
    ...(l2.shake && t.strike ? { strikeIn: 0.1 } : {}),
  }));
}

/**
 * The end card's call pill: its size grown from SIZES.cta until the pill is about 0.45 W wide (a short
 * line like "Hemen al" was a 0.3 W speck), at most 1.6 times that size and 0.56 W wide.
 */
export function ctaSize(layout: RatioLayout, text: string, base: number, k = 1.5): number {
  const wide = (s: number) => boxOf(styledText(text, 0, 1, 0, { font: LABEL_FACE, size: s, animation: "cut", fill: "#000000", color: "#FFFFFF" }), layout).w;
  // Start `k` times SIZES.cta; a long line shrinks back (never under SIZES.cta) to 0.6 W.
  // k = 1: the small pill (what a card too tight for the big one falls back to).
  if (k <= 1) return fitLine(text, LABEL_FACE, 0, true, base, SIZE_FLOOR);
  let size = fitLine(text, LABEL_FACE, 0, true, r4(base * k), SIZE_FLOOR);
  while (size > base && wide(size) > 0.6) size = Math.max(base, r4(size - 0.0025));
  while (size < base * 1.8 && wide(size) < 0.45 && wide(size + 0.0025) <= 0.6) size = r4(size + 0.0025);
  return size;
}
/** The call pill's entrance: the renderer's default fade is 0.5 s (a greyed button); only with the timing gate does it rise. */
export const ctaAnimation = (c: Pick<LookContext, "l2">) => (c.l2?.timing ? "rise" : "cut") as "rise" | "cut";

const Y = (c: LookContext, y: number) => (c.layout.box ? c.layout.y(y) : y);
/** A 9:16 size in this shape: the shape's text factor, never under the floor (5.2). */
const SZ = (c: LookContext, size: number) => Math.max(SIZE_FLOOR, r4(size * c.layout.text));

export type Style = {
  font: FontStyle;
  size: number;
  color: string;
  fill?: string;
  tracking?: number;
  animation: TextAnimation;
  exit?: TextAnimation;
  x?: number;
  strike?: boolean;
  rotation?: number;
  fitWidth?: number;
};
export function styledText(text: string, start: number, end: number, y: number, s: Style): ProductText {
  return {
    text,
    start: r4(start),
    end: r4(end),
    y: r4(y),
    ...(s.x !== undefined && s.x !== 0.5 ? { x: r4(s.x) } : {}),
    size: s.size,
    weight: "heavy",
    color: s.color,
    fill: s.fill ?? "",
    animation: s.animation,
    exit: s.exit ?? "cut",
    font: s.font,
    tracking: s.font === "script" ? 0 : (s.tracking ?? 0),
    ...(s.strike ? { strike: true } : {}),
    ...(s.rotation ? { rotation: s.rotation } : {}),
    ...(s.fitWidth ? { fitWidth: s.fitWidth } : {}),
  };
}
/** Where the type stacks start: the top of the type band, or under a square brand logo (8.5). */
export const stackTop = (c: LookContext): number =>
  c.logo
    ? Math.max(Y(c, ZONE.kicker), 0.08 + BRAND_LOGO.size / ratioHeight(c.layout.ratio) + GAP.text * c.layout.tall)
    : Y(c, ZONE.top);
/** Sets `t.y` so its box starts at `top`; returns the box's bottom. */
function under(c: LookContext, t: ProductText, top: number): number {
  const h = boxOf(t, c.layout, c.logo).h;
  t.y = r4(top + h / 2);
  return top + h;
}
/** Keeps a box inside the side margins (5.4). */
export function insideX(c: LookContext, t: ProductText, x: number): number {
  const half = boxOf(t, c.layout, c.logo).w / 2;
  return half * 2 >= 1 - 2 * ZONE.side ? 0.5 : r4(clamp(x, ZONE.side + half, 1 - ZONE.side - half));
}

/** The name as the cut sets it: its face, case and size (5.1, 5.2). */
export function nameStyle(c: LookContext, max: number, min: number, plate: boolean) {
  const { look } = c;
  let font = look.font, tracking = look.tracking ?? 0, upper = !!look.upper;
  // A name with a digit: the family's NUMBER face (5.1).
  if (/\d/.test(c.name) && (font === "elegant" || font === "editorial" || font === "script")) {
    ({ font, tracking } = numberFace(look.family, c.s4 && !c.layout.box));
    upper = false;
  }
  let text = upper ? upperFor(c.name, c.lang) : c.name;
  let size = fitDisplay(text, SZ(c, max), SZ(c, min), font, tracking, plate);
  if (look.alt && font === look.font && size < SZ(c, min) + 1e-9 && fitDisplay(text, SZ(c, max), SIZE_FLOOR, font, tracking, plate) < SZ(c, min)) {
    // The face does not hold at this size (Cormorant capitals, script): the family's plain one.
    font = look.alt;
    tracking = 0;
    text = c.name;
    size = fitDisplay(text, SZ(c, max), SZ(c, min), font, tracking, plate);
  }
  // A very long name in a wide face still takes three lines at the smallest size: a narrower face.
  const lines = (f: FontStyle, tr: number) =>
    Math.max(textLines(probe(text, size, { font: f, tracking: tr, fill: plate ? "#000000" : "" })), estimateLines(text, size, f, tr, plate));
  for (const narrow of ["modern", "impact"] as const) {
    if (lines(font, tracking) <= 2) break;
    font = narrow;
    tracking = narrow === "impact" ? -0.04 : 0;
    size = fitDisplay(text, SZ(c, max), SZ(c, min), font, tracking, plate);
  }
  // A plate's padding (0.7 em a side) is outside the renderer's wrap width: a one-line name in a large
  // face made a plate from edge to edge. It shrinks until the whole plate keeps the side margins (5.4).
  if (plate) {
    const face = { font, tracking: font === "script" ? 0 : tracking, fill: "#000000" };
    size = largest(size, SIZE_FLOOR, (x) => boxOf(probe(text, x, face), c.layout).w <= 1 - 2 * ZONE.side);
  }
  return { text, font, tracking, size };
}

export type HookTexts = {
  kicker: ProductText | null;
  /** One item, or one per line with `fitWidth` (next build, plain names). */
  name: ProductText[];
  /** Early price pill under the name (ladder step 10). */
  early: ProductText | null;
  /** Bottom of the stack (frame heights). */
  bottom: number;
};

/**
 * The hook (ladder step 1): kicker pill and the name from the top of the type band, on frame 0
 * with `cut`. `ground` null = over a photo: the name is a plate. `low`: karusel's plate, low-left.
 */
export function hookTexts(
  c: LookContext,
  at: {
    start: number;
    end: number;
    ground: string | null;
    low?: boolean;
    /** A stage film: the stack ends by here (the type band's foot), and a plate keeps the side margins and stands off its ground. */
    maxBottom?: number;
    /** Over a photo: the kicker is the chip's pill (accent, 1.1 x its size), not the small cream label that vanished on a pale picture. */
    chip?: boolean;
  },
): HookTexts {
  const { look, pal } = c;
  const out: HookTexts = { kicker: null, name: [], early: null, bottom: Y(c, ZONE.top) };
  let top = c.hookAbove ? Math.max(stackTop(c), Y(c, ZONE.kicker)) : stackTop(c);
  const k = kickerPill(c, { ...at, top });
  if (k) [out.kicker, top] = [k.item, k.bottom];
  out.bottom = top;
  if (!c.name) return out;
  // Plain type only light on a dark ground (5.3); everywhere else a plate. December: dark type has no
  // shadow (`noShadow`), so it stands plain on a light ground too.
  // (Social: a handwritten name always in its plate; the others plain where plain type may stand)
  const plate = look.font === "script" || !plainOn(c, at.ground);
  const n = nameStyle(c, look.max, look.min, plate);
  // (on a dark ground the ink plate becomes cream, 5.3: in a stage film as soon as ink does not stand off it)
  const fill = plate
    ? pillOn(at.ground, pal.ink, pal.cream, pal, at.maxBottom !== undefined ? 2.2 : 1.3)
    : { fill: "", color: typeOn(at.ground as string, pal) };
  const words = n.text.split(/\s+/).filter(Boolean);
  if (plate && c.s4 && look.family === "social" && look.font !== "script" && !at.low && c.layout.ratio === "9:16" && words.length >= 2 && words.length <= 4) {
    // Social's name over a mid ground: two stacked plates, one per line, as big as the type band allows (the retail family's two huge lines, in plates).
    const half = Math.ceil(words.length / 2);
    const lines = [words.slice(0, half).join(" "), words.slice(half).join(" ")];
    const limit = at.maxBottom ?? Y(c, ZONE.typeBottom);
    const make = (size: number) => {
      let at0 = top;
      return lines.map((line) => {
        const item = styledText(line, at.start, at.end, 0, { font: n.font, size, tracking: n.font === "script" ? 0 : n.tracking, animation: "cut", ...fill });
        at0 = under(c, item, at0) + 0.35 * GAP.text * c.layout.tall;
        return item;
      });
    };
    const size = largest(SZ(c, SOCIAL_PLATE_MAX), SZ(c, look.min), (x) => {
      const items = make(x);
      return items.every((t) => boxOf(t, c.layout, c.logo).w <= 1 - 2 * ZONE.side) && items[1].y + boxOf(items[1], c.layout, c.logo).h / 2 <= limit + 1e-9;
    });
    // (a name already set bigger one-line than this stack keeps the one plate)
    if (size > n.size + 1e-9) {
      const items = make(size);
      out.name.push(...items);
      out.bottom = items[1].y + boxOf(items[1], c.layout, c.logo).h / 2;
      return out;
    }
  }
  const two = c.s4 && !plate && !!look.wide && words.length >= 2 && words.length <= 4;
  if (c.s4 && !plate && look.wide && words.length <= 4) {
    // Next build: one item per line, each as wide as the band allows (5.2).
    const half = Math.ceil(words.length / 2);
    const lines = two ? [words.slice(0, half).join(" "), words.slice(half).join(" ")] : [n.text];
    const ground = at.ground as string;
    // Each line at its own fit, the short one up to LINE_HERO times the longest's size (the targets' "Nemlendirici / KREM", "LAVANTA / YAĞI").
    const fits = lines.map((line) => fitLine(line, n.font, n.tracking, false, SZ(c, (look.wide as number) * (c.layout.ratio === "9:16" ? WIDE_UP : 1)), SIZE_FLOOR));
    const base = Math.min(...fits);
    let sizes = fits.map((f) => r4(Math.min(f, base * (c.layout.ratio !== "9:16" ? 1 : look.family === "quiet" ? LINE_HERO_QUIET : LINE_HERO))));
    // One item per line is set tighter than the renderer's own leading: the pitch follows the capitals.
    // A second line with a mark above a capital (Ğ, İ, Ö, Ü) needs air for it: the breve touched the line above.
    const perSize = ((LINE_PITCH[n.font] ?? 1.05) + (lines.slice(1).some(marked) ? 0.12 : 0)) * (9 / 16) * c.layout.tall;
    // The stack ends where the type band does (5.4): the product keeps its zone under it.
    if (at.maxBottom !== undefined) {
      const total = perSize * sizes.reduce((x, y) => x + y, 0);
      const f = Math.max((at.maxBottom - top) / total, Math.min(1, SZ(c, look.min) / base));
      if (f < 1) sizes = sizes.map((x) => r4(x * f));
    }
    const pitches = sizes.map((x) => x * perSize);
    // (a kicker pill above a first line with such a mark keeps the same air)
    if (out.kicker && marked(lines[0])) top += 0.08 * sizes[0] * (9 / 16) * c.layout.tall;
    // Under a brand logo the first line's whole line box clears the logo's corner.
    if (c.logo)
      top += Math.max(0, (boxOf(styledText(lines[0], 0, 1, 0, { font: n.font, size: sizes[0], tracking: n.tracking, animation: "cut", color: pal.cream, fitWidth: 0.84 }), c.layout, true).h - pitches[0]) / 2);
    let at0 = top;
    lines.forEach((line, i) => {
      const item = styledText(line, at.start, at.end, r4(at0 + pitches[i] / 2), {
        font: n.font,
        size: sizes[i],
        tracking: n.tracking,
        animation: "cut",
        color: nameColor(c, i, ground),
        fitWidth: 0.84,
      });
      at0 += pitches[i];
      out.name.push(item);
    });
    top += pitches.reduce((x, y) => x + y, 0);
  } else {
    const item = styledText(n.text, at.start, at.end, 0, { font: n.font, size: n.size, tracking: n.tracking, animation: "cut", ...fill });
    // Over a photo the plate stays one line where the name fits at 0.085 or more: a two-line plate came
    // down onto the product (the bottle's cap under signature's masthead).
    if (at.ground === null && !at.low) {
      const one = fitLine(n.text, n.font, n.font === "script" ? 0 : n.tracking, true, n.size, SIZE_FLOOR, 1 - 2 * ZONE.side);
      if (one >= SZ(c, 0.085) - 1e-9) item.size = one;
    }
    if (at.low) {
      // karusel: low-left, clear of the diagonal of cards (13).
      item.y = r4(Math.min(Y(c, 0.735), Y(c, ZONE.productBottom) - boxOf(item, c.layout, c.logo).h / 2));
      const x = insideX(c, item, 0);
      if (x !== 0.5) item.x = x;
      out.name.push(item);
      return out;
    }
    top = under(c, item, top);
    out.name.push(item);
  }
  out.bottom = top;
  return out;
}

/** A capital with a mark above it (Ğ, İ, Ö, Ü, Â, É ...): it rises over the cap height. */
export const marked = (line: string): boolean =>
  [...line].some((ch) => ch !== ch.toLocaleLowerCase("tr") && /[̀-̌]/.test(ch.normalize("NFD")));

/**
 * Plain type may stand on `ground` (5.3): cream on a dark ground, ink on a light one with the December
 * build's shadow-free type, each at 4.5:1. A mid tone carries neither (a plate there); null = a photo.
 */
export function plainOn(c: LookContext, ground: string | null): boolean {
  if (ground === null) return false;
  const type = typeOn(ground, c.pal);
  if (contrast(type, ground) < 4.5) return false;
  return type === c.pal.cream ? contrast("#FFFFFF", ground) > contrast("#000000", ground) : !!c.l2?.timing;
}

/** A plain name line's colour on `ground`: the type colour; Retail's second line in the accent (dark ground) or the product's own colour (light). */
export function nameColor(c: LookContext, line: number, ground: string): string {
  const { pal } = c, type = typeOn(ground, pal);
  if (line !== 1 || c.look.family !== "retail") return type;
  return readable(type === pal.cream ? pal.accent : pal.mid, ground, pal);
}

/**
 * The kicker (a season line, or the cut's badge) as a label pill whose box starts at `top`, on the
 * scene's first frame with `cut` (13, 14); `bottom` = where the next text of the stack starts.
 */
export function kickerPill(
  c: LookContext,
  at: { start: number; end: number; ground: string | null; top: number; chip?: boolean },
): { item: ProductText; bottom: number } | null {
  if (!c.kicker) return null;
  const text = upperFor(c.kicker, c.lang).slice(0, 60);
  const item = styledText(text, at.start, at.end, 0, {
    font: LABEL_FACE,
    size: fitLine(text, LABEL_FACE, 0.04, true, SZ(c, at.chip ? 1.1 * SIZES.chip : SIZES.kicker), SIZE_FLOOR),
    tracking: 0.04,
    animation: "cut",
    ...(c.kickerFill && /^#[0-9a-f]{6}$/i.test(c.kickerFill)
      ? { fill: c.kickerFill.toUpperCase(), color: bestOn(c.kickerFill, c.pal.ink, c.pal.cream) }
      : at.chip
        ? { fill: c.pal.accent, color: c.pal.onAccent }
        : pillOn(at.ground, c.pal.cream, c.pal.ink, c.pal)),
  });
  return { item, bottom: under(c, item, at.top) + GAP.text * c.layout.tall };
}

export type PriceTexts = {
  old: ProductText | null;
  hero: ProductText;
  saving: ProductText | null;
  /** Bottom of the type stack. */
  bottom: number;
  /** December (16): the old price at display size until the price lands (Retail). */
  bigOld?: ProductText | null;
  /** December: the second line of the saving seal (Social). */
  sealLine?: ProductText | null;
  /** December: the band under the price (ends with the hero: the caller keeps the two in step), the seal's disc. */
  band?: ProductShape | null;
  shapes?: ProductShape[];
};

/**
 * The hero price in the family's form (7.2): Retail a tag (accent pill, Anton), Quiet a slot
 * (plain Manrope, the old price in the same place until it lands), Social a numeral (plain
 * Archivo Black). `ground` null = over a darkened photo (frame kit, 11): everything is a pill.
 */
export function priceTexts(
  c: LookContext,
  at: { start: number; end: number; landing: number; ground: string | null; top?: number; high?: boolean; bottom?: number },
): PriceTexts {
  const tall = numberFace(c.look.family, c.s4 && !c.layout.box);
  let out = priceTexts0(c, at, tall);
  // A cut's plain-numeral price form must keep the hero 0.60 W wide (a short type band under a brand logo does not: the family's own form there).
  if (c.look.priceForm && c.look.priceForm !== "band" && c.look.family === "retail" && boxWidth({ ...out.hero, fitWidth: undefined }) < 0.6)
    out = priceTexts0({ ...c, look: { ...c.look, priceForm: undefined } }, at, tall);
  // Social's tall figures (Anton) only where they keep the price 0.60 W wide: in a short type band
  // (under a brand logo, beside a season line) the wide face does.
  const wide = NUMBER_FACE[c.look.family];
  return tall.font !== wide.font && boxWidth({ ...out.hero, fitWidth: undefined }) < 0.6 ? priceTexts0(c, at, wide) : out;
}
function priceTexts0(
  c: LookContext,
  at: { start: number; end: number; landing: number; ground: string | null; top?: number; high?: boolean; bottom?: number },
  num: { font: FontStyle; tracking: number },
): PriceTexts {
  const { look, pal, layout } = c, fam = look.family;
  // (the forms need the next build's fitted numerals: 1.2.0 keeps the family's own)
  const form = c.s4 && look.priceForm && (look.priceForm === "band" ? look.family === "retail" || c.layout.ratio === "9:16" : at.ground === null || plainOn(c, at.ground)) ? look.priceForm : undefined;
  const kit = at.ground === null, tag = (form ? form === "band" : fam === "retail") || kit;
  // Quiet's slot (the old price in the price's place until it lands) is the plain form's; the others show the old price as Retail does.
  const slotted = fam === "quiet" && (!form || form === "plain");
  // The tag's turned corners and Quiet's saving pill may use the gap above the product zone.
  const top0 = at.top ?? stackTop(c), bottom = at.bottom ?? Y(c, ZONE.typeBottom + (fam === "social" ? 0 : 0.02));
  const gap = GAP.price * layout.tall;
  const plainColor = at.ground ? typeOn(at.ground, pal) : pal.cream;
  // December (7.2): Retail's tag is plain digits on a tilted accent band; landings are stamps.
  const band = tag && !kit && backed(c);
  const stamp = !!c.l2?.timing && !kit && fam !== "quiet";
  const heroStyle = (size: number): Style => ({
    font: num.font,
    tracking: num.tracking,
    size,
    animation: fam === "quiet" && !kit ? (c.l2?.timing ? "rise" : "cut") : stamp ? "stamp" : "pop",
    ...(band ? { color: pal.onAccent } : tag ? pillOn(at.ground, pal.accent, pal.onAccent, pal) : { color: plainColor }),
    // (level in the square frame: its type band is too short to spend on a tilt)
    ...(c.s4 && tag && !kit && layout.ratio !== "1:1" ? { rotation: -4 } : {}),
    ...(band ? { fitWidth: 0.74 } : c.s4 && !tag ? { fitWidth: 0.84 } : {}),
  });
  // Next build, plain numerals: up to 0.40 on one fitted line (7.2).
  const cap = c.s4 && !tag ? 0.4 : 0.2;
  let size = band
    ? largest(0.4, 0.12, (s) => boxWidth(probe(c.price, s, { font: num.font, tracking: num.tracking, fill: "" })) <= 0.74)
    : fitPrice(c.price, num.font, num.tracking, tag, cap);
  // The band: 1.30 W wide, one and a half capital heights tall; its tilt lifts its ends by 0.65 W x tan 4.
  const bandH = (s: number) => r4(1.5 * 0.86 * s * perH(c));
  const bandRise = layout.ratio !== "1:1" ? 0.045 * perH(c) : 0;
  const old = c.oldPrice && !slotted
    ? styledText(c.oldPrice, at.start, at.end, 0, {
        font: LABEL_FACE,
        size: fitLine(c.oldPrice, LABEL_FACE, 0, kit, SZ(c, kit ? 0.05 : form === "giant" ? 0.065 : SIZES.old), SIZE_FLOOR),
        animation: "cut",
        strike: true,
        ...(kit
          ? { fill: pal.cream, color: pal.ink }
          : { color: readable(fam === "retail" ? pal.light : mixHex(pal.cream, pal.ink, 0.2), at.ground as string, pal) }),
      })
    : null;
  // The saving lands three beats in; in a scene too short for that (yorum: 3.5 slow beats) it comes
  // half beats earlier, after the price, until a second of it is left.
  let savingAt = at.start + 3 * c.beat;
  if (savingAt >= at.end - 0.4) while (savingAt > at.end - 1 && savingAt - c.beat / 2 > at.landing + 0.3) savingAt -= c.beat / 2;
  // December (7.2): Social's saving is a round seal, the figure over its word.
  const seal = (form ? form === "seal" : fam === "social") && !kit && backed(c) && !!c.saving && /\d/.test(c.saving);
  let saving = c.saving && c.s4 && !seal
    ? styledText(c.saving, r4(savingAt), at.end, 0, {
        font: LABEL_FACE,
        size: SZ(c, fam === "quiet" ? 0.045 : SIZES.saving),
        animation: "pop",
        ...(fam === "retail" ? pillOn(at.ground, pal.cream, pal.ink, pal) : pillOn(at.ground, pal.accent, pal.onAccent, pal)),
        // Retail: the sticker tilts with the tag under it (level in the square frame, like the tag).
        ...(fam === "retail" ? (layout.ratio !== "1:1" ? { rotation: -4 } : {}) : fam === "social" ? { rotation: -12 } : {}),
      })
    : null;
  if (saving && (saving.start >= at.end - 0.4 || boxOf(saving, layout, c.logo).lines > 1)) saving = null;
  // The seal's disc: 0.24 W across, on the old price's row above the numeral (never on the product).
  const sealW = r4(0.24 * Math.max(0.82, layout.text)), sealR = (sealW / 2) * perH(c);
  let sealAt = { x: 0.78, y: 0 };

  // The stack: [old price | saving] row, the hero, the saving under it when there is room.
  for (;;) {
    const hero = styledText(c.price, at.landing, at.end, 0, heroStyle(size));
    const hb = band ? { w: 1, h: bandH(size) + 2 * bandRise, lines: 1 } : boxOf(hero, layout, c.logo);
    let top = top0, row = false, below = false;
    const sb = saving ? boxOf(saving, layout, c.logo) : null;
    if (old) top = under(c, old, top0) + gap;
    if (seal) {
      // [old price | seal], centred as a pair; the row is as tall as the disc.
      const ow = old ? boxOf(old, layout, c.logo).w : 0;
      const left = 0.5 - (ow + (old ? 0.04 : 0) + sealW) / 2;
      sealAt = { x: old ? r4(left + ow + 0.04 + sealW / 2) : 0.5, y: r4(top0 + sealR) };
      if (old) [old.x, old.y] = [r4(left + ow / 2), sealAt.y];
      top = top0 + 2 * sealR + gap;
    }
    if (saving && sb) {
      const ob = old ? boxOf(old, layout, c.logo) : null;
      below = bottom - (top + hb.h) >= sb.h + GAP.text * layout.tall;
      row = !below && !!ob && ob.w + sb.w + 0.04 <= 1 - 2 * ZONE.side;
      if (row && ob && old) {
        // Old price left, saving right, centred as a pair.
        const left = 0.5 - (ob.w + sb.w + 0.04) / 2;
        old.x = r4(left + ob.w / 2);
        saving.x = r4(left + ob.w + 0.04 + sb.w / 2);
        // (a sticker turned 12 degrees is taller than the old price beside it: its corner stays in the band)
        old.y = r4(Math.max(old.y, (layout.box ? layout.top : 0.08) + sb.h / 2));
        saving.y = old.y;
        // The sticker and the tag tilt the same way: their flat heights keep them apart.
        top = Math.max(old.y + ob.h / 2 + gap, old.y + boxOf({ ...saving, rotation: 0 }, layout).h / 2 + gap);
      }
    }
    // Centred in what is left of the band (never above the spec's own centre).
    // `high` (a tall product): straight under the old price, so the product gets the room below.
    const want = at.high ? 0 : Y(c, fam === "social" && !kit ? 0.245 : 0.3);
    const room = bottom - (below && sb ? sb.h + GAP.text * layout.tall : 0);
    hero.y = r4(clamp(want, top + hb.h / 2, Math.max(top + hb.h / 2, room - hb.h / 2)));
    const fitsIn = hero.y + hb.h / 2 <= room + 1e-6;
    if (!fitsIn && size > 0.12) {
      size = r4(size - 0.005);
      continue;
    }
    let end = hero.y + hb.h / 2;
    if (saving && sb && below) {
      saving.y = r4(end + GAP.text * layout.tall + sb.h / 2);
      saving.x = insideX(c, saving, fam === "social" ? 0.74 : 0.5);
      if (saving.x === 0.5) delete saving.x;
      end = saving.y + sb.h / 2;
    } else if (saving && !row) saving = null;
    if (slotted && !kit && c.oldPrice) {
      // The slot: the old price in the price's place until it lands, at 0.45 of its size at most
      // (at the price's own size the largest type of the film said the old price for half a second).
      const slot = styledText(c.oldPrice, at.start, at.landing, hero.y, {
        font: num.font,
        tracking: num.tracking,
        size: fitLine(c.oldPrice, num.font, num.tracking, false, Math.max(SIZE_FLOOR, r4(0.45 * size)), SIZE_FLOOR),
        animation: "cut",
        strike: true,
        color: readable(mixHex(pal.cream, pal.deep, 0.4), at.ground as string, pal),
      });
      return { old: slot, hero, saving, bottom: end };
    }
    const out: PriceTexts = { old, hero, saving, bottom: end };
    if (band) {
      out.band = {
        kind: "rect",
        x: 0.5,
        y: hero.y,
        width: 1.3,
        height: bandH(size),
        ...(hero.rotation ? { rotation: hero.rotation } : {}),
        color: pal.accent,
        start: hero.start,
        end: hero.end,
        animation: "stamp",
        enter: 0.13,
      };
    }
    if (band || (form === "giant" && !kit)) {
      // The old price at display size, struck, until the band (or the giant numeral) lands on it (canta, shot 4).
      if (old && c.l2?.timing && at.landing - at.start >= 0.3) {
        out.bigOld = styledText(c.oldPrice, at.start, at.landing, hero.y, {
          font: LABEL_FACE,
          size: fitLine(c.oldPrice, LABEL_FACE, 0, false, SZ(c, 0.17), SIZE_FLOOR),
          animation: "cut",
          strike: true,
          color: plainColor,
        });
        old.start = hero.start;
      }
    }
    if (seal) Object.assign(out, sealParts(c, { start: r4(savingAt), end: at.end, ...sealAt, width: sealW }));
    return out;
  }
}

/**
 * The saving as a seal (7.2, Social, December): an accent disc turned 12 degrees, the figure ("%18")
 * in the NUMBER face over the rest of the line ("İNDİRİM"), on the old price's row above the numeral.
 * (Under the numeral it lay on the product: the jar's neck, the bag's corner.)
 */
function sealParts(c: LookContext, at: { start: number; end: number; x: number; y: number; width: number }): Pick<PriceTexts, "saving" | "sealLine" | "shapes"> {
  const { pal } = c, num = numberFace("social", c.s4 && !c.layout.box);
  if (at.start >= at.end - 0.4) return { saving: null };
  const figure = (/[-−]?\s?%?\s?\d+\s?%?/.exec(c.saving)?.[0] ?? c.saving).trim();
  const rest = c.saving.replace(figure, "").trim();
  const { x, y, width } = at, radius = (width / 2) * perH(c);
  const rot = -12, a = (rot * Math.PI) / 180;
  const fit = (text: string, font: FontStyle, tracking: number, max: number, room: number) =>
    largest(max, SIZE_FLOOR, (s) => boxWidth(probe(text, s, { font, tracking, fill: "" })) <= room);
  // A point `d` frame heights below the disc's centre, in the disc's own turned frame.
  const at2 = (d: number) => ({ x: r4(x - (d / perH(c)) * Math.sin(a)), y: r4(y + d * Math.cos(a)) });
  const style = { animation: "pop" as const, color: pal.onAccent, rotation: rot };
  const big = styledText(figure, at.start, at.end, 0, { font: num.font, tracking: num.tracking, size: fit(figure, num.font, num.tracking, 0.085, width * 0.62), ...style });
  const small = rest ? styledText(rest, at.start, at.end, 0, { font: LABEL_FACE, size: fit(rest, LABEL_FACE, 0, 0.042, width * 0.76), ...style }) : null;
  // Two lines share the disc: the figure above its centre, the word under it.
  const up = small ? -0.3 * radius : 0;
  Object.assign(big, at2(up));
  if (small) Object.assign(small, at2(up + (0.62 * big.size + 0.6 * small.size) * perH(c)));
  const disc: ProductShape = { kind: "disc", x, y, width, height: width, rotation: rot, color: pal.accent, start: at.start, end: at.end, animation: "pop", enter: 0.27 };
  return { saving: big, sealLine: small, shapes: [disc] };
}

/** The price chip (7.3): a label pill top-right, for the stretches the hook and the hero leave empty. */
export function chip(c: LookContext, start: number, end: number): ProductText {
  const t = styledText(c.price, start, end, Y(c, ZONE.chipY), {
    font: LABEL_FACE,
    size: fitLine(c.price, LABEL_FACE, 0, true, SZ(c, SIZES.chip), SIZE_FLOOR),
    // (the renderer's own 0.5 s fade, and December's 0.27 s pop, left the chip half-transparent in sampled frames: it stands whole at once)
    animation: "cut",
    fill: c.pal.accent,
    color: c.pal.onAccent,
  });
  const b = boxOf(t, c.layout, c.logo);
  t.x = r4(1 - ZONE.side - b.w / 2);
  if (c.layout.box) t.y = r4(Math.max(t.y, c.layout.top + b.h / 2));
  return t;
}

/**
 * A seller line as a plate in a band the picture leaves free (12, F2): "top" under the chip's row,
 * "low" in the lower third. `ground` null = over a photo.
 */
export function captionPlate(c: LookContext, text: string, start: number, end: number, zone: "top" | "low", ground: string | null): ProductText {
  return styledText(text, start, end, Y(c, zone === "top" ? 0.21 : 0.71), {
    font: LABEL_FACE,
    size: fitLine(text, LABEL_FACE, 0, true, SZ(c, 0.05), SIZE_FLOOR),
    animation: "pop",
    ...pillOn(ground, c.pal.ink, c.pal.cream, c.pal, 2.2),
  });
}

// MARK: Scenes (7.2, 10.4)

const K = (t: number, x: number, y: number, scale: number, rotation = 0, ease: ProductKey["ease"] = "linear", yaw = 0): ProductKey => ({
  t: r4(t),
  x: r4(x),
  y: r4(y),
  scale: r4(scale),
  rotation,
  opacity: 1,
  yaw,
  ease,
});
const CUT = { kind: "cut", duration: 0 } as const;

/** The product's zone between `top` and the foot of the product zone: its centre and the scale that fills it. */
export function productZone(c: LookContext, top: number, max = 0.44): { y: number; scale: number } {
  // A tall product is narrow: it gets 0.38 H where the type leaves less, and may stand down to 0.86
  // (its base may enter the platform's zone; a text may not).
  const bottom = c.slim
    ? Math.max(Y(c, ZONE.productBottom), Math.min(Y(c, 0.88), top + 0.5))
    : c.tall
      ? Math.max(Y(c, ZONE.productBottom), Math.min(Y(c, 0.86), top + 0.38))
      : Y(c, ZONE.productBottom);
  const room = Math.max(0.12, bottom - top);
  const scale = r4(Math.min(max, room, c.heroCap ?? max));
  return { y: r4(top + room / 2), scale };
}

/** Scene H (10.4): the cut-out on the family's hook ground under the name stack. */
export function hookScene(
  c: LookContext,
  at: { start: number; end: number; image: string; ground: ProductBackground; top: number; cutId: string },
): ProductScene {
  const len = at.end - at.start, fam = c.look.family;
  const { y, scale: zone } = productZone(c, at.top);
  // The rest pose leaves the 3 % the linear move adds.
  const s = zone / 1.03;
  let keys: ProductKey[];
  if (at.cutId === "kutu")
    keys = [K(0, 0.5, Math.min(0.9, y + 0.14), 0.92 * s), K(Math.min(0.5, len / 2), 0.5, y, s, 0, "back"), K(len, 0.5, y, 1.03 * s)];
  else if (fam === "quiet" && at.cutId !== "detay")
    keys = [K(0, 0.5, y, 0.96 * s, 0, "linear", at.cutId === "sakin-luks" ? -10 : -14), K(len, 0.5, y, s)];
  else if (fam === "social")
    keys = at.cutId === "pop"
      ? [K(0, 0.5, y, 0.5 * s), K(Math.min(0.25, len / 2), 0.5, y, s, 0, "back"), K(len, 0.5, y, s, 2)]
      : [K(0, 0.5, y, 0.9 * s, -4), K(Math.min(0.2, len / 3), 0.5, y - 0.015, 0.9 * s, -4, "out"), K(Math.min(0.43, len / 2), 0.5, y, 0.9 * s, -4, "back"), K(len, 0.5, y, 0.93 * s, -1)];
  else
    keys = [K(0, 0.5, y, 0.97 * s, -3), K(Math.min(0.45, len / 2), 0.5, y, s, -1.5, "out"), K(len, 0.5, y, 1.03 * s, 1.5)];
  return { start: at.start, image: at.image, mode: "cutout", keys, transition: { ...CUT }, background: at.ground };
}

/** Scene P (7.2): the product under the price, moving the family's way. */
export function priceScene(
  c: LookContext,
  at: {
    start: number;
    end: number;
    landing: number;
    image: string;
    ground: ProductBackground;
    top: number;
    join?: "flash";
    /** A tall product: its zone starts right under the type (the price sits high in its band), and it may fill it. */
    high?: boolean;
    /** A second move half way through the scene (Social): the product slides left and tilts over to the other side. */
    again?: boolean;
  },
): ProductScene {
  const len = at.end - at.start, fam = c.look.family;
  const under = at.top + GAP.product * c.layout.tall;
  const zoneTop = at.high ? under : Math.max(Y(c, ZONE.productTop), under);
  const { y, scale: s } = productZone(c, zoneTop, at.high ? 0.44 : 0.4);
  let keys: ProductKey[];
  if (fam === "retail")
    // It arrives from below while the old price is read.
    keys = [K(0, 0.5, Math.max(y, Math.min(0.95, y + 0.27, 0.985 - (1.03 * s) / 2)), s, 12), K(Math.min(0.47, len / 2), 0.5, y, s, 5, "out"), K(len, 0.53, y, s, 1)];
  else if (fam === "quiet")
    keys = [K(0, 0.5, y, s, 0, "linear", -8), K(len, 0.5, y, s / 1.12, 0, "out", 4)];
  else {
    const hop = at.landing - at.start;
    keys = [K(0, 0.5, y, 0.6 * s, -4), K(Math.min(0.33, len / 3), 0.5, y, s, -4, "back")];
    if (hop > 0.4 && hop + 0.3 < len) keys.push(K(hop - 0.02, 0.5, y, s, -4), K(hop, 0.5, y - 0.015, s, -4), K(hop + 0.23, 0.5, y, s, -4, "back"));
    let moved = false;
    if (at.again && len > 2) {
      // Three poses the eye can tell apart in sampled frames: centre, then far left tilted over, then far right tilted back.
      const last = keys[keys.length - 1].t;
      const t2 = r4(Math.max(last + 0.1, 0.34 * len)), t3 = r4(Math.max(t2 + 0.5, 0.64 * len));
      if (t3 + 0.25 < len) {
        keys.push(K(t2 - 0.02, 0.5, y, s, -4), K(t2 + 0.2, 0.3, y, s, 8, "back"), K(t3 - 0.02, 0.3, y, s, 8), K(t3 + 0.2, 0.7, y, s * 0.94, -8, "back"), K(len, 0.69, y, s * 0.94, -6));
        moved = true;
      }
    }
    if (!moved) keys.push(K(len, 0.5, y, s, -1));
  }
  return {
    start: at.start,
    image: at.image,
    mode: "cutout",
    keys,
    transition: at.join === "flash" ? { kind: "flash", duration: 0 } : { ...CUT },
    background: at.ground,
  };
}

/**
 * karusel's second price pose, a hard cut at the scene's middle (a slide of the product did not read
 * in sampled frames): another ground, the product on the left, tilted over.
 */
export function priceBeatScene(
  c: LookContext,
  at: { start: number; end: number; image: string; ground: ProductBackground; top: number; high?: boolean },
): ProductScene {
  const len = at.end - at.start;
  const under = at.top + GAP.product * c.layout.tall;
  const { y, scale: s } = productZone(c, at.high ? under : Math.max(Y(c, ZONE.productTop), under), at.high ? 0.44 : 0.4);
  const keys = [K(0, 0.34, y, s, 9), K(Math.min(0.3, len / 3), 0.34, y, s, 7, "back"), K(len, 0.36, y, s, 5)];
  return { start: at.start, image: at.image, mode: "cutout", keys, transition: { ...CUT }, background: at.ground };
}

// MARK: The ladder (6)

export type LadderParts = {
  hook: HookTexts | null;
  price: PriceTexts | null;
  end: { name: ProductText | null; name2?: ProductText | null; price: ProductText | null; cta: ProductText | null; old: ProductText | null };
  /** Chips for the empty stretches before the end card, longest first. */
  chips: ProductText[];
  /** The cut's own texts (cell prices, strobe letters, captions), in order. */
  own: ProductText[];
  /**
   * The texts of the cut's own device (13): vitrin's plate, kaydirma's numbers, kanit's label,
   * neden's numerals and reasons. They come after the sixth place; `deviceFirst` (neden's reasons,
   * which are the film) puts them before it.
   */
  device?: ProductText[];
  deviceFirst?: boolean;
  duration: number;
  /** Where the end card starts. */
  endAt: number;
  /** The cut is about the struck old price (fiyat): it takes the sixth place before the chip. */
  oldFirst?: boolean;
  /** The sixth-place rule decided by the caller (a stage film counts its old price as a word on screen). */
  chipFirst?: boolean;
  /** The chip is the film's price from frame 0 (karusel, 13): it comes before the kicker too. */
  chipLead?: boolean;
  /** December (16): a plain text's copies in the type colour of each later ground it stands on (the palette flip). */
  flips?: ProductText[];
};

/**
 * The texts of a film in ladder order, cut at `cap` (6): name, hero price, end name, end price,
 * call line; then the sixth place (kicker or badge first; else the chip when the hook and the
 * hero leave more than 10 % of the film without a word, else the old price); then the rest.
 */
export function ladder(p: LadderParts, cap: number): ProductText[] {
  const two = (p.hook?.name.length ?? 0) > 1;
  const order: (ProductText | null | undefined)[] = [
    p.hook?.name[0],
    // A name set as two items is one message: both or neither (the builder only splits it at 12 texts).
    two ? p.hook?.name[1] : null,
    p.price?.hero,
    p.end.name,
    // (the side-by-side card's second name line: one message with the first, split only at 12 texts)
    p.end.name2,
    p.end.price,
    p.end.cta,
    p.chipLead ? p.chips[0] : null,
    p.hook?.kicker,
  ];
  const covered =
    (p.hook?.name[0] ? p.hook.name[0].end - p.hook.name[0].start : 0) +
    (p.price ? p.price.hero.end - p.price.hero.start : 0) +
    (p.duration - p.endAt);
  const chipFirst = !p.chipLead && (p.chipFirst ?? (!p.oldFirst && p.duration - covered > 0.1 * p.duration && p.chips.length > 0));
  const old = p.price?.old;
  const device = p.device ?? [];
  if (p.deviceFirst) order.push(...device);
  order.push(chipFirst ? p.chips[0] : old);
  if (!p.deviceFirst) order.push(...device);
  order.push(chipFirst ? old : p.chipLead ? null : p.chips[0]);
  order.push(p.price?.saving, p.price?.sealLine, p.price?.bigOld, ...(p.flips ?? []), ...p.chips.slice(1), p.hook?.early, p.end.old, ...p.own);
  return order.filter((t): t is ProductText => !!t).slice(0, Math.max(0, cap));
}
