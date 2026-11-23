/**
 * "Dergi kapağı" (magazine cover): a huge one-word title sits BEHIND the person or product, a
 * small italic kicker above it, a tracked caption, the price and a vertical spine around it.
 * One design, two outputs from one builder: a 4:5 still (time COVER_STILL_TIME) and an 8 s
 * Reel (9:16 or 4:5) with a slow push-in while the title drifts sideways behind the subject.
 *
 * Pure (Node runs it in dergi-kapagi.test.mjs): the subject mask itself is made on the phone
 * (product.ts makeSubjectMask); this file only places things from its measurements
 * (`SubjectInfo.grid`, `luma`, `top`...). Two subject sources, one template:
 *  - "photo": the seller's photo is the only scene (`scene.mask` set, texts with `behind`),
 *  - "product": the cut-out PNG on a paper backdrop (single-product path), the title behind it.
 * Needs the next native build (`hasSubjectMask()` gates the template; never call this without it).
 * Layout maths follows docs/superpowers/specs/2026-11-24-dergi-kapagi.md section 5.
 */
import {
  LIMITS,
  upperTr,
  type AspectRatio,
  type ProductKey,
  type ProductQuality,
  type ProductText,
  type ProductVideoSpec,
} from "../product-templates.ts";
import type { SubjectInfo } from "../product.ts";
import { luminance, textWidth } from "./build.ts";

/** Length of the cover Reel (the engine's minimum; see the spec, section 1). */
export const COVER_DURATION = 8;
/** The moment of the 4:5 still (every text is fully in). */
export const COVER_STILL_TIME = 4;
/** Plain-background signal: the Ürün mode needs the colour method and at least this much. */
export const PLAIN_EDGE_MIN = 0.85;

export type CoverMode = "photo" | "product";
export type CoverWarning = "multi" | "lowRes" | "softEdges" | "front" | "noSubject";

export type CoverInput = {
  /** The seller's photo (file uri). */
  photo: string;
  /** Product mode: the cut-out PNG (file uri). */
  cutout?: string | null;
  /** Upright pixel size of the original photo (for the lowRes warning); default the mask's size. */
  photoSize?: { width: number; height: number };
  /** Pixel size of the cut-out (product mode); default square. */
  cutoutSize?: { width: number; height: number };
  /** The big word ("ELBİSE", the seller's brand). */
  title: string;
  /** The small italic line above it; default "Yeni sezon". */
  kicker?: string;
  /** Tracked small-caps line; default the month and year, else "YENİ KOLEKSİYON". */
  caption?: string;
  price?: string;
  /** Reel only. */
  cta?: string;
  /** The seller's brand (spine and a title fallback). */
  brand?: string;
  ratio: AspectRatio;
  mode: CoverMode;
  /** The photo came from AI Sahne: the kicker says so (Meta AI label). */
  aiPhoto?: boolean;
  /** For the caption and the spine's year. */
  date?: Date | null;
  quality?: ProductQuality;
  music?: { uri: string; volume: number } | null;
  watermark?: boolean;
  /** "impact" (Anton, default) or "elegant" (Playfair Bold). */
  titleFont?: "impact" | "elegant";
};

export type CoverLayout = {
  layout: "behind" | "front";
  mode: CoverMode;
  /** Photo scale (zoom) and photo point y at the frame centre (photo mode). */
  zoom: number;
  fy: number;
  /** The subject's top edge in the frame (fraction of the frame height). */
  subjectTop: number;
  titleY: number;
  /** The spec's `size` and `fitWidth` for the title. */
  titleSize: number;
  titleFit: number;
  /** Estimated cap height (fraction of the frame height) and the title's box in the frame. */
  capH: number;
  titleBox: { x0: number; x1: number; y0: number; y1: number };
  /** Share of the title box the subject covers (0...1). */
  occlusion: number;
  ink: string;
  shadow: boolean;
  warnings: CoverWarning[];
};

