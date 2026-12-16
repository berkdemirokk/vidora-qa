/**
 * Photo-first film (docs/look-v2/PHOTO-FIRST.md): the route of a one-photo film whose cut-out cannot
 * stand on a ground (stage.ts cutoutTrusted: the backdrop came with the mask, or the mask is a small
 * ragged cut). The photo itself leads, big: full-bleed crops of the original at no more than 1.5 frame
 * pixels per source pixel, the name as a plate in the free top band, the price on a full colour ground
 * between two photo scenes, an end card over the photo. Only spec fields the 1.2.0 binary has: photo
 * scenes, one cut-out scene whose product is invisible (opacity 0) for the colour ground, plates and pills.
 * Pure.
 */
import type { LightLeak, ProductKey, ProductShape, ProductScene, ProductText } from "../product-templates.ts";
import {
  GAP,
  LABEL_FACE,
  SIZES,
  SIZE_FLOOR,
  boxOf,
  chip,
  contrast,
  captionPlate,
  ctaAnimation,
  ctaSize,
  fitLine,
  flatGround,
  groundFor,
  hookTexts,
  ladder,
  look2Texts,
  nameStyle,
  numberFace,
  onGrid,
  photoZoom,
  priceTexts,
  styledText,
  type LookContext,
  type Px,
} from "./look.ts";
import { look2 } from "../native-gate.ts";
import { joinOf, type StageJoin, type StageResult } from "./stage.ts";

const r4 = (n: number) => Math.round(n * 10000) / 10000;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const CUT = { kind: "cut", duration: 0 } as const;
/** Round D: the product's share of the frame height on the end card (at least), and the frame's safe band for texts (frame heights). */
export const HOOK_HOLD = 1.8;
/** The price beat: 0.45 s to land plus the 1.2 s the price stays readable. */
export const PRICE_HOLD = 1.2;
const PRICE_BEAT = 0.45 + PRICE_HOLD;
export const END_SHARE = 0.42;
export const SAFE = { top: 0.05, bottom: 0.95 } as const;

export type PhotoSource = { uri: string; size: Px | null; /** The subject's box in this picture (fractions), when measured. */ box?: { x: number; y: number; w: number; h: number } };
export type PhotoAt = {
  duration: number;
  bpm: number;
  /** Where the end card starts (look.ts endAt). */
  endAt: number;
  frame: Px;
  /** Texts the binary takes (the reserve already taken off). */
  cap: number;
  /** The film's pictures: the original first, then a tight crop of it when there is one that is sharp enough. */
  sources: PhotoSource[];
  /** A different shot. It has its own framing, never the first photo's mask. */
  alternate?: PhotoSource;
  /** The subject's centre in the original (fractions); absent = a little under the middle. */
  subject?: { x: number; y: number };
  /** The cut-out box in the original (fractions of its width and height), when known: how much of a card crop the product fills. */
  extent?: { w: number; h: number };
  /** The seller's key points: a caption plate in each detail scene. Next build only. */
  lines?: readonly string[];
  /** The cut: its joins start at a place of their own. */
  cutId?: string;
};

/** How far a source may be drawn full frame: 1.5 frame pixels per source pixel (1.3 when its size is unknown). */
const reach = (s: PhotoSource, frame: Px) => photoZoom(s.size, frame);
/** Size of the photo in frame widths and heights at zoom 1 (cover fill); unknown size: as the frame. */
function shown(size: Px | null, frame: Px): { w: number; h: number } {
  if (!size || !(size.width > 0) || !(size.height > 0)) return { w: 1, h: 1 };
  const k = Math.max(frame.width / size.width, frame.height / size.height);
  return { w: (size.width * k) / frame.width, h: (size.height * k) / frame.height };
}

/** `r`: the camera's roll in degrees (a still photo at its sharpness cap still moves; the renderer overscans, so z keeps 3 % in hand). */
type Frame = { z: number; sx: number; sy: number; tx: number; ty: number; r?: number };
/**
 * A photo key that puts the subject (sx, sy in the photo) at (tx, ty) in the frame at zoom z. The
 * renderer clamps the view to the picture, so a target the edges forbid lands as near as it can.
 */
