/**
 * LOOK V2, one-photo films (docs/look-v2/LOOK-V2.md sections 9-11): with one or two pictures the
 * cut-out plays the whole film on flat grounds taken from the product's own colours, instead of
 * the same photo cropped again. Pure. Each of the 18 cuts has a film (STAGE_FILMS): its scenes on
 * the cut's own half-beat grid, the ground role of each, and when the price lands.
 */
import type {
  Ease,
  InsetCard,
  ProductBackground,
  ProductKey,
  ProductScene,
  ProductShake,
  ProductShape,
  ProductShot,
  ProductText,
  SceneTransition,
} from "../product-templates.ts";
import { upperFor } from "../product-templates.ts";
import { luminance } from "./build.ts";
import { endCardLayout, endCardScene } from "./end-card.ts";
import {
  GAP,
  LABEL_FACE,
  numberFace,
  SIZE_FLOOR,
  ZONE,
  boxOf,
  captionPlate,
  carries,
  chip,
  contrast,
  detailZoom,
  flatGround,
  groundFor,
  fitLine,
  hookTexts,
  kickerPill,
  ladder,
  look2Texts,
  nameColor,
  onGrid,
  photoZoom,
  pillOn,
  poolGround,
  priceTexts,
  scaleCap,
  splitGround,
  stackTop,
  standsOff,
  styledText,
  typeOn,
  type GroundRole,
  type HookTexts,
  type LadderParts,
  type LookContext,
  type PriceTexts,
  type Px,
} from "./look.ts";

/** Round A: the stage hero may stand 0.56 H tall (look.ts scaleCap: 0.44), where the cut-out is sharp enough and the zone has room. */
export const STAGE_HERO = 0.56;
/** A detail scene keeps the scale the hero had before round A: the zoom headroom (detailZoom) is measured from it. */
const DETAIL_SCALE = 0.44;
/** Round A: the product's zone ends at 0.84 H in a stage film (ZONE.productBottom 0.78): no text stands there but the end card's. */
const STAGE_FOOT = 0.84;
const r4 = (n: number) => Math.round(n * 10000) / 10000;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const CUT = { kind: "cut", duration: 0 } as const;

// MARK: The 18 films (10.6)

/**
 * H hook, M match cut (the pose stays, the ground changes), F the one real-photo beat, D detail,
 * P price, S pass, N turn, C run pose, A / B strobe poses, X split ground, W a reason (neden).
 */
export type StageCode = "H" | "M" | "F" | "D" | "P" | "S" | "N" | "C" | "A" | "B" | "X" | "W";
/** "glow": Quiet's light cover in December, the second light role with a soft light behind the product. */
export type StageRole = GroundRole | "pool" | "split" | "glow";
/**
 * A named join into a scene (9.1), all of the 1.2.0 binary: wipe, flash, push, zoom, blur, and the whip with its
 * direction (L: the picture travels left, the new scene enters from the right). Absent = a hard cut. "fade" (a
 * dissolve) is the December build's and plays only into Quiet's end card (`fadeEnd`): between two poses of one
 * product the renderer would show the product twice.
 */
export type StageJoin = "wipe" | "flash" | "push" | "zoom" | "blur" | "whipL" | "whipR" | "whipU" | "whipD";
const JOINS: Record<StageJoin, SceneTransition> = {
  wipe: { kind: "wipe", duration: 0.25 },
  flash: { kind: "flash", duration: 0 },
  push: { kind: "push", duration: 0.3 },
  zoom: { kind: "zoom", duration: 0.25 },
  blur: { kind: "blur", duration: 0.3 },
  whipL: { kind: "whip", duration: 0.25, direction: "left" },
  whipR: { kind: "whip", duration: 0.25, direction: "right" },
  whipU: { kind: "whip", duration: 0.25, direction: "up" },
  whipD: { kind: "whip", duration: 0.25, direction: "down" },
};
export const joinOf = (j: StageJoin | undefined): SceneTransition => (j ? { ...JOINS[j] } : { ...CUT });
/** [code, ground role (null: the photo), start in seconds, named join into the scene (9.1)]. */
export type StageRow = readonly [code: StageCode, role: StageRole | null, start: number, join?: StageJoin];
export type StageFilm = {
  rows: readonly StageRow[];
  /** When the hero price lands (seconds). */
  price: number;
  /** When the chip starts, for the films whose hook and hero leave a stretch without a word. */
  chip?: number;
  /** The rows under a text cap of six (1.2.0), where they differ. */
  low?: readonly StageRow[];
  /** The join into the end card (a cut's own `joinEnd` and Quiet's December dissolve come first). */
  end?: StageJoin;
};

// MARK: Signatures (round A: rhythm, joins, poses, grounds)
//
// One signature per cut: its rhythm (scene length in seconds; one beat is 60 / bpm), its joins, its poses and its
// grounds. No two cuts share their join set and none is all hard cuts (stage-films.test.mjs).
//
//  stok       Retail 150 bpm: 0.8-1.4 s hammer; zoom, flash and whip joins; dark-light slabs; price band at 2.0 s.
//  fiyat      Retail 80 bpm: struck old price first, 1.1-1.5 s scenes; whips up and down; the photo late, between poses.
//  kargo      Retail 60 bpm: a scene per beat (1.0 s); the delivery moves sideways: whip left and wipe; price at 3.5 s.
//  doruk      Retail 80 bpm: the peak; flash into the photo and the price, two photo beats, strobe poses A B at the end.
//  neden      Retail 100 bpm: 0.9-1.8 s scenes; push, zoom and whip right; its reasons film pushes and whips up and down.
//  vitrin     Retail 100 bpm: the showcase; wipe, blur and a whip down; fewer, longer scenes (0.9-1.8 s), one pass.
//  signature  Quiet 120 bpm: the slow cut (1.0-2.5 s); blur and push only; pool hook, pass, photo, price, detail, turn.
//  sakin-luks Quiet 100 bpm: the calmest: holds of 1.8 and 2.4 s, blur and wipe, a turn at the end, a leak on the price.
//  detay      Quiet 120 bpm: detail first; zoom into the detail, blur out, wipe; the photo between two details.
//  kutu       Quiet 120 bpm: the product rises from the foot; push and wipe; price on dark, closing run poses.
//  lookbook   Quiet 96 bpm: pages; wipe, blur and one push; the photo on the second beat, price on dark, a turn.
//  ritim      Social 120 bpm: a beat per scene (1.0 s); flash on the match cut, whip left and right, zoom into the detail.
//  pop        Social 120 bpm: a pop-in on every scene; flash, whip up, zoom; the price late (5.0 s) after a run pose.
//  renk       Social 120 bpm: three colour flips in 2.25 s (0.75 s each, flash), then photo, detail, price by wipe.
//  karusel    Social 84 bpm: slow carousel beats (1.07 s); push, whip left, wipe; slides across a pass pose.
//  yorum      Social 75 bpm: blur into the match, whip right into the split, push into a long price (2.8 s).
//  kaydirma   Social 100 bpm: the swipe: every join pulls left (whip left, wipe); split ground, then the price.
//  kanit      Social 96 bpm: the proof; zoom, wipe, flash; detail on the second beat, run poses around the price.