export const KREM = "#F4EDE2";
export const BORDO = "#6E1F2A";
export const KAHVE = "#3A2A20";
const INKS = [KREM, BORDO, KAHVE] as const;
/** The paper backdrop of the product mode. */
const PAPER = { top: "#EFE6D8", bottom: "#DCCFBC", glow: "#F7F0E4" } as const;
const PAPER_LUMA = 0.88;

/** Frame height / width. */
const ASPECT: Record<AspectRatio, number> = { "9:16": 16 / 9, "4:5": 1.25, "1:1": 1 };

type Slot = { x: number; y: number; size: number };
type Slots = {
  safeTop: number;
  safeBottom: number;
  subjectTop: number;
  fitWidth: number;
  titleCap: number;
  kickerSize: number;
  caption: Slot;
  price: Slot;
  spine: Slot;
  cta: Slot | null;
  /** Product mode: lowest edge of the product. */
  productBottom: number;
};

const SLOTS: Record<AspectRatio, Slots> = {
  "4:5": {
    safeTop: 0.05,
    safeBottom: 0.95,
    subjectTop: 0.2,
    fitWidth: 0.9,
    titleCap: 0.36,
    kickerSize: 0.034,
    caption: { x: 0.22, y: 0.945, size: 0.022 },
    price: { x: 0.8, y: 0.945, size: 0.03 },
    spine: { x: 0.045, y: 0.5, size: 0.02 },
    cta: { x: 0.5, y: 0.88, size: 0.03 },
    productBottom: 0.84,
  },
  "9:16": {
    safeTop: 0.12,
    safeBottom: 0.76,
    subjectTop: 0.24,
    fitWidth: 0.88,
    titleCap: 0.34,
    kickerSize: 0.03,
    caption: { x: 0.5, y: 0.74, size: 0.024 },
    price: { x: 0.5, y: 0.7, size: 0.034 },
    spine: { x: 0.05, y: 0.45, size: 0.022 },
    cta: { x: 0.5, y: 0.66, size: 0.032 },
    productBottom: 0.62,
  },
  "1:1": {
    safeTop: 0.05,
    safeBottom: 0.95,
    subjectTop: 0.18,
    fitWidth: 0.86,
    titleCap: 0.3,
    kickerSize: 0.03,
    caption: { x: 0.22, y: 0.95, size: 0.022 },
    price: { x: 0.8, y: 0.95, size: 0.03 },
    spine: { x: 0.04, y: 0.5, size: 0.018 },
    cta: null,
    productBottom: 0.84,
  },
};

const MONTHS = [
  "OCAK",
  "ŞUBAT",
  "MART",
  "NİSAN",
  "MAYIS",
  "HAZİRAN",
  "TEMMUZ",
  "AĞUSTOS",
  "EYLÜL",
  "EKİM",
  "KASIM",
  "ARALIK",
] as const;

const r4 = (n: number) => Math.round(n * 10000) / 10000;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Occlusion the title may have behind the subject; soft depth edges get less. */
export const OCCLUSION = { min: 0.08, max: 0.35, maxSoft: 0.2 } as const;
const GRID = { cols: 16, rows: 20 } as const;

// MARK: Coordinate mapping (must match ProductRenderer.photoPlacement with roll 0)

export type View = { zoom: number; x: number; y: number };
type Dims = { iw: number; ih: number; W: number; H: number };

function placement(d: Dims, v: View) {
  const fill = Math.max(d.W / d.iw, d.H / d.ih) * v.zoom;
  const w = d.iw * fill,
    h = d.ih * fill;
  const x0 = Math.min(0, Math.max(d.W - w, d.W / 2 - v.x * w));
  const y0 = Math.min(0, Math.max(d.H - h, d.H / 2 - v.y * h));
  return { w, h, x0, y0 };
}

/** A photo point (fractions) as a frame point (fractions of the frame width and height). */
export function photoToFrame(
  photo: { width: number; height: number },
  frame: { width: number; height: number },
  view: View,
  p: { x: number; y: number },
): { x: number; y: number } {
  const d = { iw: photo.width, ih: photo.height, W: frame.width, H: frame.height };
  const m = placement(d, view);
  return { x: (m.x0 + p.x * m.w) / d.W, y: (m.y0 + p.y * m.h) / d.H };
}