function key(src: PhotoSource, frame: Px, t: number, f: Frame): ProductKey {
  const d = shown(src.size, frame);
  const z = Math.max(1, Math.min(f.z, reach(src, frame) / 1.03));
  return {
    t: r4(t),
    x: r4(clamp(f.sx - (f.tx - 0.5) / (d.w * z), 0, 1)),
    y: r4(clamp(f.sy - (f.ty - 0.5) / (d.h * z), 0, 1)),
    scale: r4(z),
    rotation: f.r ?? 0,
    opacity: 1,
    yaw: 0,
    ease: "linear",
  };
}

/** A card's scale: 0.76 W wide at most, 0.62 H tall, 1.5 frame pixels per source pixel (a card is not read at pixel level). */
function cardScale(size: Px | null, frame: Px): number {
  if (!size || !(size.width > 0) || !(size.height > 0)) return 0.5;
  const wide = (0.76 * (frame.width / frame.height) * size.height) / size.width;
  return r4(Math.min(0.62, wide, (1.5 * size.height) / frame.height));
}

/**
 * The card's crop of the original ([x, y, w, h], fractions) with the product at about 0.75 of it, centred on the
 * subject and kept inside the picture. null = the whole picture (nothing to gain).
 */
export function cardCrop(subject: { x: number; y: number }, extent?: { w: number; h: number }, fill = 0.75): [number, number, number, number] | null {
  const w = clamp((extent?.w ?? 0.45) / fill, 0.5, 1);
  const h = clamp((extent?.h ?? 0.45) / fill, 0.5, 1);
  if (w > 0.97 && h > 0.97) return null;
  return [r4(clamp(subject.x - w / 2, 0, 1 - w)), r4(clamp(subject.y - h / 2, 0, 1 - h)), r4(w), r4(h)];
}

type Row = { code: "A" | "P" | "D" | "N" | "R" | "K"; start: number; end: number };
const WEIGHT: Record<Row["code"], number> = { A: 1.1, P: 1, D: 1, N: 1, R: 1, K: 1 };
/**
 * The beats' times (round C): a beat is 0.6-1.2 s (Quiet 1.0-1.5 s) on the cut's half-beat grid.
 * A hook push (A), the price over the photo (P), then punch-ins (D), a pan (N), a pull-back (R) and, with room for it, one framed card (K).
 */
export function photoRows(e0: number, bpm: number, hasPrice: boolean, quiet = false): Row[] {
  const [lo, hi, want] = quiet ? [1.0, 1.5, 1.2] : [0.7, 1.2, 0.9];
  const half = 30 / bpm;
  const steps = Array.from({ length: 12 }, (_, i) => half * (i + 1)).filter((t) => t >= lo - 1e-6 && t <= hi + 1e-6);
  const step = steps.sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0] ?? want;
  // (the long hook and price beats take the room of the beats they replace)
  const extra = Math.max(0, HOOK_HOLD + 0.05 - step) + (hasPrice ? Math.max(0, PRICE_BEAT + 0.05 - step) : 0);
  const n = clamp(Math.round((e0 - extra) / step), 5, 10);
  const rest = n - (hasPrice ? 2 : 1);
  const codes: Row["code"][] = ["A", ...(hasPrice ? (["P"] as const) : [])];
  for (let j = 0; j < rest; j++) codes.push(rest >= 5 && j === rest - 3 ? "K" : (["D", "N", "D", "R"] as const)[j % 4]);
  const sum = codes.reduce((t, c) => t + WEIGHT[c], 0);
  const rows: Row[] = [];
  let at = 0;
  for (const code of codes) {
    // (Round D: the hook beat holds its text 1.8 s, the price beat holds the price 1.2 s after it lands; the rest 0.6 s at least)
    const prev = rows[rows.length - 1];
    const floor = prev ? prev.start + (prev.code === "A" ? HOOK_HOLD + 0.05 : prev.code === "P" ? PRICE_BEAT + 0.05 : 0.6) : 0;
    const start = prev ? Math.max(onGrid(at, bpm), r4(Math.ceil(floor / half - 1e-9) * half)) : 0;
    if (rows.length && start > e0 - 0.6) break;
    rows.push({ code, start, end: e0 });
    at += (WEIGHT[code] * e0) / sum;
  }
  rows.forEach((r, i) => (r.end = i + 1 < rows.length ? rows[i + 1].start : e0));
  return rows;
}

