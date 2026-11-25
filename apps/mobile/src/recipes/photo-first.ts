/**
 * Photo-first film (docs/look-v2/PHOTO-FIRST.md): the route of a one-photo film whose cut-out cannot
 * stand on a ground (stage.ts cutoutTrusted: the backdrop came with the mask, or the mask is a small
 * ragged cut). The photo itself leads, big: full-bleed crops of the original at no more than 1.5 frame
 * pixels per source pixel, the name as a plate in the free top band, the price on a full colour ground
 * between two photo scenes, an end card over the photo. Only spec fields the 1.2.0 binary has: photo
 * scenes, one cut-out scene whose product is invisible (opacity 0) for the colour ground, plates and pills.
 * Pure.
 */
import type { ProductKey, ProductScene, ProductText } from "../product-templates.ts";
import {
  GAP,
  LABEL_FACE,
  SIZES,
  SIZE_FLOOR,
  ZONE,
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
import type { StageResult } from "./stage.ts";

const r4 = (n: number) => Math.round(n * 10000) / 10000;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const CUT = { kind: "cut", duration: 0 } as const;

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
  /** The subject's centre in the original (fractions); absent = a little under the middle. */
  subject?: { x: number; y: number };
  /** The cut-out box in the original (fractions of its width and height), when known: how much of a card crop the product fills. */
  extent?: { w: number; h: number };
  /** The seller's key points: a caption plate in each detail scene. Next build only. */
  lines?: readonly string[];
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

type Row = { code: "A" | "B" | "P" | "C" | "D" | "E"; start: number; end: number };
/** The scenes' times: weights of the time before the end card, on the cut's half-beat grid. */
export function photoRows(e0: number, bpm: number, hasPrice: boolean): Row[] {
  const plan: [Row["code"], number][] = hasPrice
    ? [["A", 2.2], ["P", 1.9], ["B", 1.4], ["C", 1.5], ["D", 1.4], ["E", 1.5]]
    : [["A", 2.3], ["B", 1.9], ["C", 1.9], ["D", 1.8], ["E", 1.9]];
  const sum = plan.reduce((s, [, w]) => s + w, 0);
  const rows: Row[] = [];
  let at = 0;
  for (const [code, w] of plan) {
    const start = rows.length ? Math.max(onGrid(at, bpm), r4(rows[rows.length - 1].start + 0.9)) : 0;
    rows.push({ code, start, end: e0 });
    at += (w * e0) / sum;
  }
  rows.forEach((r, i) => (r.end = i + 1 < rows.length ? rows[i + 1].start : e0));
  return rows;
}

export function buildPhotoFilm(c: LookContext, at: PhotoAt): StageResult {
  const { pal } = c;
  const hasPrice = !!c.price;
  const frame = at.frame;
  const src0 = at.sources[0];
  const src1 = at.sources[1] && reach(at.sources[1], frame) >= 1 ? at.sources[1] : null;
  // The end hold (a settled card) is 1.2 to 2.0 s: the card starts at most 2.6 s before the end.
  const e0 = Math.max(at.endAt, r4(at.duration - 2.6));
  const rows = photoRows(e0, at.bpm, hasPrice);
  const row = (code: Row["code"]) => rows.find((r) => r.code === code);
  const subject = at.subject ?? { x: 0.5, y: 0.55 };
  const detail = Math.min(1.5, Math.max(1, reach(src0, frame)));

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
  let main = "";
  let cardGround: string | undefined;
  for (const r of rows) {
    if (r.code === "A") {
      // The hook: the whole picture, pulling back from 1.12 to 1.0, the subject where it stands.
      scenes.push(photo(src0, r, { z: 1.2, sx: 0.5, sy: 0.5, tx: 0.5, ty: 0.5, r: 1 }, { z: 1, sx: 0.5, sy: 0.5, tx: 0.5, ty: 0.5, r: 0 }));
    } else if (r.code === "B") {
      // A close detail, the subject a little above the middle, drifting left to right.
      // (the upper left of the subject, set low and to the right: a different place in the picture than the second detail's)
      scenes.push(photo(src0, r, { z: detail * 0.9, sx: s.x - 0.04, sy: s.y - 0.1, tx: 0.54, ty: 0.6, r: -1 }, { z: detail * 1.0, sx: s.x - 0.04, sy: s.y - 0.1, tx: 0.5, ty: 0.56, r: 1 }));
    } else if (r.code === "P") {
      // A full colour ground; the product is invisible (opacity 0), the picture only feeds the scene (a 1 % scale move keeps the frozen-scene check honest).
      main = groundFor("dark", pal);
      const hold = (t: number, scale = 0.3): ProductKey => ({ t, x: 0.5, y: 0.5, scale, rotation: 0, opacity: 0, yaw: 0, ease: "linear" });
      scenes.push({ start: r.start, image: src0.uri, mode: "cutout", keys: [hold(0), hold(r4(r.end - r.start), 0.31)], transition: { ...CUT }, background: flatGround(main) });
    } else if (r.code === "C" || r.code === "D") {
      // The photo as a framed card on its own colour ground (not the price's, and the second one not the first's):
      // a different look than the full-bleed scenes around it. The second sits low right, tilted the other way, straight after the first (two card looks, then a full-bleed one).
      const second = r.code === "D";
      // The card's photo keeps its own backdrop (a lead film: the mask came with it), about the palette's cream: the ground must part
      // from it by 1.25:1 or the card has no edge (a white photo on a cream ground). The first of the role's tones that does.
      const parts = (g: string) => contrast(g, pal.cream) >= 1.25 && g !== main && g !== cardGround;
      const ground = [...(second ? [pal.tone, pal.accent, pal.light] : [pal.accent, pal.light, pal.tone]), pal.deep, pal.ink].find(parts) ?? groundFor(second ? "accent" : "light", pal, cardGround ?? main);
      cardGround = ground;
      // The card is big (about 0.75 W) and holds the tight crop when there is one: the product reads in it.
      const cs = src1 ?? src0;
      // With the productCrop build the card shows the region round the product (a second photo only with a measured subject box).
      // (a tight second photo is cropped only where its subject box is known, tighter: it is already close)
      const crop = !look2("productCrop") ? null : cs === src0 ? cardCrop(subject, at.extent) : cs.box ? cardCrop(cs.box, cs.box, 0.88) : null;
      const size = crop && cs.size ? { width: cs.size.width * crop[2], height: cs.size.height * crop[3] } : cs.size;
      const h = cardScale(size, frame) * (second ? 0.94 : 1);
      const pose = (t: number, x: number, y: number, rot: number, k: number): ProductKey => ({ t: r4(t), x, y, scale: r4(h * k), rotation: rot, opacity: 1, yaw: 0, ease: "linear" });
      const len = r4(r.end - r.start);
      const keys = second ? [pose(0, 0.57, 0.56, 6, 0.94), pose(len, 0.54, 0.54, -2, 1)] : [pose(0, 0.53, 0.5, -3, 0.94), pose(len, 0.47, 0.5, 2, 1)];
      scenes.push({ start: r.start, image: cs.uri, mode: "cutout", keys, transition: { ...CUT }, background: flatGround(ground), ...(crop ? { productCrop: crop } : {}) });
    } else {
      // The second detail, on the other side than the first and rolled hard: the lower part of the subject, drifting right to left.
      scenes.push(photo(src0, r, { z: detail * 1.0, sx: s.x + 0.1, sy: s.y + 0.12, tx: 0.4, ty: 0.42, r: 5 }, { z: detail * 0.9, sx: s.x + 0.1, sy: s.y + 0.12, tx: 0.48, ty: 0.46, r: -5 }));
    }
  }

  // The end card over the picture: the whole frame, the name and the price in the free band above the
  // subject, a soft dim under the pills.
  const endKeys = [key(src0, frame, 0, { z: 1.1, sx: 0.5, sy: 0.5, tx: 0.5, ty: 0.5 }), key(src0, frame, 0.9, { z: 1, sx: 0.5, sy: 0.5, tx: 0.5, ty: 0.5 })];
  endKeys[1].ease = "out";
  // A slow push to the last frame: the held card is never a frozen frame.
  endKeys.push({ ...key(src0, frame, at.duration - e0, { z: 1.06, sx: 0.5, sy: 0.5, tx: 0.5, ty: 0.5 }), ease: "linear" });
  scenes.push({ start: e0, image: src0.uri, mode: "photo", keys: endKeys, transition: { ...CUT }, shade: 0.3 });

  // Texts.
  const A = rows[0];
  // Frame 1 needs a reason to care: without a season line or badge the saving ("%19 INDIRIM") is the kicker pill.
  const hook = hookTexts(c.kicker || !c.saving ? c : { ...c, kicker: c.saving }, { start: 0, end: A.end, ground: null, chip: true });
  const P = row("P");
  const landing = P ? r4(Math.min(onGrid(P.start + 0.45, at.bpm), P.end - 0.6)) : e0;
  const price = P ? priceTexts(c, { start: P.start, end: P.end, landing, ground: main }) : null;
  const endCard = endTexts(c, e0, at.duration);
  const chips = hasPrice && P && P.end < e0 - 0.7 ? [chip(c, P.end, e0)] : [];
  const captions: ProductText[] = [];
  if (c.s4)
    [row("B"), row("E")].forEach((r, i) => {
      const line = at.lines?.[i];
      if (r && line) captions.push(captionPlate(c, line, r.start, r.end, "low", null));
    });
  const texts = ladder(
    {
      hook,
      price,
      end: endCard,
      chips,
      own: captions,
      duration: at.duration,
      endAt: e0,
      // (the price chip is the film's word over the photos: before the kicker, so a six-text binary keeps it)
      chipLead: true,
    },
    at.cap,
  );
  return { scenes, texts: look2Texts(c, texts, false), sweeps: [], insets: [] };
}

/**
 * The end card's texts over a photo: a one-line name plate, the old price and the price as pills in
 * the band above the subject (it ends by 0.34 H), the call line low. (end-card.ts' stack leaves a box
 * for a cut-out between the texts; here the box is the photo and the texts must not fill it.)
 */
function endTexts(c: LookContext, start: number, end: number) {
  const { pal, layout } = c;
  const Y = (y: number) => (layout.box ? layout.y(y) : y);
  const SZ = (size: number) => Math.max(SIZE_FLOOR, r4(size * layout.text));
  const num = numberFace("retail", c.s4 && !layout.box);
  const put = (t: ProductText, top: number) => {
    const h = boxOf(t, layout, c.logo).h;
    t.y = r4(top + h / 2);
    return top + h;
  };
  const cream = { fill: pal.cream, color: pal.ink };
  let top = c.logo ? Y(0.14) : Y(ZONE.top);
  let name: ProductText | null = null;
  if (c.name) {
    const n = nameStyle(c, 0.085, 0.055, true);
    name = styledText(n.text, start, end, 0, { font: n.font, size: fitLine(n.text, n.font, n.tracking, true, n.size, SIZE_FLOOR, 0.86), tracking: n.font === "script" ? 0 : n.tracking, animation: "cut", ...cream });
    top = put(name, top);
  }
  let old: ProductText | null = null;
  let price: ProductText | null = null;
  if (c.price) {
    if (c.s4 && c.oldPrice) {
      old = styledText(c.oldPrice, start + 0.3, end, 0, { font: LABEL_FACE, size: fitLine(c.oldPrice, LABEL_FACE, 0, true, SZ(SIZES.endOld), SIZE_FLOOR), animation: "cut", strike: true, ...cream });
      top = put(old, top + GAP.text * layout.tall);
    }
    price = styledText(c.price, start + 0.15, end, 0, {
      font: num.font,
      tracking: num.tracking,
      size: fitLine(c.price, num.font, num.tracking, true, SZ(0.11), SIZE_FLOOR, 0.56),
      animation: "pop",
      fill: pal.accent,
      color: pal.onAccent,
    });
    put(price, top + GAP.price * layout.tall);
  }
  let cta: ProductText | null = null;
  if (c.cta) {
    cta = styledText(c.cta, start + 0.4, end, 0, { font: LABEL_FACE, size: ctaSize(layout, c.cta, SZ(SIZES.cta)), animation: ctaAnimation(c), fill: pal.ink, color: pal.cream });
    cta.y = r4(Math.min(Y(0.75), Y(ZONE.productBottom) - boxOf(cta, layout, c.logo).h / 2));
  }
  return { name, price, cta, old };
}