/** The inverse of `photoToFrame`. */
export function frameToPhoto(
  photo: { width: number; height: number },
  frame: { width: number; height: number },
  view: View,
  f: { x: number; y: number },
): { x: number; y: number } {
  const d = { iw: photo.width, ih: photo.height, W: frame.width, H: frame.height };
  const m = placement(d, view);
  return { x: (f.x * d.W - m.x0) / m.w, y: (f.y * d.H - m.y0) / m.h };
}

// MARK: Measuring

type Box = { x0: number; x1: number; y0: number; y1: number };

/** Mean of the grid cells under `box` (photo fractions), weighted by overlap; 0 outside the photo. */
export function gridShare(grid: readonly number[], box: Box): number {
  let sum = 0,
    area = 0;
  forCells(box, (i, w) => {
    sum += (Number.isFinite(grid[i]) ? grid[i] : 0) * w;
    area += w;
  });
  return area > 0 ? sum / area : 0;
}

/** Mean luma of the non-subject pixels under `box`; 0.5 when nothing is known. */
export function gridLuma(grid: readonly number[], luma: readonly number[], box: Box): number {
  let sum = 0,
    weight = 0;
  forCells(box, (i, w) => {
    const l = luma[i];
    if (!Number.isFinite(l) || l < 0) return;
    const free = w * (1 - clamp(Number.isFinite(grid[i]) ? grid[i] : 0, 0, 1));
    sum += l * free;
    weight += free;
  });
  return weight > 1e-9 ? sum / weight : 0.5;
}

function forCells(box: Box, visit: (index: number, overlap: number) => void): void {
  const x0 = clamp(Math.min(box.x0, box.x1), 0, 1),
    x1 = clamp(Math.max(box.x0, box.x1), 0, 1),
    y0 = clamp(Math.min(box.y0, box.y1), 0, 1),
    y1 = clamp(Math.max(box.y0, box.y1), 0, 1);
  for (let row = 0; row < GRID.rows; row++) {
    const oy = Math.min(y1, (row + 1) / GRID.rows) - Math.max(y0, row / GRID.rows);
    if (oy <= 0) continue;
    for (let col = 0; col < GRID.cols; col++) {
      const ox = Math.min(x1, (col + 1) / GRID.cols) - Math.max(x0, col / GRID.cols);
      if (ox > 0) visit(row * GRID.cols + col, ox * oy);
    }
  }
}

/** Contrast (WCAG) of an ink against a gray backdrop given as mean luma 0...1 (gamma encoded). */
export function inkContrast(ink: string, luma: number): number {
  const back = Math.pow(clamp(luma, 0, 1), 2.2);
  const a = luminance(ink);
  return (Math.max(a, back) + 0.05) / (Math.min(a, back) + 0.05);
}

/**
 * The first of krem, bordo and kahve with at least 3:1 (large type) on a backdrop of mean `luma`;
 * none: krem with a soft shadow.
 */
export function pickInk(luma: number): { ink: string; shadow: boolean } {
  for (const ink of INKS) if (inkContrast(ink, luma) >= 3) return { ink, shadow: false };
  return { ink: KREM, shadow: true };
}

/** Which mode a photo gets: Ürün on a plain backdrop (any method but person) with a cut-out. */
export function coverMode(
  subject: Pick<SubjectInfo, "method" | "plainEdge"> | null,
  hasCutout: boolean,
): CoverMode {
  return hasCutout && !!subject && subject.method !== "person" && subject.plainEdge >= PLAIN_EDGE_MIN
    ? "product"
    : "photo";
}

// MARK: Layout

type Subject = {
  /** Top edge of the subject in the frame (fraction of the frame height). */
  top: number;
  /** Share of a frame box (fractions of the frame) the subject covers. */
  share: (box: Box) => number;
  /** Mean luma of the backdrop under a frame box. */
  backdrop: (box: Box) => number;
};

function cleanText(text: string | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim().slice(0, LIMITS.maxTextLength);
}