/** The joins into the beats, per family (Round A's rule: energetic cuts whip, flash and zoom; quiet ones blur, push and wipe). All 1.2.0. */
const JOIN_CYCLE: Record<string, StageJoin[]> = {
  retail: ["zoom", "flash", "whipL", "whipR", "zoom", "whipU", "flash"],
  social: ["flash", "whipL", "zoom", "whipU", "flash", "whipR", "zoom"],
  quiet: ["blur", "push", "wipe", "blur", "push"],
};
const END_JOIN: Record<string, StageJoin> = { retail: "flash", social: "zoom", quiet: "blur" };

/** The product's box in the frame (fractions) when `src` is drawn with key `k`; the renderer clamps the view to the picture. */
export function leadBox(src: PhotoSource, frame: Px, k: Pick<ProductKey, "x" | "y" | "scale">, subject: { x: number; y: number }, extent: { w: number; h: number }) {
  const d = shown(src.size, frame);
  const vw = 1 / (d.w * k.scale), vh = 1 / (d.h * k.scale);
  const cx = clamp(k.x, Math.min(0.5, vw / 2), Math.max(0.5, 1 - vw / 2)), cy = clamp(k.y, Math.min(0.5, vh / 2), Math.max(0.5, 1 - vh / 2));
  const x = 0.5 + (subject.x - cx) * d.w * k.scale, y = 0.5 + (subject.y - cy) * d.h * k.scale;
  const w = extent.w * d.w * k.scale, h = extent.h * d.h * k.scale;
  return { left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2 };
}

/** Where a punch-in looks, as offsets from the subject (fractions of the picture): upper part, lower right, left, upper right. */
const FOCUS = [[-0.04, -0.1], [0.1, 0.12], [-0.1, 0.04], [0.06, -0.08]] as const;