// One film per line, like the shot lists. No two films of a family share their blocking: where the
// real photo comes (F), where the camera goes close (D), whether the product passes (S), turns (N) or
// runs (C). A price scene never holds one layout past its window: the scenes after it change what the
// product does, not only the ground.
// prettier-ignore
export const STAGE_FILMS: Readonly<Record<string, StageFilm>> = {
  // Retail: Anton capitals, tag price, a run before the stack end card.
  stok: { price: 3.0, end: "zoom", rows: [["H", "dark", 0], ["F", null, 1.2, "zoom"], ["P", "darkest", 2.0, "flash"], ["C", "light", 3.4, "whipL"], ["D", "light2", 4.2, "zoom"], ["C", "darkest", 5.2, "flash"], ["C", "light2", 6.2, "whipR"]] },
  fiyat: {
    price: 0.75,
    end: "whipD",
    rows: [["P", "darkest", 0], ["S", "dark", 1.5, "whipU"], ["C", "light", 2.625, "whipD"], ["D", "light2", 3.75, "wipe"], ["F", null, 5.25, "flash"], ["C", "darkest", 6.375, "whipU"]],
    // Six texts (1.2.0): no place for a chip beside the old price, so the price stays up and the scenes under it are poses.
    low: [["P", "darkest", 0], ["S", "dark", 1.5, "whipU"], ["C", "light", 2.625, "whipD"], ["C", "light2", 3.75, "wipe"], ["C", "light", 5.25, "flash"], ["C", "darkest", 6.375, "whipU"]],
  },
  kargo: { price: 3.5, end: "whipL", rows: [["H", "dark", 0], ["F", null, 2.0, "whipL"], ["P", "darkest", 3.0, "wipe"], ["C", "light", 4.5, "wipe"], ["D", "light2", 5.5, "zoom"], ["S", "light", 6.5, "whipL"], ["C", "darkest", 7.5, "wipe"]] },
  doruk: { price: 4.125, rows: [["H", "dark", 0], ["F", null, 1.5, "flash"], ["P", "darkest", 2.625, "flash"], ["S", "dark", 3.75, "zoom"], ["D", "light2", 5.25, "zoom"], ["F", null, 6.375, "whipR"], ["S", "light", 7.5, "flash"], ["A", "darkest", 8.625], ["B", "light", 9.375, "flash"]] },
  neden: { price: 4.2, end: "whipR", rows: [["H", "dark", 0], ["F", null, 1.2, "push"], ["S", "light", 2.1, "zoom"], ["P", "darkest", 3.6, "whipR"], ["C", "light", 5.4, "push"], ["D", "light2", 6.3, "zoom"], ["C", "darkest", 7.5, "whipR"], ["C", "light", 8.4, "push"]] },
  vitrin: { price: 3.3, end: "blur", rows: [["H", "dark", 0], ["F", null, 1.5, "blur"], ["P", "darkest", 2.7, "wipe"], ["D", "light", 4.5, "blur"], ["S", "light2", 5.7, "whipD"], ["C", "darkest", 6.6, "wipe"]] },
  // Quiet: serif, slot price, few cuts, the price under the product on the end card.
  signature: { price: 4.5, rows: [["H", "pool", 0], ["S", "darkest", 1.75, "blur"], ["F", null, 3.0, "push"], ["P", "dark", 4.0, "blur"], ["D", "tone", 6.5, "push"], ["N", "light", 8.0, "blur"], ["S", "darkest", 9.0, "push"]] },
  "sakin-luks": { price: 4.5, rows: [["H", "pool", 0], ["S", "darkest", 2.1, "blur"], ["P", "dark", 3.9], ["F", null, 6.3, "wipe"], ["C", "darkest", 7.5, "blur"], ["N", "tone", 9.0]] },
  detay: { price: 4.0, chip: 5.25, rows: [["H", "pool", 0], ["D", "light", 1.5, "zoom"], ["P", "dark", 3.0, "blur"], ["F", null, 5.25, "wipe"], ["D", "darkest", 6.0, "zoom"], ["N", "light", 7.25, "push"], ["C", "tone", 8.5, "blur"], ["S", "darkest", 9.5, "wipe"]] },
  kutu: { price: 3.5, rows: [["H", "pool", 0], ["D", "darkest", 2.0, "push"], ["P", "dark", 3.25, "wipe"], ["F", null, 5.0, "push"], ["S", "darkest", 6.0, "wipe"], ["C", "tone", 7.25, "push"]] },
  lookbook: { price: 3.125, rows: [["H", "pool", 0], ["F", null, 1.25, "wipe"], ["P", "dark", 2.8125, "blur"], ["D", "tone", 4.6875, "wipe"], ["N", "darkest", 5.9375, "push"]] },
  // Social: stickers, the numeral late, a punch on every beat, row end card.
  ritim: { price: 6.5, chip: 2.0, rows: [["H", "light", 0], ["M", "accent", 1.0, "flash"], ["F", null, 2.0, "whipL"], ["D", "light2", 3.0, "zoom"], ["X", "split", 4.0, "flash"], ["C", "accent", 5.0, "whipU"], ["P", "darkest", 6.0, "flash"], ["C", "dark", 7.5, "zoom"]] },
  pop: { price: 5.5, chip: 2.0, rows: [["H", "light", 0], ["M", "accent", 1.0, "flash"], ["F", null, 2.0, "whipU"], ["D", "light2", 3.0, "zoom"], ["C", "accent", 4.0, "flash"], ["P", "darkest", 5.0, "whipU"]] },
  renk: { price: 5.5, chip: 3.25, end: "wipe", rows: [["H", "split", 0], ["M", "accent", 1.0, "flash"], ["M", "light2", 1.75, "flash"], ["M", "light", 2.5, "flash"], ["F", null, 3.25, "whipD"], ["D", "light2", 4.0, "zoom"], ["P", "darkest", 5.0, "wipe"], ["C", "dark", 6.5, "whipD"]] },
  karusel: { price: 5.0, chip: 1.071, rows: [["H", "light", 0], ["S", "accent", 1.071, "whipL"], ["F", null, 2.143, "push"], ["D", "light2", 2.857, "zoom"], ["C", "darkest", 3.929, "whipL"], ["P", "darkest", 4.643, "wipe"], ["C", "dark", 6.071, "push"]] },
  yorum: { price: 6.0, chip: 2.0, rows: [["H", "light", 0], ["M", "light2", 1.2, "blur"], ["F", null, 2.0, "whipR"], ["X", "split", 2.8, "whipR"], ["D", "light", 4.0, "zoom"], ["P", "darkest", 5.6, "push"]] },
  kaydirma: { price: 5.4, chip: 1.8, rows: [["H", "accent", 0], ["M", "light", 0.9, "wipe"], ["F", null, 1.8, "whipL"], ["X", "split", 2.7, "whipL"], ["D", "light2", 3.6, "whipL"], ["P", "darkest", 4.8, "whipL"], ["C", "dark", 6.3, "wipe"]] },
  kanit: { price: 5.3125, chip: 1.25, rows: [["H", "light", 0], ["F", null, 1.25, "zoom"], ["D", "light2", 2.1875, "wipe"], ["C", "accent", 3.4375, "flash"], ["P", "darkest", 4.6875, "wipe"], ["C", "darkest", 6.25, "zoom"]] },
};

/**
 * neden with the seller's three lines (10.6): the hook, the price at 20 %, then a numeral with its
 * reason on alternating dark grounds. Next native build only: the six texts of 1.2.0 have no place for them.
 */
// prettier-ignore
export const REASONS_FILM: StageFilm = { price: 2.4, rows: [["H", "darkest", 0], ["P", "dark", 1.8, "push"], ["W", "darkest", 4.2, "whipU"], ["W", "dark", 6.0, "whipD"], ["W", "darkest", 7.8, "whipU"]] };
/** The film `cutId` plays: neden's reasons film with three lines on the next build, else its row of STAGE_FILMS. */
export const stageFilm = (cutId: string, lines: readonly string[] | undefined, s4: boolean): StageFilm =>
  cutId === "neden" && s4 && (lines?.length ?? 0) >= 3 ? REASONS_FILM : (STAGE_FILMS[cutId] ?? STAGE_FILMS.signature);

// MARK: Punch (9.3)

/**
 * A hard step in scale on each of `times` (scene seconds), as camera cuts onto the product's
 * centre: 3.5 % over, back in 4 frames. The steps climb 1.08, 1.15, 1.22. `soft`: Quiet's single
 * step, no overshoot.
 */
export function punches(times: readonly number[], soft = false): ProductShot[] {
  const steps = [1.08, 1.15, 1.22];
  const shot = (t: number, zoom: number): ProductShot => ({ t: r4(t), zoom: r4(zoom), focusX: 0, focusY: 0 });
  return times
    .slice(0, steps.length)
    .flatMap((t, i) => (soft ? [shot(t, steps[i])] : [shot(t, steps[i] + 0.035), shot(t + 0.133, steps[i])]));
}
const topZoom = (shots: readonly ProductShot[]) => Math.max(1, ...shots.map((s) => s.zoom));
/** Beats `from`, `from + step`, ... of a scene `len` long that leave the punch time to settle. */
const beatsIn = (len: number, beat: number, from: number, step: number): number[] => {
  const out: number[] = [];
  for (let k = from; k * beat < len - 0.25; k += step) out.push(r4(k * beat));
  return out;
};

// MARK: The product's box

export type Geo = {
  /** Frame pixels. */
  frame: Px;
  /** Cut-out width / height; 1 when its size is unknown. */
  aspect: number;
  /** Scale caps (look.ts scaleCap): the hero, and the big poses (0.9 W). */
  hero: number;
  big: number;
  /** December: a bleed pass, 1.1 W wide at 1.5 frame pixels per source pixel (look2("fade")). */
  bleed: number;
  /** The scale drawn at 1.2 frame pixels per source pixel: scale x camera zoom stays under it (a punch counts). */
  sharp: number;
};

/** The frame box of the cut-out at `key` under a camera zoom onto its centre (x in widths, y in heights). */
export function productBox(key: Pick<ProductKey, "x" | "y" | "scale" | "rotation" | "yaw">, g: Geo, zoom = 1) {
  const fa = g.frame.width / g.frame.height;
  const a = (Math.abs(key.rotation) * Math.PI) / 180;
  const wide = g.aspect * Math.abs(Math.cos((key.yaw * Math.PI) / 180));
  const h = key.scale * zoom * (Math.cos(a) + wide * Math.sin(a));
  const w = (key.scale * zoom * (wide * Math.cos(a) + Math.sin(a))) / fa;
  return { left: key.x - w / 2, right: key.x + w / 2, top: key.y - h / 2, bottom: key.y + h / 2, w, h };
}

/**
 * The same box under a punch as the renderer draws it. The camera of a punch cannot leave the frame:
 * its focus stops 1 / 2z short of the frame's edges, so a product off the frame's middle also moves
 * toward the middle as it grows.
 */
export function punchedBox(key: Pick<ProductKey, "x" | "y" | "scale" | "rotation" | "yaw">, g: Geo, zoom: number) {
  const b = productBox(key, g, zoom);
  if (zoom <= 1.0001) return b;
  const at = (v: number) => 0.5 + zoom * (v - clamp(v, 0.5 / zoom, 1 - 0.5 / zoom));
  const dx = at(key.x) - key.x,
    dy = at(key.y) - key.y;
  return { ...b, left: b.left + dx, right: b.right + dx, top: b.top + dy, bottom: b.bottom + dy };
}

type Pose = {
  t: number;
  x?: number;
  /** Offset from the zone's centre (frame heights). */
  dy?: number;
  /** Scale relative to the scene's rest scale. */
  r?: number;
  rot?: number;
  yaw?: number;
  ease?: Ease;
  /** On its way in from outside the zone: not part of the fitted box. */
  off?: boolean;
  /** A start below the zone stays inside the frame: the rise begins with the whole product in view. */
  keep?: boolean;
};
type Shape = { poses: Pose[]; big?: boolean; max?: number; /** May run past the frame's sides. */ bleed?: boolean };