/** The title as it is set: Turkish upper case, never longer than the text limit. */
export function coverTitle(input: Pick<CoverInput, "title" | "brand">): string {
  return upperTr(cleanText(input.title) || cleanText(input.brand) || "KOLEKSİYON");
}

/** Title width and cap height for `fit`, as the renderer will lay it out (estimated). */
function titleMetrics(title: string, font: "impact" | "elegant", fit: number, cap: number, aspect: number) {
  const em = textWidth(title, 1, font, 0);
  const size = em > 0 ? Math.min(cap, fit / em) : cap;
  const width = Math.min(fit, em * size);
  return { size, width, capH: (0.72 * size) / aspect };
}

/** Best zoom and photo point so the subject's top edge lands at `target` in the frame. */
export function pickView(
  photo: { width: number; height: number },
  frame: { width: number; height: number },
  top: number,
  target: number,
): { view: View; error: number } {
  let best: { view: View; error: number } | null = null;
  for (let step = 0; step <= 15; step++) {
    const zoom = 1 + step / 100;
    const d = { iw: photo.width, ih: photo.height, W: frame.width, H: frame.height };
    const h = d.ih * Math.max(d.W / d.iw, d.H / d.ih) * zoom;
    // y0 that puts `top` at `target`, kept where the photo still covers the frame.
    const y0 = clamp(target * d.H - top * h, d.H - h, 0);
    const y = clamp((d.H / 2 - y0) / h, 0, 1);
    const view = { zoom, x: 0.5, y };
    const error = Math.abs(photoToFrame(photo, frame, view, { x: 0.5, y: top }).y - target);
    if (!best || error < best.error - 0.005) best = { view, error };
  }
  return best as { view: View; error: number };
}

/**
 * Places the title: the subject's top edge sits 40 % down the cap height, then the title moves
 * up (and narrows) while the subject hides too much of it; whatever it cannot place goes to the
 * front. Returns the chosen numbers (see CoverLayout).
 */
function placeTitle(
  slots: Slots,
  aspect: number,
  title: string,
  font: "impact" | "elegant",
  subject: Subject,
  maxOcclusion: number,
): { titleY: number; fit: number; box: Box; capH: number; size: number; occlusion: number } | null {
  const boxOf = (y: number, m: ReturnType<typeof titleMetrics>): Box => ({
    x0: 0.5 - m.width / 2,
    x1: 0.5 + m.width / 2,
    y0: y - m.capH / 2,
    y1: y + m.capH / 2,
  });
  for (let fit = slots.fitWidth; fit >= 0.7 - 1e-9; fit -= 0.05) {
    const m = titleMetrics(title, font, fit, slots.titleCap, aspect);
    const room = slots.safeTop + 0.05 + m.capH / 2;
    let y = Math.max(subject.top + 0.1 * m.capH, room);
    let occ = subject.share(boxOf(y, m));
    while (occ > maxOcclusion && y - 0.01 >= room - 1e-9) {
      y -= 0.01;
      occ = subject.share(boxOf(y, m));
    }
    if (occ <= maxOcclusion) {
      // Too little hidden: lower the title a little so the subject really covers it.
      for (let k = 0; k < 6 && occ < OCCLUSION.min; k++) {
        y += 0.01;
        occ = subject.share(boxOf(y, m));
      }
      if (occ > maxOcclusion) y -= 0.01;
      const box = boxOf(y, m);
      return { titleY: r4(y), fit: r4(fit), box, capH: m.capH, size: m.size, occlusion: subject.share(box) };
    }
  }
  return null;
}