export function buildPhotoFilm(c: LookContext, at: PhotoAt): StageResult & { leaks: LightLeak[]; plain: number[] } {
  const { pal } = c;
  const hasPrice = !!c.price;
  const fam = c.look.family;
  const quiet = fam === "quiet";
  const frame = at.frame;
  const src0 = at.sources[0];
  const src1 = at.sources[1] && reach(at.sources[1], frame) >= 1 ? at.sources[1] : null;
  // The end hold (a settled card) is 1.2 to 2.0 s: the card starts at most 2.6 s before the end.
  const e0 = Math.max(at.endAt, r4(at.duration - 2.6));
  const rows = photoRows(e0, at.bpm, hasPrice, quiet);
  const row = (code: Row["code"]) => rows.find((r) => r.code === code);
  const subject = at.subject ?? { x: 0.5, y: 0.55 };
  const D = Math.min(1.5, Math.max(1, reach(src0, frame)));
  // A zoom as wanted, or as far as the picture stays sharp.
  const up = (z: number) => Math.min(z, D);
  const cycle = JOIN_CYCLE[fam] ?? JOIN_CYCLE.retail;
  const shift = [...(at.cutId ?? "")].reduce((a, ch) => a + ch.charCodeAt(0), 0) % cycle.length;

  const scenes: ProductScene[] = [];
  const photo = (src: PhotoSource, r: Row, from: Frame, to: Frame, shade?: number): ProductScene => ({
    start: r.start,
    image: src.uri,
    mode: "photo",
    keys: [key(src, frame, 0, from), key(src, frame, r4(r.end - r.start), to)],
    transition: { ...CUT },
    ...(shade ? { shade } : {}),
  });
  const s = subject;
  // The subject, near the middle (the hook's dolly may play as a depth scene), or off to the side by a punch-in's focus.
  const mid = { sx: r4(0.5 + (s.x - 0.5) * 0.4), sy: r4(0.5 + (s.y - 0.5) * 0.4) };
  let cardGround: string | undefined;
  let beat = 0;
  rows.forEach((r, i) => {
    const dir = (i % 2 ? 1 : -1) * (c.look.mirror ? -1 : 1);
    const [fx, fy] = FOCUS[(beat + shift) % FOCUS.length];
    let sc: ProductScene;
    if (r.code === "A") {
      // A restrained reveal for quiet edits, a closer opening on the beat for social cuts.
      const pull = c.look.mirror || at.cutId === "detay";
      const wide = { z: 1, ...mid, tx: 0.5, ty: 0.5, r: 0 };
      const close = {
        z: up(quiet ? (at.cutId === "detay" ? 1.28 : 1.12) : fam === "social" ? 1.32 : 1.22),
        sx: s.x, sy: s.y, tx: 0.5 + (c.look.open === "photo" ? 0 : 0.055 * dir),
        ty: 0.55, r: (quiet ? 2 : 3) * dir,
      };
      sc = photo(src0, r, pull ? close : wide, pull ? wide : close);
    } else if (r.code === "P") {
      // The price over the photo: pushed in, not tinted (the pills carry it; the next build adds a dim plate under them, see `plate` below).
      sc = photo(src0, r, { z: up(quiet ? 1.15 : 1.2), sx: s.x, sy: s.y, tx: 0.5, ty: 0.6, r: 2 }, { z: up(quiet ? 1.29 : 1.34), sx: s.x, sy: s.y, tx: 0.5, ty: 0.58, r: 0 });
    } else if (r.code === "D" && beat === 0 && at.alternate) {
      sc = photo(at.alternate, r,
        { z: 1, sx: 0.5, sy: 0.5, tx: 0.5, ty: 0.5, r: -2 * dir },
        { z: quiet ? 1.12 : 1.24, sx: 0.5, sy: 0.5, tx: 0.5, ty: 0.5, r: 0 });
      beat++;
    } else if (r.code === "K") {
      // The one deliberate card of the film: the photo (its tight crop when there is one) as a framed card, tilting through, on a ground of its own.
      // The card keeps its own backdrop (the mask came with it), about the palette's cream: the ground must part from it by 1.25:1.
      const parts = (g: string) => contrast(g, pal.cream) >= 1.25 && g !== cardGround;
      const ground = [pal.accent, pal.light, pal.tone, pal.deep, pal.ink].find(parts) ?? groundFor("accent", pal);
      cardGround = ground;
      const cs = src1 ?? src0;
      // With the productCrop build the card shows the region round the product (a second photo only with a measured subject box).
      const crop = !look2("productCrop") ? null : cs === src0 ? cardCrop(subject, at.extent) : cs.box ? cardCrop(cs.box, cs.box, 0.88) : null;
      const size = crop && cs.size ? { width: cs.size.width * crop[2], height: cs.size.height * crop[3] } : cs.size;
      const h = cardScale(size, frame);
      const pose = (t: number, x: number, y: number, rot: number, k: number): ProductKey => ({ t: r4(t), x, y, scale: r4(h * k), rotation: rot, opacity: 1, yaw: 0, ease: "linear" });
      const len = r4(r.end - r.start);
      sc = { start: r.start, image: cs.uri, mode: "cutout", keys: [pose(0, 0.53, 0.5, -3, 0.94), pose(len, 0.47, 0.5, 2, 1)], transition: { ...CUT }, background: flatGround(ground), ...(crop ? { productCrop: crop } : {}) };
    } else if (r.code === "N") {
      // A pan across the product, the subject travelling right to left (or back), the roll against it.
      const z0 = up(quiet ? 1.2 : 1.3);
      sc = photo(src0, r, { z: z0, sx: s.x, sy: s.y, tx: 0.5 - 0.14 * dir, ty: 0.54, r: 2 * dir }, { z: up(z0 * (quiet ? 1.12 : 1.1)), sx: s.x, sy: s.y, tx: 0.5 + 0.14 * dir, ty: 0.5, r: -2 * dir });
      beat++;
    } else if (r.code === "R") {
      // A pull-back to the whole picture: the breath after two punch-ins.
      sc = photo(src0, r, { z: up(1.3), sx: s.x, sy: s.y, tx: 0.5, ty: 0.52, r: -3 * dir }, { z: 1, ...mid, tx: 0.5, ty: 0.5, r: 0 });
    } else {
      // A punch-in: the detail at full sharpness, from a place of the subject to another; Quiet pushes 12 % instead.
      const z0 = quiet ? up([1.22, 1.35][beat % 2]) : up(1.3);
      const z1 = quiet ? up(z0 * 1.12) : D;
      sc = photo(
        src0,
        r,
        { z: z0, sx: r4(s.x + fx * (quiet ? 0.6 : 1)), sy: r4(s.y + fy * (quiet ? 0.6 : 1)), tx: 0.5 + 0.06 * dir, ty: 0.55, r: -3 * dir },
        { z: z1, sx: r4(s.x + fx * (quiet ? 0.6 : 1)), sy: r4(s.y + fy * (quiet ? 0.6 : 1)), tx: 0.5 - 0.04 * dir, ty: 0.5, r: 3 * dir },
      );
      beat++;
    }
    if (i > 0) sc.transition = joinOf(cycle[(i - 1 + shift) % cycle.length]);
    scenes.push(sc);
  });

  // The end card over the picture (endLead): the product as big as the room between the texts allows, a slow push to the last frame.
  const extent = at.extent ?? { w: 0.5, h: 0.5 };
  const endCard = endLead(c, src0, frame, subject, extent, e0, at.duration);
  scenes.push(
    endCard.card
      ? { start: e0, image: src0.uri, mode: "cutout", keys: endCard.keys, transition: joinOf(END_JOIN[fam] ?? "flash"), background: flatGround(endCard.card) }
      : { start: e0, image: src0.uri, mode: "photo", keys: endCard.keys, transition: joinOf(END_JOIN[fam] ?? "flash"), shade: 0.3 },
  );

  // Texts.
  const A = rows[0];
  // Frame 1 needs a reason to care: without a season line or badge the saving ("%19 INDIRIM") is the kicker pill.
  const hook = hookTexts(c.kicker || !c.saving ? c : { ...c, kicker: c.saving }, { start: 0, end: A.end, ground: null, chip: true });
  const P = row("P");
  const landing = P ? r4(Math.min(onGrid(P.start + 0.45, at.bpm), P.end - PRICE_HOLD)) : e0;
  const price = P ? priceTexts(c, { start: P.start, end: P.end, landing, ground: null }) : null;
  // A dim plate under the price pills (not over the whole photo, so the product keeps its colour); shapes exist from the next build only.
  const plate: ProductShape[] = [];
  if (price && P && c.l2?.shapes) {
    const parts = [price.hero, price.old, price.saving].filter((t): t is ProductText => !!t);
    const tops = parts.map((t) => t.y - boxOf(t, c.layout, c.logo).h / 2), bottoms = parts.map((t) => t.y + boxOf(t, c.layout, c.logo).h / 2);
    const top = Math.max(0, Math.min(...tops) - 0.015), bottom = Math.min(1, Math.max(...bottoms) + 0.015);
    plate.push({ kind: "rect", x: 0.5, y: r4((top + bottom) / 2), width: 0.84, height: r4(bottom - top), color: pal.ink, opacity: 0.5, corner: 0.2, start: P.start, end: P.end, animation: "cut" });
  }
  const chips = hasPrice && P && P.end < e0 - 0.7 ? [chip(c, P.end, e0)] : [];
  const captions: ProductText[] = [];
  if (c.s4)
    rows
      .filter((r) => r.code === "D")
      .slice(0, 2)
      .forEach((r, i) => {
        const line = at.lines?.[i];
        if (line) captions.push(captionPlate(c, line, r.start, r.end, "low", null));
      });
  const texts = ladder(
    {
      hook,
      price,
      end: endCard.texts,
      chips,
      own: captions,
      duration: at.duration,
      endAt: e0,
      // (the price chip is the film's word over the photos: before the kicker, so a six-text binary keeps it)
      chipLead: true,
    },
    at.cap,
  );
  // Quiet: the warm burn at the price and at the beat before the card, 0.2 strong (Round A).
  const leaks: LightLeak[] = quiet
    ? [rows.find((r) => r.code === "P"), rows.length > 2 ? rows[rows.length - 1] : undefined]
        .filter((r, i, a): r is Row => !!r && a.indexOf(r) === i)
        .map((r) => ({ start: r.start, end: r4(Math.min(e0, r.start + 0.6)), strength: 0.2 }))
    : [];
  return { scenes, texts: look2Texts(c, texts, false), sweeps: [], insets: [], ...(plate.length ? { shapes: plate } : {}), leaks, plain: scenes.map((sc) => sc.start) };
}