/**
 * Keys for `shape` inside `zone` (frame heights): the largest scale under the caps at which the
 * turned box, the largest punch included, stays inside the zone and the frame.
 */
function place(g: Geo, shape: Shape, zone: { top: number; bottom: number }, zoom: number, tilt = 99): ProductKey[] {
  // A product that stands (a jar, a bag of coffee) tips over when it tilts with its shadow: 2 degrees at most.
  if (tilt < 99) shape = { ...shape, poses: shape.poses.map((p) => (p.rot === undefined ? p : { ...p, rot: clamp(p.rot, -tilt, tilt) })) };
  const unit = (p: Pose): ProductKey => ({ t: 0, x: 0.5, y: 0.5, scale: p.r ?? 1, rotation: p.rot ?? 0, opacity: 1, yaw: p.yaw ?? 0, ease: "linear" });
  const rest = shape.poses.filter((p) => !p.off);
  const boxes = rest.map((p) => productBox(unit(p), g, zoom));
  const room = Math.max(0.12, zone.bottom - zone.top);
  // (the punch multiplies the scale: the sharpness cap covers both together)
  const cap = Math.min(shape.bleed ? g.bleed : Math.min(shape.big ? g.big : g.hero, g.sharp / Math.max(1, zoom)), shape.max ?? 9);
  let s = Math.min(
    cap / Math.max(...shape.poses.map((p) => p.r ?? 1)),
    room / Math.max(...boxes.map((b) => b.h)),
    (shape.bleed ? 1.1 : 0.94) / Math.max(...boxes.map((b) => b.w)),
  );
  let y = zone.top + room / 2;
  if (zoom > 1.001) {
    // A product below the frame's middle moves up as a punch grows it (punchedBox: the card of a photo
    // ran into the name above it). The punched box keeps the zone's top: the product stands lower, or is
    // a little smaller.
    const tall = Math.max(...rest.map((p) => productBox(unit(p), g).h));
    for (let i = 0; i < 12; i++) {
      const half = (tall * s) / 2;
      const over = zone.top - (0.5 + zoom * (y - clamp(y, 0.5 / zoom, 1 - 0.5 / zoom)) - half * zoom);
      if (over <= 1e-4) break;
      const down = Math.min(over, Math.max(0, zone.bottom - (y + half)));
      if (down > 1e-4) y += down;
      else s *= 0.96;
    }
  }
  return shape.poses.map((p) => {
    const half = (productBox(unit(p), g, zoom).w * s) / 2;
    // (a bleed pass slides freely only once it is wider than the frame's safe width: the scene is then sent with `bleed`)
    const x = p.off || half >= (shape.bleed ? 0.47 : 0.48) ? (p.x ?? 0.5) : clamp(p.x ?? 0.5, 0.02 + half, 0.98 - half);
    return {
      t: r4(p.t),
      x: r4(x),
      y: r4(y + (p.keep && p.dy ? Math.min(p.dy, Math.max(0, 0.985 - (y + (productBox(unit(p), g, zoom).h * s) / 2))) : (p.dy ?? 0))),
      scale: r4(s * (p.r ?? 1)),
      rotation: p.rot ?? 0,
      opacity: 1,
      yaw: p.yaw ?? 0,
      ease: p.ease ?? "linear",
    };
  });
}

/** A key pair on each punch: the tilt flips with it (9.3). Returns the poses and the tilt it ends on. */
function flips(hits: readonly number[], from: number): { poses: Pose[]; rot: number } {
  let rot = from;
  const poses: Pose[] = [];
  for (const t of hits) {
    poses.push({ t, rot });
    rot = rot < 0 ? 5 : -5;
    poses.push({ t: t + 0.133, rot, ease: "back" });
  }
  return { poses, rot };
}

type Want = {
  code: StageCode;
  fam: LookContext["look"]["family"];
  cutId: string;
  len: number;
  /** Which run pose (C, A, B): 0 big-left, 1 upright, 2 right. */
  pose: number;
  /** Punch times: the Social tilt flips on them. */
  hits: readonly number[];
  /** Scene seconds the hero price lands at (P), or -1. */
  landing: number;
  /** The film's first frame: the product is already at rest. */
  first: boolean;
  /** A tall product (W): it may fill its zone. */
  tall?: boolean;
  /** December: the pass (S) may bleed off the frame's sides and slides at 0.24 W per second. */
  bleed?: boolean;
  /** The cut's own side (CutLook.mirror): the product drifts and passes the other way. */
  mirror?: boolean;
};

/** The four moves of 9.2 as poses per scene code (10.4, 7.2). */
/**
 * Round A: the slow continuous push. Every pose's scale ramps from (1 - amount) of its rest size up to it over
 * the scene (linear between the keys of a hit, ease inOut on a scene that is one move), so no cut-out scene stands
 * still. Family: Retail 10 %, Quiet 8 %, Social 12 %. The fit of `place` still holds the largest pose inside the caps.
 */
const PUSH = { retail: 0.1, quiet: 0.08, social: 0.12 } as const;
function pushed(shape: Shape, w: Want): Shape {
  if (w.code === "W" || w.len < 0.5) return shape;
  const a = PUSH[w.fam];
  const last = shape.poses.length - 1;
  return {
    ...shape,
    poses: shape.poses.map((p, i) => ({
      ...p,
      r: r4((p.r ?? 1) * (1 - a * (1 - Math.min(1, p.t / w.len)))),
      ...(p.ease === undefined && i === last && last <= 2 ? { ease: "inOut" as const } : {}),
    })),
  };
}
function shapeOf(w: Want): Shape {
  const shape = pushed(shapeOf1(w), w);
  // The mirror image: x about the middle, tilt and turn reversed.
  return w.mirror && (w.code === "P" || w.code === "S" || w.code === "N")
    ? { ...shape, poses: shape.poses.map((p) => ({ ...p, ...(p.x !== undefined ? { x: 1 - p.x } : {}), ...(p.rot !== undefined ? { rot: -p.rot } : {}), ...(p.yaw !== undefined ? { yaw: -p.yaw } : {}) })) }
    : shape;
}
/** The poses of `shapeOf0` with the product big (0.9 W cap, the zone decides): the hook, the price, the pass, the turn. */
function shapeOf1(w: Want): Shape {
  const shape = shapeOf0(w);
  return w.code === "H" || w.code === "P" || w.code === "N" || w.code === "X" ? { big: true, ...shape } : shape;
}
function shapeOf0(w: Want): Shape {
  const { code, fam, cutId, len } = w;
  const mid = (t: number, part = 2) => Math.min(t, len / part);
  switch (code) {
    case "H": {
      if (cutId === "kutu")
        // The product rises out of the frame's foot.
        return { poses: [{ t: 0, dy: 0.14, r: 0.92 / 1.03, off: true }, { t: mid(0.5), r: 1 / 1.03, ease: "back" }, { t: len, r: 1 }] };
      if (fam === "quiet" && cutId !== "detay")
        return {
          poses: [{ t: 0, r: 0.96, yaw: cutId === "sakin-luks" ? -16 : -22 }, { t: len, r: 1, yaw: 0 }],
          // sakin-luks: the widest margins.
          ...(cutId === "sakin-luks" ? { max: 0.4 } : {}),
        };
      if (fam === "social") {
        const pop = cutId === "pop";
        const open: Pose[] = pop
          ? // (from 0.8: frame 0 is the poster)
            [{ t: 0, r: 0.8 }, { t: mid(0.25), ease: "back" }]
          : [{ t: 0, rot: -4 }, { t: mid(0.2, 3), dy: -0.015, rot: -4, ease: "out" }, { t: mid(0.43), rot: -4, ease: "back" }];
        const f = flips(w.hits.filter((t) => t > 0.45 && t + 0.2 < len), pop ? 0 : -4);
        return { poses: [...open, ...f.poses, { t: len, rot: f.rot + (f.rot < 0 ? 1.5 : f.rot > 0 ? -1.5 : 2) }] };
      }
      return {
        poses: [
          { t: 0, x: cutId === "kargo" ? 0.62 : 0.5, r: 0.97 / 1.03, rot: -5 },
          { t: mid(0.45), r: 1 / 1.03, rot: -2, ease: "out" },
          { t: len, r: 1, rot: 3 },
        ],
      };
    }
    case "P": {
      if (fam === "retail")
        return w.first
          ? { poses: [{ t: 0, r: 0.97, rot: 8 }, { t: mid(0.45), rot: 4, ease: "out" }, { t: len, x: 0.55, rot: 1 }] }
          : // It arrives from below while the old price is read.
            { poses: [{ t: 0, dy: 0.27, rot: 14, off: true, keep: true }, { t: mid(0.47), rot: 7, ease: "out" }, { t: len, x: 0.55, rot: 1 }] };
      if (fam === "quiet") return { poses: [{ t: 0, yaw: -12 }, { t: len, r: 1 / 1.12, yaw: 6, ease: "out" }] };
      const poses: Pose[] = [{ t: 0, r: cutId === "pop" ? 0.5 : 0.6, rot: -4 }, { t: mid(0.33, 3), rot: -4, ease: "back" }];
      // A hop when the numeral lands.
      const hop = w.landing;
      if (hop > 0.4 && hop + 0.3 < len) poses.push({ t: hop - 0.02, rot: -4 }, { t: hop, dy: -0.015, rot: -4 }, { t: hop + 0.23, rot: -4, ease: "back" });
      return { poses: [...poses, { t: len, rot: -1 }] };
    }
    case "S": {
      const d = w.bleed ? Math.min(0.12, 0.12 * len) : fam === "quiet" ? 0.07 : 0.1;
      const bleed = w.bleed ? { bleed: true } : {};
      return fam === "quiet"
        ? { big: true, ...bleed, poses: [{ t: 0, x: 0.5 - d, yaw: 10 }, { t: len, x: 0.5 + d, yaw: -4 }] }
        : { big: true, ...bleed, poses: [{ t: 0, x: 0.5 - d, rot: 9 }, { t: len, x: 0.5 + d, rot: 3 }] };
    }
    case "N":
      return { poses: [{ t: 0, r: 1 / 1.03, yaw: -26 }, { t: len, yaw: 18 }] };
    case "D":
      // (not big: the camera goes closer, scale x zoom stays under 1.2 px per source pixel)
      return { max: DETAIL_SCALE, poses: [{ t: 0, r: 1 / 1.04 }, { t: len }] };
    case "W": {
      // A reason: the settle, tilting the other way each time.
      const d = w.pose % 2 ? -1 : 1;
      return {
        max: w.tall ? 0.44 : 0.34,
        poses: [{ t: 0, r: 0.97 / 1.03, rot: -3 * d }, { t: mid(0.45), r: 1 / 1.03, rot: -1.5 * d, ease: "out" }, { t: len, r: 1, rot: 1.5 * d }],
      };
    }
    case "X": {
      const f = flips(w.hits.filter((t) => t + 0.2 < len), -4);
      // (it also grows a little: a product that stands is not tilted, and must still move)
      return { poses: [{ t: 0, r: 0.97, rot: -4 }, ...f.poses, { t: len, rot: f.rot + (f.rot < 0 ? 1.5 : -1.5) }] };
    }
    default:
      // C, A, B: the run poses.
      // (each also trucks and grows a little: a product that stands is not tilted, and must still move)
      return w.pose === 0
        ? { big: true, poses: [{ t: 0, x: 0.4, r: 0.96, rot: -10 }, { t: len, x: 0.47, rot: -4 }] }
        : w.pose === 1
          ? { big: true, poses: [{ t: 0, r: 0.82 }, { t: len, r: 0.9, ease: "out" }] }
          : { big: true, poses: [{ t: 0, x: 0.6, r: 0.91, rot: 10 }, { t: len, x: 0.53, r: 0.95, rot: 5 }] };
  }
}