/** The view and the title position for one subject; shared by the photo and the product mode. */
export function coverLayout(input: CoverInput, subject: SubjectInfo | null): CoverLayout {
  const slots = SLOTS[input.ratio];
  const aspect = ASPECT[input.ratio];
  const frame = { width: 1, height: aspect };
  const font = input.titleFont ?? "impact";
  const title = coverTitle(input);
  const warnings: CoverWarning[] = [];
  const product = input.mode === "product" && !!input.cutout;
  const mode: CoverMode = product ? "product" : "photo";

  let view: View = { zoom: 1, x: 0.5, y: 0.5 };
  let source: Subject | null = null;
  let front = false;
  let softEdges = false;
  let lowRes = false;

  if (product) {
    const size = input.cutoutSize ?? { width: 1000, height: 1000 };
    const pa = size.width / Math.max(1, size.height);
    const scale = clamp(Math.min(0.55, slots.productBottom - slots.subjectTop), 0.2, 0.55);
    const fit = Math.min(1, 0.9 / Math.max(1e-6, scale * aspect * pa));
    const h = scale * fit,
      w = h * aspect * pa;
    const top = slots.subjectTop;
    const rect: Box = { x0: 0.5 - w / 2, x1: 0.5 + w / 2, y0: top, y1: top + h };
    view = { zoom: 1, x: 0.5, y: top + h / 2 };
    source = {
      top,
      share: (b) => {
        const area = (b.x1 - b.x0) * (b.y1 - b.y0);
        const ox = Math.min(b.x1, rect.x1) - Math.max(b.x0, rect.x0);
        const oy = Math.min(b.y1, rect.y1) - Math.max(b.y0, rect.y0);
        return area > 0 && ox > 0 && oy > 0 ? (ox * oy) / area : 0;
      },
      backdrop: () => PAPER_LUMA,
    };
    // The product is drawn this many pixels wide at 1080 px against its own width.
    lowRes = (w * 1080) / Math.max(1, size.width) > 1.6;
  } else if (subject) {
    const photo = { width: subject.width, height: subject.height };
    const picked = pickView(photo, frame, subject.top, slots.subjectTop);
    view = picked.view;
    const toFrame = (p: { x: number; y: number }) => photoToFrame(photo, frame, view, p);
    const toPhoto = (f: { x: number; y: number }) => frameToPhoto(photo, frame, view, f);
    const top = toFrame({ x: 0.5, y: subject.top }).y;
    const toPhotoBox = (b: Box): Box => {
      const a = toPhoto({ x: b.x0, y: b.y0 }),
        c = toPhoto({ x: b.x1, y: b.y1 });
      return { x0: a.x, x1: c.x, y0: a.y, y1: c.y };
    };
    source = {
      top,
      share: (b) => gridShare(subject.grid, toPhotoBox(b)),
      backdrop: (b) => gridLuma(subject.grid, subject.luma, toPhotoBox(b)),
    };
    softEdges = subject.method === "depth";
    if (subject.instances >= 2) warnings.push("multi");
    // Front layout: the head is at the top edge, the subject fills the frame, a crowd.
    if (top < 0.04 || subject.coverage > 0.8 || subject.instances >= 4) front = true;
    const orig = input.photoSize ?? photo;
    // At 1080 px wide, with the Reel's push-in (10 %) at its end.
    lowRes = Math.max(1080 / orig.width, (1080 * aspect) / orig.height) * view.zoom * 1.1 > 1.6;
  } else {
    front = true;
    warnings.push("noSubject");
  }

  if (lowRes) warnings.push("lowRes");
  if (softEdges && !front) warnings.push("softEdges");

  let placed: ReturnType<typeof placeTitle> = null;
  if (source && !front)
    placed = placeTitle(slots, aspect, title, font, source, softEdges ? OCCLUSION.maxSoft : OCCLUSION.max);
  if (!placed) front = true;

  let result: CoverLayout;
  if (front || !placed) {
    // Title in the top band, in front, with a soft shadow so nothing hides it.
    const m = titleMetrics(title, font, slots.fitWidth, slots.titleCap, aspect);
    const y = r4(slots.safeTop + 0.05 + m.capH / 2);
    const box: Box = { x0: 0.5 - m.width / 2, x1: 0.5 + m.width / 2, y0: y - m.capH / 2, y1: y + m.capH / 2 };
    const luma = source ? source.backdrop(box) : 0.5;
    result = {
      layout: "front",
      mode,
      zoom: view.zoom,
      fy: r4(view.y),
      subjectTop: source ? r4(source.top) : 0,
      titleY: y,
      titleSize: r4(m.size),
      titleFit: slots.fitWidth,
      capH: m.capH,
      titleBox: box,
      occlusion: 0,
      ink: pickInk(luma).ink,
      shadow: true,
      warnings: warnings.includes("noSubject") ? warnings.filter((w) => w !== "softEdges") : warnings,
    };
    if (!result.warnings.includes("front")) result.warnings.push("front");
  } else {
    const ink = pickInk((source as Subject).backdrop(placed.box));
    result = {
      layout: "behind",
      mode,
      zoom: view.zoom,
      fy: r4(view.y),
      subjectTop: r4((source as Subject).top),
      titleY: placed.titleY,
      titleSize: r4(placed.size),
      titleFit: placed.fit,
      capH: placed.capH,
      titleBox: placed.box,
      occlusion: placed.occlusion,
      ink: ink.ink,
      shadow: ink.shadow,
      warnings,
    };
  }
  return result;
}