/**
 * The end card over a photo, in the cut's own arrangement (CutLook.endForm, else the family's: Retail stack, Social row, Quiet under):
 * stack = name, old price, price pill, product, call; row = old price beside the price pill; under = name, product, price pill, call.
 * The call pill keeps clear of the product (a side card has no photo to stand beside: it plays the cut's `endWide` card). The product's key
 * is as big as the room between the texts allows (1.0 at least: it cannot be drawn smaller) and ends 5 % larger.
 */
function endLead(c: LookContext, src: PhotoSource, frame: Px, subject: { x: number; y: number }, extent: { w: number; h: number }, start: number, end: number) {
  const { pal, layout } = c;
  const Y = (y: number) => (layout.box ? layout.y(y) : y);
  const SZ = (size: number) => Math.max(SIZE_FLOOR, r4(size * layout.text));
  const num = numberFace("retail", c.s4 && !layout.box);
  const form0 = c.s4 ? c.look.endForm : undefined;
  const form = (form0 === "side" ? (c.look.endWide ?? "stack") : form0) ?? (c.look.family === "quiet" ? "under" : c.look.family === "social" ? "row" : "stack");
  const cream = { fill: pal.cream, color: pal.ink };
  let name: ProductText | null = null;
  if (c.name) {
    const n = nameStyle(c, 0.085, 0.055, true);
    name = styledText(n.text, start, end, 0, { font: n.font, size: fitLine(n.text, n.font, n.tracking, true, n.size, SIZE_FLOOR, 0.86), tracking: n.font === "script" ? 0 : n.tracking, animation: "cut", ...cream });
  }
  let old: ProductText | null = null;
  let price: ProductText | null = null;
  if (c.price) {
    price = styledText(c.price, start + 0.15, end, 0, {
      font: num.font,
      tracking: num.tracking,
      size: fitLine(c.price, num.font, num.tracking, true, SZ(0.11), SIZE_FLOOR, 0.56),
      animation: "pop",
      fill: form === "under" && c.look.family === "quiet" ? pal.cream : pal.accent,
      color: form === "under" && c.look.family === "quiet" ? pal.ink : pal.onAccent,
    });
    if (c.s4 && c.oldPrice)
      old = styledText(c.oldPrice, start + 0.3, end, 0, { font: LABEL_FACE, size: fitLine(c.oldPrice, LABEL_FACE, 0, true, SZ(SIZES.endOld), SIZE_FLOOR), animation: "cut", strike: true, ...cream });
  }
  let cta: ProductText | null = null;
  if (c.cta) {
    cta = styledText(c.cta, start + 0.4, end, 0, { font: LABEL_FACE, size: ctaSize(layout, c.cta, SZ(SIZES.cta)), animation: ctaAnimation(c), fill: pal.ink, color: pal.cream });
  }

  // Measure each label once per font size. A closing move must leave room
  // for the entire offer at both ends, not just for the button on the last frame.
  const top = c.logo ? Y(0.14) : layout.box ? 0.055 : 0.085;
  const bottom = layout.box ? 0.945 : 0.89;
  const gap = GAP.text;
  const d = shown(src.size, frame);
  const cap = Math.max(1, Math.min(1.6, reach(src, frame) / 1.03));
  const minZ = Math.max(1, END_SHARE / (extent.h * d.h));
  const maxZ = Math.min(cap, 0.96 / (extent.w * d.w));
  const poses = (zoom: number, ty: number): ProductKey[] =>
    [0, 0.9, end - start].map((t, i) => ({
      ...key(src, frame, t, { z: zoom * [0.94, 1, layout.ratio === "1:1" ? 1.008 : 1.035][i], sx: subject.x, sy: subject.y, tx: 0.5, ty }),
      ease: i === 1 ? "out" : "linear",
    }));
  const labels = [name, old, price, cta].filter((t): t is ProductText => !!t);
  const sizes = labels.map(t => t.size);
  const ground = [pal.ink, pal.deep, pal.tone, pal.accent].find(g => contrast(g, pal.cream) >= 1.25) ?? groundFor("dark", pal);
  let fallback: { keys: ProductKey[]; texts: { name: ProductText | null; price: ProductText | null; old: ProductText | null; cta: ProductText | null }; card: string } | null = null;
  for (const factor of [1, 0.88, 0.76, 0.64, 0.5]) {
    const boxes = new Map(labels.map((t, i) => {
      t.size = Math.max(SIZE_FLOOR, r4(sizes[i] * factor));
      return [t, boxOf(t, layout, c.logo)];
    }));
    const box = (t: ProductText) => boxes.get(t)!;
    const row = (...items: (ProductText | null)[]) => items.filter((t): t is ProductText => !!t);
    const priceRow = row(factor >= 0.88 ? old : null, price);
    const layouts = [
      [row(name), priceRow, row(cta)],
      [row(name), row(price, cta)],
      [row(name, price), row(cta)],
    ];
    for (const rows of layouts) {
      if (rows.some(r => r.reduce((w, t) => w + box(t).w, 0) + (r.length - 1) * 0.035 > 0.94)) continue;
      const heights = rows.map(r => Math.max(0, ...r.map(t => box(t).h)));
      const place = (i: number, y: number) => {
        const r = rows[i];
        const width = r.reduce((w, t) => w + box(t).w, 0) + (r.length - 1) * 0.035;
        let left = (1 - width) / 2;
        for (const t of r) {
          t.y = r4(y);
          t.x = r4(left + box(t).w / 2);
          left += box(t).w + 0.035;
        }
      };
      for (const split of form === "under" ? [1, 2, 0] : [2, 1, 0]) {
        if (split > rows.length) continue;
        let lo = top, hi = bottom;
        for (let i = 0; i < split; i++) {
          if (!heights[i]) continue;
          place(i, lo + heights[i] / 2);
          lo += heights[i] + gap;
        }
        for (let i = rows.length - 1; i >= split; i--) {
          if (!heights[i]) continue;
          place(i, hi - heights[i] / 2);
          hi -= heights[i] + gap;
        }
        const mid = (lo + hi) / 2;
        const texts = { name, price, cta, old: old && rows.some(r => r.includes(old)) ? old : null };
        const limit = Math.min(maxZ, (hi - lo) / (extent.h * d.h)) / 1.035;
        for (let z = Math.max(minZ, limit); z >= minZ - 1e-6 && z <= cap; z = Math.max(minZ, z - 0.035)) {
          const keys = poses(z, mid);
          if (keys.every(k => {
            const b = leadBox(src, frame, k, subject, extent);
            return b.top >= lo && b.bottom <= hi && b.left >= 0 && b.right <= 1;
          })) return { keys, texts, card: null };
          if (z === minZ) break;
        }
        // A photograph with no spare background cannot pan to make room.
        // Keep it intact on a tonal ground instead of covering its label.
        if (!fallback && hi - lo > 0.45) {
          const ar = src.size ? src.size.width / src.size.height : 1;
          const h = Math.min(hi - lo, 0.9 * frame.width / (ar * frame.height));
          const keys = [0, end - start].map((t, i): ProductKey => ({
            t: r4(t), x: 0.5, y: r4(mid), scale: r4(h * (i ? 1 : 0.95)), rotation: 0, opacity: 1, yaw: 0, ease: "linear",
          }));
          fallback = { keys, texts: { name: name && { ...name }, price: price && { ...price }, old: texts.old && { ...texts.old }, cta: cta && { ...cta } }, card: ground };
        }
      }
    }
  }
  if (fallback) return fallback;
  // Pathological multi-line input has already been shown on the hook and price beat.
  return { keys: poses(1, 0.5), texts: { name: null, price: null, cta: null, old: null }, card: null };
}