// MARK: The film (10.5)

export type StageAt = {
  cutId: string;
  bpm: number;
  duration: number;
  /** Where the end card starts (look.ts endAt). */
  endAt: number;
  cutout: string;
  cutoutSize: Px | null;
  /** The one real-photo beat's picture, and its size. */
  photo: string;
  /** A second selected photo must play even when it cannot fill the frame. */
  includePhoto?: boolean;
  photoSize: Px | null;
  frame: Px;
  /** Texts the binary takes (the reserve already taken off). */
  cap: number;
  /** The cut is about the struck old price (fiyat). */
  oldFirst: boolean;
  /** The cut's own texts (strobe letters), dropped where the price scene or the end card plays. */
  own: ProductText[];
  /** Named join into the end card (doruk). */
  joinEnd?: "flash";
  /** The seller's key points (up to 3): neden's reasons, else a caption plate in each detail scene. Next build only. */
  lines?: readonly string[];
};
export type StageResult = {
  scenes: ProductScene[];
  texts: ProductText[];
  sweeps: { start: number; duration: number }[];
  insets: InsetCard[];
  /** December (LOOK-V2 16): flat shapes under the texts, frame jolts. */
  shapes?: ProductShape[];
  shakes?: ProductShake[];
  /** A stage film: the row code of each scene (H, M, F, D, P, S, N, C, A, B, X, W; "E" the end card). camera.ts shootStage3d reads it. */
  codes?: string[];
};

/**
 * Can the cut-out stand on a flat ground (LOOK-V2 10.2)? Two measures of the mask, no product id:
 * `fill`, the opaque share of its box (0.90 or more: the backdrop came with it, a glass keeps its blue
 * wall), and `share`, its area against the photo's (under 0.17: a small cut of the picture, a ragged
 * edge on few pixels). The sample masks that stand sit at fill 0.40 to 0.83 and share 0.18 to 0.28; the
 * two that do not at fill 0.93 and share 0.16. Older builds report no fill, so only share is checked.
 */
export const MASK_LIMITS = { fill: 0.9, share: 0.17 } as const;
export function cutoutTrusted(cutout: (Px & { fill?: number }) | null | undefined, photo: Px | null | undefined): boolean {
  if (!cutout) return true; // (size unknown: nothing to measure; "usable" already needs a cut-out)
  if (cutout.fill !== undefined && cutout.fill >= MASK_LIMITS.fill) return false;
  if (!photo || !(photo.width > 0) || !(photo.height > 0)) return true;
  // (the native cut-out scales the photo to 2048 px on the long side before cropping: the photo gets the same scale)
  const k = Math.min(1, 2048 / Math.max(photo.width, photo.height));
  return (cutout.width * cutout.height) / (photo.width * k * photo.height * k) >= MASK_LIMITS.share;
}

/** The cut-out's geometry for `at`, or null when it is too small for the stage (10.2: the frame kit). */
export function stageGeo(at: Pick<StageAt, "cutoutSize" | "frame">): Geo | null {
  const hero = scaleCap(at.cutoutSize, at.frame, 0.84, STAGE_HERO);
  if (hero < 0.26) return null;
  return {
    frame: at.frame,
    aspect: at.cutoutSize && at.cutoutSize.height > 0 ? at.cutoutSize.width / at.cutoutSize.height : 1,
    hero,
    big: scaleCap(at.cutoutSize, at.frame, 0.895, 0.9),
    bleed: at.cutoutSize && at.cutoutSize.height > 0 ? r4(Math.min(scaleCap(at.cutoutSize, at.frame, 1.1, 0.9), (1.5 * at.cutoutSize.height) / at.frame.height)) : 0.9,
    // (a small cut-out that only reaches the stage at 1.5 keeps its hero scale)
    sharp: at.cutoutSize && at.cutoutSize.height > 0 ? Math.max(hero, (1.2 * at.cutoutSize.height) / at.frame.height) : 9,
  };
}

/** A card's scale: 0.76 W wide at most, 0.62 H tall, 1.5 frame pixels per source pixel (a card is not read at pixel level). */
function cardScale(size: Px | null, frame: Px): number {
  if (!size || !(size.width > 0) || !(size.height > 0)) return 0.5;
  const wide = (0.76 * (frame.width / frame.height) * size.height) / size.width;
  return r4(Math.min(0.62, wide, (1.5 * size.height) / frame.height));
}

/** A small photo tilts on a solid ground instead of being stretched to full screen. */
export function photoCard(image: string, size: Px | null, frame: Px, row: { start: number; end: number }, ground: string): ProductScene {
  const h = cardScale(size, frame);
  const pose = (t: number, x: number, rot: number, k: number): ProductKey => ({
    t: r4(t), x, y: 0.5, scale: r4(h * k), rotation: rot, opacity: 1, yaw: 0, ease: "linear",
  });
  return {
    start: row.start, image, mode: "cutout",
    keys: [pose(0, 0.53, -3, 0.94), pose(row.end - row.start, 0.47, 2, 1)],
    transition: { ...CUT }, background: flatGround(ground),
  };
}

type Raw = { code: StageCode; role: StageRole | null; start: number; join?: StageJoin };
type Row = Raw & { end: number; /** December: Retail's palette flip, the hook's second half on the dark role. */ flip?: boolean };

/**
 * The rows of the December build (10.6, 16 S1): dark type without a shadow lets the hooks stand on
 * light grounds. Retail's hook opens on the light role and flips to the dark one at its half (a match
 * cut: the palette flip); Quiet's cover is the light "glow" ground and its price stands on the light role.
 */
function decemberRows(rows: Row[], fam: LookContext["look"]["family"], bpm: number): Row[] {
  if (fam === "social") return rows;
  return rows.flatMap((r, i): Row[] => {
    if (fam === "quiet") return r.code === "H" ? [{ ...r, role: "glow" }] : r.code === "P" ? [{ ...r, role: "light" }] : [r];
    if (r.code !== "H" || i > 0) return [r];
    const half = onGrid((r.start + r.end) / 2, bpm);
    // The flip is one more cut-out set-up (10.3: at most 8 with the end card): a film of seven has no room for it.
    const full = rows.filter((x) => x.code !== "F").length > 6;
    if (full || half - r.start < 0.6 || r.end - half < 0.6) return [{ ...r, role: "light" }];
    return [
      { ...r, role: "light", end: half },
      { code: "M", role: "dark", start: half, end: r.end, flip: true },
    ];
  });
}