// MARK: Spec

/** The title's `size` the spec carries: the cap; the renderer shrinks it to `fitWidth`. */
function textSpec(
  text: string,
  start: number,
  end: number,
  y: number,
  size: number,
  extra: Partial<ProductText>,
): ProductText {
  return {
    text,
    start,
    end,
    y: r4(y),
    size: r4(size),
    weight: "bold",
    color: KREM,
    fill: "",
    animation: "fade",
    ...extra,
  };
}

export type CoverBuild = {
  spec: ProductVideoSpec & { ratio: AspectRatio };
  layout: "behind" | "front";
  mode: CoverMode;
  warnings: CoverWarning[];
  details: CoverLayout;
};

/**
 * The still (`motion: false`, show it at COVER_STILL_TIME) or the 8 s Reel (`motion: true`) of a
 * cover. `subject` comes from `makeSubjectMask`; null (nothing separated) builds the front layout.
 * Product mode needs `input.cutout`; without it the photo mode is built.
 */
export function buildCoverSpec(
  input: CoverInput,
  subject: SubjectInfo | null,
  options: { motion: boolean },
): CoverBuild {
  const motion = options.motion;
  const ratio = input.ratio;
  const slots = SLOTS[ratio];
  const duration = COVER_DURATION;
  const details = coverLayout(input, subject);
  const behind = details.layout === "behind";
  const product = details.mode === "product";
  const font = input.titleFont ?? "impact";
  const title = coverTitle(input);
  const ink = details.ink;
  const dark = ink === KREM;
  const year = input.date ? String(input.date.getFullYear()) : "";
  const word = cleanText(input.brand) ? upperTr(cleanText(input.brand)) : title;

  const texts: ProductText[] = [];
  // The kicker sits a fixed gap above the title's cap top.
  const capTop = details.titleBox.y0;
  const kickerY = Math.max(slots.safeTop + 0.017, capTop - 0.035);
  const kicker =
    cleanText(input.kicker) || (input.aiPhoto === true ? "Yapay zekâ ile" : "Yeni sezon");
  texts.push(
    textSpec(title, motion ? 0.4 : 0, duration, details.titleY, details.titleSize, {
      weight: "heavy",
      color: ink,
      font,
      animation: motion ? "drift" : "fade",
      // The drift moves the title by +-0.08 W: a wide title would leave the frame at the Reel's ends.
      fitWidth: motion ? Math.min(details.titleFit, slots.fitWidth - 0.16) : details.titleFit,
      behind,
      ...(details.shadow ? { shadow: 0.4 } : {}),
    }),
  );
  texts.push(
    textSpec(kicker, motion ? 1.2 : 0, duration, kickerY, slots.kickerSize, {
      weight: "regular",
      color: ink,
      font: "italic",
      animation: motion ? "rise" : "fade",
    }),
  );
  const caption =
    cleanText(input.caption) ||
    (input.date ? `${MONTHS[input.date.getMonth()]} ${year}` : "YENİ KOLEKSİYON");
  texts.push(
    textSpec(upperTr(caption), motion ? 1.8 : 0, duration, slots.caption.y, slots.caption.size, {
      color: ink,
      font: "modern",
      tracking: 0.18,
      x: slots.caption.x,
    }),
  );
  texts.push(
    textSpec(
      year ? `${word.slice(0, 28)} · ${year}` : word.slice(0, 28),
      motion ? 2.2 : 0,
      duration,
      slots.spine.y,
      slots.spine.size,
      { color: ink, font: "modern", tracking: 0.25, x: slots.spine.x, rotation: -90 },
    ),
  );
  const price = cleanText(input.price);
  if (price)
    texts.push(
      textSpec(price, motion ? 3 : 0, duration, slots.price.y, slots.price.size, {
        color: dark ? KREM : BORDO,
        font: "modern",
        animation: motion ? "pop" : "fade",
        x: slots.price.x,
      }),
    );
  const cta = cleanText(input.cta);
  if (motion && cta && slots.cta)
    texts.push(
      textSpec(cta, 6, duration, slots.cta.y, slots.cta.size, {
        color: ink,
        font: "modern",
        tracking: 0.12,
        animation: "rise",
        x: slots.cta.x,
      }),
    );

  const key = (t: number, scale: number, x: number, y: number): ProductKey => ({
    t,
    x,
    y,
    scale,
    rotation: 0,
    opacity: 1,
    yaw: 0,
    ease: "inOut",
  });
  const common = {
    quality: input.quality ?? ("1080p" as ProductQuality),
    duration,
    fps: 30 as const,
    bitrate: "high" as const,
    reflection: false,
    sweeps: [],
    sparkles: null,
    texts,
    watermark: input.watermark === true,
    music: input.music ?? null,
    relief: 0,
    ratio,
    shots: [],
  };
  if (product) {
    // Ürün mode: the single-product path. The title is drawn between the paper and the product.
    const size = input.cutoutSize ?? { width: 1000, height: 1000 };
    const aspect = ASPECT[ratio];
    const pa = size.width / Math.max(1, size.height);
    const scale = clamp(Math.min(0.55, slots.productBottom - slots.subjectTop), 0.2, 0.55);
    const fit = Math.min(1, 0.9 / Math.max(1e-6, scale * aspect * pa));
    const y = slots.subjectTop + (scale * fit) / 2;
    const hold = (t: number) => key(t, scale, 0.5, r4(y));
    return {
      spec: {
        ...common,
        product: input.cutout as string,
        background: { ...PAPER, floor: false, image: "", imageX: 0, imageWidth: 1 },
        camera: { zoomFrom: 1, zoomTo: motion ? 1.1 : 1 },
        keys: [hold(0), hold(duration)],
        shadow: true,
        shadowStyle: "contact",
        look: { grain: 0.25, vignette: 0.18, sceneBlur: 0, parallax: 0, harmonize: 0.4 },
      },
      layout: details.layout,
      mode: "product",
      warnings: details.warnings,
      details,
    };
  }
  const z = details.zoom;
  const scene = {
    start: 0,
    image: input.photo,
    mode: "photo" as const,
    keys: motion
      ? [key(0, z, 0.5, details.fy), key(duration, r4(z * 1.1), 0.5, details.fy)]
      : [key(0, z, 0.5, details.fy)],
    transition: { kind: "cut" as const, duration: 0 },
    ...(behind && subject ? { mask: subject.uri } : {}),
  };
  const hold = (t: number) => key(t, 0.5, 0.5, 0.5);
  return {
    spec: {
      ...common,
      product: input.photo,
      background: { top: "#000000", bottom: "#000000", glow: "#000000", floor: false, image: "", imageX: 0, imageWidth: 1 },
      camera: { zoomFrom: 1, zoomTo: 1 },
      keys: [hold(0), hold(duration)],
      shadow: false,
      scenes: [scene],
      look: { grain: 0, vignette: 0.18, sceneBlur: 0, parallax: 0, harmonize: 0, filmGrain: 0.55 },
      grade: { warmth: 0.25, saturation: -0.12, contrast: 0.08, fade: 0.1 },
      ...(motion ? { leaks: [{ start: 1, end: 7, strength: 0.25 }] } : {}),
    },
    layout: details.layout,
    mode: "photo",
    warnings: details.warnings,
    details,
  };
}