/** The film's rows for this material (10.5 step 2): no price = P plays as N, no detail = D as C, no photo beat = a D or the scene before. */
function rowsFor(film: StageFilm, at: StageAt, hasPrice: boolean, canF: boolean, canD: boolean): Row[] {
  let rows: Raw[] = (at.cap <= 6 && film.low && !at.includePhoto ? film.low : film.rows).map(([code, role, start, join]) => ({ code, role, start: onGrid(start, at.bpm), join }));
  if (at.includePhoto && film === REASONS_FILM)
    rows.splice(2, 0, { code: "F", role: null, start: onGrid(3.3, at.bpm), join: "wipe" });
  if (!hasPrice)
    rows = rows.map((r, i) => (r.code !== "P" ? r : i === 0 ? { code: "H", role: "dark", start: r.start } : { code: "N", role: r.role, start: r.start }));
  rows = rows.map((r) => (r.code === "D" && !canD ? { ...r, code: "C" } : r));
  // Six texts (1.2.0): the sixth place is the old price or a badge, so no chip can follow the price. A
  // detail after the price scene would end the price there: it plays as a pose, and the price stays up.
  const pAt = rows.findIndex((r) => r.code === "P");
  if (at.cap <= 6 && pAt >= 0) rows = rows.map((r, i) => (i > pAt && r.code === "D" ? { ...r, code: r.role === "tone" ? "N" : "C" } : r));
  const out: Raw[] = [];
  rows.forEach((r, i) => {
    if (r.code === "F" && !canF && !at.includePhoto) {
      // A detail takes its slot; next to another detail its time joins the scene before.
      if (canD && rows[i + 1]?.code !== "D" && out.at(-1)?.code !== "D") out.push({ ...r, code: "D", role: "light" });
      return;
    }
    out.push(r);
  });
  return out.map((r, i) => ({ ...r, end: out[i + 1]?.start ?? at.endAt }));
}

const Y = (c: LookContext, y: number) => (c.layout.box ? c.layout.y(y) : y);

/**
 * The cut-out alone on `ground` for a slot of a photo-led film that a photo may not take (12, F5,
 * F7): a turn (N) when there is time for one, else run pose `pose` (C). No text of its own: the
 * product keeps the zone under the chip.
 */
export function poseScene(
  c: LookContext,
  g: Geo,
  at: { start: number; end: number; image: string; ground: string; pose: number },
): ProductScene {
  const len = at.end - at.start;
  const zone = { top: Y(c, 0.24), bottom: Y(c, c.layout.box ? ZONE.productBottom : STAGE_FOOT) };
  const want: Want = { code: len >= 1.3 ? "N" : "C", fam: c.look.family, cutId: "", len, pose: at.pose % 3, hits: [], landing: -1, first: false };
  return { start: at.start, image: at.image, mode: "cutout", keys: place(g, shapeOf(want), zone, 1), transition: { ...CUT }, background: flatGround(at.ground) };
}

/**
 * A reason (scene W, 10.4): the numeral in the family's NUMBER face with the seller's line, both
 * plain on the dark ground. `beside`: the line stands beside the numeral (every line of the film
 * fits there at label size: one layout for all three); else it goes under it on a line of its own.
 */
function reasonTexts(c: LookContext, n: number, line: string, start: number, end: number, ground: string, beside: boolean) {
  const { layout, pal } = c, num = numberFace(c.look.family, c.s4 && !c.layout.box);
  const color = typeOn(ground, pal);
  const numeral = styledText(String(n), start, end, 0, { font: num.font, tracking: num.tracking, size: Math.max(SIZE_FLOOR, r4(0.2 * layout.text)), animation: "pop", color, x: 0.2 });
  const top = stackTop(c), nh = boxOf(numeral, layout, c.logo).h;
  numeral.y = r4(top + nh / 2);
  const reason = reasonLine(c, line, beside);
  Object.assign(reason, { start: r4(start + 0.15), end, color });
  let bottom = top + nh;
  if (beside) reason.y = numeral.y;
  else {
    const rh = boxOf(reason, layout, c.logo).h;
    reason.y = r4(bottom + GAP.text * layout.tall + rh / 2);
    bottom = reason.y + rh / 2;
  }
  return { numeral, reason, bottom };
}
/** A reason's line at label size: beside the numeral (centre x 0.61) or on its own line, fitted to the frame. */
function reasonLine(c: LookContext, line: string, beside: boolean): ProductText {
  const size = Math.max(SIZE_FLOOR, r4(0.055 * c.layout.text));
  return styledText(line, 0, 1, 0, {
    font: LABEL_FACE,
    size: beside ? size : fitLine(line, LABEL_FACE, 0, false, size, SIZE_FLOOR),
    animation: "rise",
    color: c.pal.cream,
    x: beside ? 0.61 : 0.5,
  });
}
/** Every line fits beside the numeral: one line, at most 0.56 W wide. */
const reasonsBeside = (c: LookContext, lines: readonly string[]) =>
  lines.every((l) => {
    const b = boxOf(reasonLine(c, l, true), c.layout);
    return b.lines === 1 && b.w <= 0.56;
  });

/**
 * A stage film (10.5): the cut-out through the cut's row of STAGE_FILMS on grounds from the palette,
 * the ladder's texts, the end card. `c` carries the film's words; a word that finds no place under
 * the text cap takes no room in the layout either (a dry run decides, as in the photo-led films).
 */
export function buildStageFilm(c: LookContext, at: StageAt, g: Geo): StageResult {
  const dry = layFilm(c, c, at, g);
  const kept = ladder(dry.parts, at.cap);
  const shown = (t: ProductText | null | undefined) => !!t && kept.includes(t);
  const film = layFilm(
    {
      ...c,
      kicker: shown(dry.parts.hook?.kicker) ? c.kicker : "",
      // A kicker that found no place as a pill is added after the build as a plain line: its room stays.
      hookAbove: c.hookAbove || (!!c.kicker && !shown(dry.parts.hook?.kicker)),
      oldPrice: shown(dry.parts.price?.old) ? c.oldPrice : "",
      saving: shown(dry.parts.price?.saving) ? c.saving : "",
    },
    { ...c, oldPrice: shown(dry.parts.end.old) ? c.oldPrice : "" },
    at,
    g,
  );
  const texts = ladder(film.parts, at.cap);
  // A shape stays only with the text it carries.
  const shapes = film.shapes.filter(({ of }) => texts.includes(of)).map(({ shape }) => shape);
  // The dissolve into the end card takes the type with it: what ends on the join fades out over it, the
  // card's first text fades in (the renderer dissolves the scenes only).
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  const dissolved = (t: ProductText): ProductText =>
    !film.fadeEnd
      ? t
      : near(t.end, at.endAt) && t.start < at.endAt
        ? { ...t, end: r4(at.endAt + 0.27), exit: "fade", exitDuration: 0.27 }
        : near(t.start, at.endAt) && t.animation === "cut"
          ? { ...t, animation: "fade", enter: 0.27 }
          : // (the product holds its pose through the dissolve: the price and the call line enter after it)
            t.start > at.endAt + 1e-6
            ? { ...t, start: r4(t.start + 0.27) }
            : t;
  return {
    scenes: film.scenes,
    codes: film.codes,
    texts: look2Texts(c, texts, true).map(dissolved),
    sweeps: film.sweeps.slice(0, 6),
    insets: [],
    ...(shapes.length ? { shapes } : {}),
    ...(film.shakes.length ? { shakes: film.shakes } : {}),
  };
}

function layFilm(c: LookContext, cardC: LookContext, at: StageAt, g: Geo) {
  // The reasons film spends its twelve texts on the reasons: the name is one item.
  if (stageFilm(at.cutId, at.lines, c.s4) === REASONS_FILM) c = { ...c, look: { ...c.look, wide: undefined } };
  const { pal, layout } = c,
    fam = c.look.family,
    beat = c.beat,
    tall = layout.tall;
  const hasPrice = !!c.price;
  const zF = photoZoom(at.photoSize, at.frame);
  const zD = detailZoom(Math.min(g.hero, DETAIL_SCALE), at.cutoutSize, at.frame);
  const film = stageFilm(at.cutId, at.lines, c.s4);
  const reasons = film === REASONS_FILM;
  // The photo plays only where it may push in a little and still be sharp; a detail needs 1.25.
  const l2 = c.l2;
  const rows0 = rowsFor(film, at, hasPrice, zF >= 1.05, zD >= 1.25);
  const rows = l2?.timing ? decemberRows(rows0, fam, at.bpm) : rows0;
  // December: plain type takes the type colour of each ground it stands on (the palette flip), so it
  // never limits the choice of a ground; shape-backed type needs both capabilities.
  const adapts = !!l2?.timing,
    deco = !!l2?.shapes && !!l2.timing;
  const flipsKicker = adapts && fam !== "social" && !c.kickerFill;
  const e0 = at.endAt;

  // Windows (6): the name to the first scene that is not its own; the hero to the end card, or to the next photo or detail.
  const pi = rows.findIndex((r) => r.code === "P");
  const p = pi >= 0 ? rows[pi] : null;
  const holdsName = (r: Row) => r.code === "M" || (fam === "quiet" && r.code === "S");
  let ni = 1;
  while (ni < rows.length && holdsName(rows[ni])) ni++;
  const nameEnd = rows[0].code === "P" ? rows[0].end : (rows[ni]?.start ?? e0);
  // The price lands 0.3 s into its scene at the latest (a small struck old price over a small product is a
  // weak frame); Retail's old price at display size (December) is a beat of its own and may hold to the film's time.
  const anchored = deco && fam === "retail" && !!c.oldPrice;
  const lead = anchored ? 9 : onGrid(0.3, at.bpm) || 0.3;
  // (a film that opens on its price with no old price to read first has the price on frame 0)
  const landing = !p ? e0 : pi === 0 && !c.oldPrice ? p.start : Math.min(clamp(onGrid(film.price, at.bpm), p.start, p.end - 1), r4(p.start + lead));
  const heroEnd = p ? (rows.slice(pi + 1).find((r) => r.code === "F" || r.code === "D" || r.code === "W")?.start ?? e0) : e0;
  // Chips: the stretches the name and the price scene leave without a word (a Sezon line holds the top band until 2 s).
  const from = Math.max(nameEnd, c.hookAbove ? 2 : 0);
  // (a reason is a word on screen: no chip over the reasons)
  const gaps = (p ? [[from, p.start], ...(reasons ? [] : [[heroEnd, e0]])] : []).filter(([a, b]) => b - a >= 0.7);
  const wordless = gaps.reduce((sum, [a, b]) => sum + b - a, 0);

  const live: { end: number; fill: string; color: string }[] = [];
  /** When the adapting plain texts end: while one is on screen the ground must take cream or ink type at 4.5:1. */
  const plainEnds: number[] = [];
  const typeable = (ground: string) => Math.max(contrast(pal.cream, ground), contrast(pal.ink, ground)) >= 4.5;
  const hold = (...texts: (ProductText | null)[]) =>
    texts.forEach((t) => {
      if (!t) return;
      if (adapts && !t.fill) plainEnds.push(t.end);
      else live.push({ end: t.end, fill: t.fill ?? "", color: t.color });
    });
  // The second colour of a panel ground (16, S2): a ground the product may stand on, a clear step off `main`.
  // (a palette whose light tones are the product's own hue, a tan bag: the dark roles, never that tone)
  const panelOn = (main: string) => [pal.light, pal.cream, pal.tone, pal.deep, pal.ink].find((col) => col !== main && carries(col, pal) && contrast(col, main) >= 1.15);
  // A price pill is carried by its own colours; a name plate in ink or cream wants a ground it stands off
  // from (`strict`), and takes 1.3:1 (3.2 rule 5) where the palette has nothing else for a new ground.
  const okAt = (start: number, strict: boolean, typed = false, dark = false) => (ground: string) =>
    (!typed || typeable(ground)) &&
    // (before December plain type is light: its scene needs a dark ground that carries cream, 5.3; a mid tone is none)
    (!dark || (typeOn(ground, pal) === pal.cream && contrast("#FFFFFF", ground) > contrast("#000000", ground))) &&
    live.every(
      (t) =>
        t.end <= start + 1e-6 ||
        (!t.fill ? contrast(t.color, ground) >= 4.5 : t.fill === pal.accent ? standsOff(t.fill, ground, strict ? 1.5 : 1.3) : contrast(t.fill, ground) >= (strict ? 2.2 : 1.3)),
    );
  const pick = (role: GroundRole, start: number, avoid?: string, typed = false, dark = false) => {
    const ground = groundFor(role, pal, avoid, okAt(start, true, typed, dark));
    return ground === avoid || !okAt(start, true, typed, dark)(ground) ? groundFor(role, pal, avoid, okAt(start, false, typed, dark)) : ground;
  };

  const scenes: ProductScene[] = [];
  /** The row code of each scene (the end card: "E"). */
  const codes: string[] = [];
  /** The flat ground under each scene (null: a photo). */
  const grounds: (string | null)[] = [];
  const shapes: { shape: ProductShape; of: ProductText }[] = [];
  const shakes: ProductShake[] = [];
  const sweeps: { start: number; duration: number }[] = [];
  const chips: ProductText[] = [];
  const device: ProductText[] = [];
  const captions: ProductText[] = [];
  let hook: HookTexts | null = null,
    price: PriceTexts | null = null;
  let reasonZone: { top: number; bottom: number } | null = null;
  let prevMain: string | undefined;
  let hookPanel: string | undefined;
  let lastKey: ProductKey | null = null;
  let run = 0;
  let photos = 0;
  const free = { top: Y(c, 0.24), bottom: Y(c, c.layout.box ? ZONE.productBottom : STAGE_FOOT) };
  // A tall product (a bottle, a bag of coffee) is narrow: it gets 0.38 H where the type leaves less, and may
  // stand down to 0.86 (its base may enter the platform's zone; a text may not).
  // A slim one (a bottle, aspect under 0.6) owns its zone: the type band ends at 0.40, the product gets 0.50 H down to 0.88.
  const slim = g.aspect < 0.6;
  const typeBottom = Y(c, slim ? 0.4 : ZONE.typeBottom);
  const foot = (top: number) =>
    slim ? Math.max(free.bottom, Math.min(Y(c, 0.88), top + 0.5)) : g.aspect < 0.8 ? Math.max(free.bottom, Math.min(Y(c, 0.86), top + 0.38)) : free.bottom;
  const tilt = c.stands ? 2 : 99;

  for (const [i, row0] of rows.entries()) {
    // The cut's own price ground (CutLook.priceGround): the price beat is not the family's picture again.
    const row = row0.code === "P" && c.look.priceForm === "split" && deco ? { ...row0, role: "split" as const } : row0.code === "P" && row0.role && c.look.priceGround ? { ...row0, role: c.look.priceGround } : row0;
    const len = row.end - row.start;
    // The ground (3.2): by role, never the neighbour's, never one a text on screen cannot be read on.
    let bg: ProductBackground | null = null,
      main: string | null = null;
    // (December: this scene carries plain type, its own or one still on screen)
    const typed = adapts && (i === 0 || row.code === "H" || row.code === "P" || row.code === "W" || plainEnds.some((end) => end > row.start + 1e-6));
    const dark = !adapts && (row.code === "W" || (row.code === "P" && fam !== "retail"));
    if (row.role === "pool") [bg, main] = [poolGround(pal), pal.deep];
    else if (row.role === "glow") {
      main = pick("light2", row.start, prevMain, typed);
      // (a product no light ground carries keeps the dark pool: a light glow on a dark ground would sit under light type)
      if (typeOn(main, pal) === pal.cream) [bg, main] = [poolGround(pal), pal.deep];
      else bg = { ...flatGround(main), glow: main === pal.cream ? "#FFFFFF" : pal.cream };
    } else if (row.role === "split") {
      // The light half on the right: the chip sits there.
      main = pick("light", row.start, prevMain, typed);
      // (a name plate straddles both halves: the second colour stands off it too)
      const plate = pillOn(main, pal.ink, pal.cream, pal, 2.2).fill;
      const other = groundFor("accent", pal, main, deco ? undefined : (ground) => standsOff(plate, ground));
      // December: the two colours as a panel (the lower one from 0.56 H down). The renderer draws its
      // glow over a split ground (a pale halo on the dark half) and none over a panel; the type stands
      // on the upper colour alone. Before December: the split, its glow in the lighter of the two.
      bg = deco
        ? { ...flatGround(main), bottom: other, panel: r4(Y(c, 0.56)) }
        : { ...(row.code === "H" ? splitGround(main, other) : splitGround(other, main)), glow: luminance(main) >= luminance(other) ? main : other };
    } else if (row.role) {
      main = pick(row.role, row.start, prevMain, typed, dark);
      bg = flatGround(main);
      // December, Retail: a panel in a second colour from 0.60 H down under the hook and its flip.
      // (the flip keeps the hook's panel where that colour still stands off the new ground)
      const panelled = deco && fam === "retail" && ((i === 0 && row.code === "H") || row.flip);
      const lower = !panelled ? undefined : row.flip && hookPanel && contrast(hookPanel, main) >= 1.15 ? hookPanel : panelOn(main);
      if (panelled && !row.flip) hookPanel = lower;
      if (lower) bg = { ...bg, bottom: lower, panel: r4(Y(c, 0.6)) };
    }

    // The texts that start with this scene.
    if (i === 0 && row.code !== "P") {
      hook = hookTexts(c, { start: 0, end: nameEnd, ground: main, maxBottom: typeBottom });
      // (December: a cream / ink kicker pill flips with the name, so it does not hold a ground either)
      hold(flipsKicker ? null : hook.kicker, ...hook.name);
    }
    if (row.code === "P" && p) {
      // A price scene on frame 0 (fiyat) starts under a Sezon line added after the build, like a hook.
      // The room a Sezon line added after the build takes above the stack (dressSpec's plain line).
      const room = Math.max(stackTop(c), Y(c, ZONE.kicker));
      let top0 = i === 0 && c.hookAbove ? room : stackTop(c);
      // A tall product: the price sits high in its band, and the zone under it grows.
      const lay = (top: number) => priceTexts(c, { start: p.start, end: p.end, landing, ground: main, high: g.aspect < 0.8, top, ...(slim ? { bottom: Y(c, 0.42) } : {}) });
      // A season line sits above the price as it does above a name (14), unless the pill would cost
      // the price its size (a short band under a brand logo): then the line is the plain one above the stack.
      let kick = i === 0 ? kickerPill(c, { start: 0, end: nameEnd, ground: main, top: top0 }) : null;
      if (kick && lay(kick.bottom).hero.size < lay(room).hero.size - 1e-9) [kick, top0] = [null, room];
      if (kick) {
        top0 = kick.bottom;
        hook = { kicker: kick.item, name: [], early: null, bottom: top0 };
        hold(kick.item);
      }
      price = lay(top0);
      if (i === 0 && c.name) {
        // fiyat: the price is the hook; the name is the small label above it.
        const text = upperFor(c.name, c.lang);
        const span = (t: ProductText) => boxOf({ ...t, fitWidth: undefined, rotation: 0 }, layout).w;
        // The name first as a big one-line title in the family's face (the price keeps 0.62 of its size and 0.6 W), else the small label below.
        let titled = false;
        for (const cap of [0.12, 0.1, 0.085, 0.07, 0.055]) {
          const size = fitLine(text, c.look.font, c.look.tracking ?? 0, false, Math.max(SIZE_FLOOR, r4(cap * layout.text)), SIZE_FLOOR);
          if (size < 0.9 * cap * layout.text) continue;
          const title = styledText(text, 0, nameEnd, 0, { font: c.look.font, size, tracking: c.look.tracking ?? 0, animation: "cut", color: typeOn(main as string, pal) });
          const h = boxOf(title, layout, c.logo).h;
          title.y = r4(top0 + h / 2);
          const under = lay(top0 + h + GAP.text * tall);
          if (under.hero.size >= 0.62 * price.hero.size - 1e-9 && (span(under.hero) >= 0.6 || span(under.hero) >= span(price.hero) - 1e-9)) {
            price = under;
            hook = { kicker: kick?.item ?? null, name: [title], early: null, bottom: top0 + h };
            hold(title);
            titled = true;
            break;
          }
        }
        const size = Math.max(SIZE_FLOOR, r4(0.04 * layout.text));
        const wide = styledText(text, 0, 1, 0, { font: LABEL_FACE, size, tracking: 0.2, animation: "cut", color: pal.cream });
        const tracking = boxOf(wide, layout).lines <= 1 ? 0.2 : 0;
        const label = styledText(text, 0, nameEnd, 0, { font: LABEL_FACE, size, tracking, animation: "cut", color: typeOn(main as string, pal) });
        const h = boxOf(label, layout, c.logo).h;
        label.y = r4(top0 + h / 2);
        const under = lay(top0 + h + GAP.text * tall);
        // The label may cost the price a fifth of its size, no more, and never its 0.60 W (under a brand
        // logo the band is short): then the name waits for the end card.
        if (!titled && under.hero.size >= 0.8 * price.hero.size - 1e-9 && (span(under.hero) >= 0.6 || span(under.hero) >= span(price.hero) - 1e-9)) {
          price = under;
          hook = { kicker: kick?.item ?? null, name: [label], early: null, bottom: top0 + h };
          hold(label);
        }
      }
      price.hero.end = heroEnd;
      if (landing <= p.start + 1e-6) price.hero.animation = "cut";
      if (price.band) {
        // The band lives and lands with the digits on it; on the grounds after, it is the digits' pill.
        Object.assign(price.band, { end: heroEnd, animation: price.hero.animation === "cut" ? "cut" : "stamp" });
        shapes.push({ shape: price.band, of: price.hero });
        live.push({ end: heroEnd, fill: price.band.color, color: price.hero.color });
      } else hold(price.hero);
      if (price.saving) for (const shape of price.shapes ?? []) shapes.push({ shape, of: price.saving });
      // The hit (16, S4): the frame jolts as the stamp lands.
      if (l2?.shake && fam !== "quiet" && landing > 0.05) shakes.push({ t: r4(landing + (price.hero.animation === "stamp" ? 0.133 : 0)), amount: 0.015 });
    }
    if (row.code === "W" && main) {
      const n = rows.slice(0, i).filter((r) => r.code === "W").length;
      const lines = (at.lines as readonly string[]).slice(0, 3);
      const r = reasonTexts(c, n + 1, lines[n], row.start, row.end, main, reasonsBeside(c, lines));
      device.push(r.numeral, r.reason);
      hold(r.numeral, r.reason);
      reasonZone = { top: r.bottom + GAP.name * tall, bottom: Y(c, c.layout.box ? ZONE.productBottom : STAGE_FOOT) };
    }
    // A seller line in each detail scene, as a plate in the lower third (12, F2).
    if (row.code === "D" && c.s4 && !reasons && at.lines?.[captions.length])
      captions.push(captionPlate(c, at.lines[captions.length], row.start, row.end, "low", main));
    for (const [a, b] of gaps)
      if (Math.abs(a - row.start) < 1e-6) {
        const t = chip(c, a, b);
        Object.assign(t, pillOn(main, pal.accent, pal.onAccent, pal));
        chips.push(t);
        hold(t);
      }

    if (row.code === "F" || !bg) {
      // The one real-photo beat: a slow slide across the picture, no closer than it stays sharp.
      // Round A: a push of up to 18 % with a pan across and a little up, the pan's side alternating per photo beat.
      const z0 = Math.max(1, r4(zF / 1.18));
      const side = (photos++ + (c.look.mirror ? 1 : 0)) % 2 ? -1 : 1;
      const k = (t: number, x: number, y: number, scale: number, ease: Ease): ProductKey => ({ t: r4(t), x, y, scale, rotation: 0, opacity: 1, yaw: 0, ease });
      const transition = i > 0 ? joinOf(row.join) : { ...CUT };
      scenes.push(zF < 1
        ? { ...photoCard(at.photo, at.photoSize, at.frame, row, pal.deep), transition }
        : {
            start: row.start,
            image: at.photo,
            mode: "photo",
            keys: [k(0, 0.5 - 0.09 * side, 0.54, z0, "linear"), k(len, 0.5 + 0.09 * side, 0.46, r4(Math.max(z0, zF)), "inOut")],
            transition,
          });
      codes.push(row.code);
      grounds.push(null);
      prevMain = undefined;
      lastKey = null;
      continue;
    }

    // The zone the texts leave the product (5.4).
    const zone =
      row.code === "W" && reasonZone
        ? reasonZone
        : row.start < nameEnd - 1e-6 && hook && rows[0].code !== "P"
        ? { top: hook.bottom + GAP.name * tall, bottom: foot(hook.bottom + GAP.name * tall) }
        : price && row.start >= (p as Row).start - 1e-6 && row.start < heroEnd - 1e-6
          ? { top: Math.max(g.aspect < 0.8 ? 0 : Y(c, ZONE.productTop), price.bottom + GAP.product * tall), bottom: foot(price.bottom + GAP.product * tall) }
          : free;

    // Punches (9.3): Retail's hook every second beat, Social's hook and match cuts every beat, Quiet one soft step.
    const social = fam === "social";
    const soft = fam === "quiet";
    let hits: number[] = [];
    if (row.code === "H") hits = soft ? [onGrid(len / 2, at.bpm, 1)] : beatsIn(len, beat, social ? 1 : 2, social ? 1 : 2);
    else if (row.code === "M" && social) hits = beatsIn(len, beat, 1, 1);
    else if (row.code === "X") hits = beatsIn(len, beat, 1, 99);
    else if (row.code === "P" && social && landing - row.start + 2 * beat < len - 0.3) hits = [landing - row.start + 2 * beat];
    hits = hits.slice(0, 3);
    let shots = punches(hits, soft);
    if (soft) hits = [];

    let keys: ProductKey[];
    if (row.code === "M" && lastKey) {
      // Match cut: the pose of the scene before; only the ground changes, and the turn goes on.
      const f = flips(social ? hits.filter((t) => t + 0.2 < len) : [], lastKey.rotation);
      const turn = f.rot + (f.rot < 0 ? 1.5 : f.rot > 0 ? -1.5 : 2) * Math.min(1, len);
      keys = [
        { ...lastKey, t: 0, ease: "linear" },
        ...f.poses.map((q): ProductKey => ({ ...(lastKey as ProductKey), t: r4(q.t), rotation: clamp(q.rot ?? 0, -tilt, tilt), ease: q.ease ?? "linear" })),
        // (a product that stands does not turn: it trucks a little instead, so the scene still moves)
        { ...lastKey, t: r4(len), rotation: clamp(turn, -tilt, tilt), ...(tilt < 99 ? { x: r4(lastKey.x + (lastKey.x > 0.5 ? -0.012 : 0.012)) } : {}), ease: "linear" },
      ];
    } else {
      const pose = row.code === "A" ? 0 : row.code === "B" ? 1 : run % 3;
      if (row.code === "C" || row.code === "W") run++;
      // A hook and the match cuts after it share one scale: the largest punch of the chain counts.
      let zoom = topZoom(shots);
      for (let j = i + 1; row.code === "H" && j < rows.length && rows[j].code === "M"; j++)
        zoom = Math.max(zoom, social ? topZoom(punches(beatsIn(rows[j].end - rows[j].start, beat, 1, 1))) : 1);
      const code = row.code === "M" ? "C" : row.code;
      keys = place(g, shapeOf({ code, fam, cutId: at.cutId, len, pose, hits, landing: row.code === "P" ? landing - row.start : -1, first: i === 0, tall: g.aspect < 0.8, bleed: !!l2?.fade, mirror: !!c.look.mirror }), zone, zoom, tilt);
    }
    if (row.flip) {
      // The palette flip: the camera stays where the hook's last punch left it, with a bump on the cut.
      const z = scenes.at(-1)?.shots?.at(-1)?.zoom ?? 1;
      shots = [
        { t: 0, zoom: r4(z + 0.035), focusX: 0, focusY: 0 },
        { t: 0.133, zoom: r4(z), focusX: 0, focusY: 0 },
      ];
    }
    // December (16, S6): a pass wider than the frame bleeds. (No dissolve between two scenes: the renderer
    // dissolves the scene layer only, so two poses showed the product twice and the type cut in on the old
    // ground. Only the end card, which starts on the last pose, is joined by one.)
    const bleeds = row.code === "S" && !!l2?.fade && keys.some((k) => productBox(k, g).w > 0.94);
    if (at.cutId === "pop" && row.code !== "H" && row.code !== "P" && len > 0.6) {
      // pop: every scene opens with a pop-in.
      const first = keys[0];
      keys = [{ ...first, scale: r4(first.scale * 0.5) }, { ...first, t: 0.25, ease: "back" }, ...keys.slice(1).filter((k) => k.t > 0.3)];
    }
    if (row.code === "D") {
      // The detail: a camera cut onto a part of the product, a step closer at the half.
      let z = Math.min(1.9, zD);
      const second = scenes.some((s) => s.mode === "cutout" && (s.shots?.[0]?.zoom ?? 1) > 1.2);
      const want = second ? { focusX: 0.25, focusY: 0.15 } : { focusX: -0.22, focusY: -0.18 };
      // The whole product stays in the frame (97 %: a crop of 70 % read as an accident, cut by the frame's edge): the focus moves back to its centre, then the camera
      // steps back (a punch that framed the gap between a jar and its lid, the jar cut by the frame's edge).
      // (the largest key: pop opens each scene with a half-size pop-in, which is not the product the camera frames)
      const ref = keys.reduce((m, k) => (k.scale > m.scale ? k : m), keys[0]);
      const box = productBox(ref, g);
      const seen = (zoom: number, f: number) => {
        const half = 0.5 / zoom;
        const part = (centre: number, lo: number, hi: number) => {
          const mid = clamp(centre, half, 1 - half);
          return Math.max(0, Math.min(mid + half, hi) - Math.max(mid - half, lo)) / Math.max(1e-6, hi - lo);
        };
        return part(ref.x + want.focusX * f * box.w, box.left, box.right) * part(ref.y + want.focusY * f * box.h, box.top, box.bottom);
      };
      const top2 = () => Math.min(1.16 * z, zD, 2.5);
      let f = 1;
      while (f > 0.05 && seen(top2(), f) < 0.97) f = r4(f - 0.1);
      while (z > 1.25 && seen(top2(), f) < 0.97) z = r4(z - 0.05);
      const focus = { focusX: r4(want.focusX * f), focusY: r4(want.focusY * f) };
      // Round A: three steps in, a beat each, instead of one at the half.
      shots = [{ t: 0, zoom: r4(z), ...focus }, ...(len >= 0.9 ? [{ t: r4(len / 3), zoom: r4(Math.min(1.08 * z, top2())), ...focus }] : []), { t: r4(len * (len >= 0.9 ? 0.62 : 0.5)), zoom: r4(top2()), ...focus }];
    }
    scenes.push({
      start: row.start,
      image: at.cutout,
      mode: "cutout",
      keys,
      transition: i > 0 ? joinOf(row.join) : { ...CUT },
      background: bg,
      ...(shots.length ? { shots } : {}),
      ...(bleeds ? { bleed: true } : {}),
    });
    codes.push(row.code);
    grounds.push(main);
    if (i === 0) sweeps.push({ start: 0.3, duration: 0.9 });
    else if (row.code === "N" && len > 1.3) sweeps.push({ start: r4(row.start + 0.3), duration: 0.9 });
    else if (row.code === "P" && fam === "quiet" && 2.5 * beat < len - 0.9) sweeps.push({ start: r4(row.start + 2.5 * beat), duration: 0.9 });
    prevMain = main ?? undefined;
    lastKey = keys[keys.length - 1];
  }

  // End card (8): a match cut out of the last scene; only the ground and the type change.
  // (December: Retail's card moves to the light role over a panel from 0.54 H down, Quiet's to the light "glow" ground)
  // The cut's own end ground (CutLook.endGround): a flat ground of that role. Before December Quiet's plain
  // price needs a ground that carries cream type.
  const ownRole = c.look.endGround;
  const ownMain = ownRole ? groundFor(ownRole, pal, prevMain, adapts ? typeable : fam === "quiet" ? (ground) => typeOn(ground, pal) === pal.cream : undefined) : null;
  const quietEnd = fam === "quiet" && adapts && !ownRole ? groundFor("light2", pal, prevMain, typeable) : null;
  const lightEnd = !!quietEnd && typeOn(quietEnd, pal) === pal.ink;
  const endMain =
    ownMain ??
    (fam === "quiet"
      ? quietEnd && lightEnd
        ? quietEnd
        : pal.deep
      : groundFor(fam === "retail" && !adapts ? "dark" : "light", pal, prevMain, adapts ? typeable : undefined));
  const card = endCardLayout({ ...cardC, price: cardC.price || c.price }, { start: e0, duration: at.duration, ground: endMain, aspect: g.aspect });
  // (a panel's edge would cross a product that stands beside the texts: the side-by-side card is flat)
  const endLower = deco && fam === "retail" && !card.box.fill ? panelOn(endMain) : undefined;
  const endGround: ProductBackground =
    fam === "quiet" && !ownMain
      ? lightEnd
        ? { ...flatGround(endMain), glow: endMain === pal.cream ? "#FFFFFF" : pal.cream }
        : poolGround(pal)
      : endLower
        ? { ...flatGround(endMain), bottom: endLower, panel: r4(Y(c, 0.54)) }
        : flatGround(endMain);
  // The call pill stands off the ground it sits on: under a panel that is the panel's colour, not the card's (a cream
  // pill on a cream panel read as plain text).
  if (card.cta?.fill) {
    const under = endGround.panel !== undefined && endGround.bottom && card.cta.y >= endGround.panel ? endGround.bottom : endGround.top;
    Object.assign(card.cta, pillOn(under, card.cta.fill, card.cta.color, pal));
  }
  // The dissolve into Quiet's card (December): only out of a scene that leaves the product as the card
  // takes it (no camera zoom, no bleed), and only with the type cross-fading too (`textTiming`).
  const lastScene = scenes.at(-1);
  const fadeEnd =
    !at.joinEnd && !!l2?.fade && !!l2.timing && fam === "quiet" && !!lastKey && !lastScene?.bleed && (lastScene?.shots ?? []).every((x) => Math.abs(x.zoom - 1) < 1e-6);
  const endJoin = !at.joinEnd && !fadeEnd ? film.end : undefined;
  const card0 = endCardScene({
      start: e0,
      image: at.cutout,
      ground: endGround,
      box: card.box,
      from: lastKey && c.stands ? { ...lastKey, rotation: clamp(lastKey.rotation, -2, 2) } : lastKey,
      join: at.joinEnd ?? (fadeEnd ? "fade" : undefined),
      until: r4(at.duration - e0),
      // (side by side the product may be as tall as its box: only its sharpness and its column cap it)
      cap: card.box.fill ? scaleCap(at.cutoutSize, at.frame, card.box.wide ?? 0.42, 0.7) : g.hero,
      aspect: g.aspect,
      frame: at.frame.width / at.frame.height,
    });
  // The cut's own join into the card (STAGE_FILMS `end`): the card starts on the last pose, so the whole frame travels.
  scenes.push(endJoin ? { ...card0, transition: joinOf(endJoin) } : card0);
  codes.push("E");
  sweeps.push({ start: r4(e0 + 0.3), duration: 0.7 });
  if (card.price) for (const shape of card.shapes ?? []) shapes.push({ shape, of: card.price });

  // The palette flip (16, S1): a plain text that stays over a cut takes the type colour of the new
  // ground as a copy that starts on the cut; nothing moves.
  const copies: ProductText[] = [];
  const flipOver = (t: ProductText, lookOn: (ground: string) => { color: string; fill?: string }) => {
    let last = t;
    const stop = t.end;
    scenes.forEach((s, j) => {
      const ground = grounds[j];
      if (!ground || s.start <= t.start + 1e-6 || s.start >= stop - 1e-6) return;
      const next = lookOn(ground);
      if (next.color === last.color && (next.fill ?? "") === last.fill) return;
      last.end = s.start;
      last.exit = "cut";
      last = { ...t, start: s.start, end: stop, fill: "", ...next, animation: "cut" };
      copies.push(last);
    });
  };
  if (adapts) {
    const lines = hook?.name ?? [];
    lines.forEach((t, j) => !t.fill && flipOver(t, (ground) => ({ color: nameColor(c, lines.length > 1 ? j : 0, ground) })));
    if (flipsKicker && hook?.kicker) flipOver(hook.kicker, (ground) => pillOn(ground, pal.cream, pal.ink, pal));
    if (price && !price.band && !price.hero.fill) flipOver(price.hero, (ground) => ({ color: typeOn(ground, pal) }));
  }

  const own = at.own.filter((t) => t.start < e0 - 1e-6 && !(p && t.start >= p.start - 1e-6 && t.start < p.end));
  return {
    scenes,
    codes,
    sweeps,
    shapes,
    shakes,
    fadeEnd,
    parts: {
      hook,
      price,
      flips: copies,
      end: card,
      chips: chips.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start),
      own: [...own, ...captions],
      device,
      // The reasons are the film: they come before the old price.
      deviceFirst: reasons,
      duration: at.duration,
      endAt: e0,
      oldFirst: at.oldFirst,
      // The old price is a word on screen from the price scene's first frame: only the stretches
      // before it count (6, the sixth-text rule).
      chipFirst: !at.oldFirst && chips.length > 0 && wordless > 0.1 * at.duration,
    } satisfies LadderParts,
  };
}

/**
 * Round A: the warm film-burn (leaks, 1.2.0: the default tint, no colour wash) on Quiet's films, over the finished frame:
 * one at the price scene, one at the scene of the last turn or pass before the card. 0.6 s each at 0.3, so type stays readable.
 */
export function stageLeaks(fam: LookContext["look"]["family"], scenes: readonly ProductScene[], codes: readonly string[] | undefined, duration: number) {
  if (fam !== "quiet" || !codes) return [];
  const at = (code: string, from: number) => codes.findIndex((x, i) => i >= from && x === code);
  const picks = [at("P", 1), codes.length - 2].filter((i, j, a) => i > 0 && a.indexOf(i) === j);
  return picks.map((i) => ({ start: scenes[i].start, end: r4(Math.min(duration, scenes[i].start + 0.6)), strength: 0.2 }));
}
