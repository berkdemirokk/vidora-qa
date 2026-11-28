import { ratioHeight, type FrameRatio, type ProductKey, type ProductScene, type ProductShape, type ProductText } from "../product-templates.ts";
import { FEED_BAND, keysForRatio, type RatioLayout } from "./build.ts";
import { boxOf, fitLine, photoZoom, SIZE_FLOOR, type Family, type Pal, type Px } from "./look.ts";
import { productBox, type Geo } from "./stage.ts";

/**
 * Real camera moves for the film's photo scenes: a full-bleed "photo" scene becomes a "depth" scene
 * (the photo split into depth layers on the device, known to the 1.2.0 binary and drawn as a photo
 * when the model is missing) with a dolly-in or a lateral truck. The moves alternate so two scenes in
 * a row never travel the same way. Scene times, texts and transitions are untouched.
 */

/** A detail crop (zoom over this) cannot be a dolly (1...1.4): it stays a photo scene. */
const DETAIL = 1.5;
/** The photo point may sit this far from the middle: a depth scene always looks at the centre. */
const OFF = 0.12;
/** One depth-model run per distinct picture (the cache key is the photo path): at most this many per film. */
export const MAX_DEPTH_IMAGES = 5;
/** Largest dolly of a move, and of a shot whose picture leaves a free band for a plate. */
const GAIN = 0.24;
const GAIN_ZONE = 0.12;

type Move = { dolly: number; x: [number, number]; y: [number, number]; ease: ProductKey["ease"] };
/** dolly: share of the gain at the end (the start is 1.0); a truck keeps 0.35 of it and travels sideways. */
const MOVES: Move[] = [
  { dolly: 1, x: [-0.4, 0.4], y: [0.15, -0.1], ease: "linear" },
  { dolly: 0.35, x: [-0.65, 0.65], y: [0, 0], ease: "linear" },
  { dolly: 1, x: [0.4, -0.4], y: [-0.15, 0.1], ease: "linear" },
  { dolly: 0.35, x: [0.65, -0.65], y: [0.05, -0.05], ease: "linear" },
];

const r4 = (n: number) => Math.round(n * 10000) / 10000;

/** A full-bleed photo scene a dolly can play: no mask, the photo point near the middle, no detail zoom. */
export function dollyable(sc: ProductScene, layout: RatioLayout): boolean {
  if (sc.mode !== "photo" || sc.mask || sc.keys.length < 2) return false;
  return sc.keys.every((k) => k.scale / layout.zoom <= DETAIL + 1e-6 && Math.abs(k.x - 0.5) <= OFF + 1e-6 && Math.abs(k.y - 0.5) <= OFF + 1e-6);
}

/**
 * The scenes with their dollyable photo scenes played as depth scenes. `calm`: scene starts whose picture
 * leaves a band free for a text (a smaller dolly). `shift` offsets which move comes first (per cut). `sharp`: the zoom a picture stays sharp at (photoZoom); the dolly
 * never goes past it (the layers are drawn 6 % over the frame), and a picture with no room plays a truck.
 */
export function depthify(scenes: ProductScene[], layout: RatioLayout, opts: { calm?: ReadonlySet<number>; shift?: number; sharp?: (image: string) => number } = {}): ProductScene[] {
  const can = scenes.map((sc) => dollyable(sc, layout));
  // The pictures the depth model runs on: the most played first, then the earliest; the rest stay photo scenes.
  const uses = new Map<string, { n: number; first: number }>();
  scenes.forEach((sc, i) => {
    if (!can[i]) return;
    const u = uses.get(sc.image) ?? { n: 0, first: i };
    u.n++;
    uses.set(sc.image, u);
  });
  // (a depth scene the cut already has counts against the limit)
  const keep = new Set(scenes.filter((sc) => sc.mode === "depth").map((sc) => sc.image));
  for (const [image] of [...uses.entries()].sort((a, b) => b[1].n - a[1].n || a[1].first - b[1].first)) if (keep.size < MAX_DEPTH_IMAGES || keep.has(image)) keep.add(image);
  let n = opts.shift ?? 0;
  return scenes.map((sc, i) => {
    if (!can[i] || !keep.has(sc.image)) return sc;
    // The dolly the picture can take: a photo that is sharp at 1.0 only trucks (dolly 1).
    const room = Math.max(1, (opts.sharp?.(sc.image) ?? 1.3) / 1.06) - 1;
    let move = MOVES[n++ % MOVES.length];
    if (room < GAIN / 2 && move.dolly === 1) move = MOVES[n++ % MOVES.length];
    const first = sc.keys[0],
      last = sc.keys[sc.keys.length - 1];
    const len = last.t;
    const gain = Math.min(opts.calm?.has(sc.start) ? GAIN_ZONE : GAIN, Math.max(0.12, 0.1 + 0.08 * len), room / (move.dolly < 1 ? move.dolly : 1));
    const key = (t: number, f: 0 | 1, roll: number): ProductKey => ({
      t,
      x: move.x[f],
      y: move.y[f],
      scale: f ? 1 + gain * move.dolly : move.dolly < 1 ? 1 + gain * 0.1 : 1,
      rotation: roll,
      opacity: 1,
      yaw: 0,
      ease: f ? move.ease : "linear",
    });
    const keys = keysForRatio([key(0, 0, first.rotation), key(len, 1, last.rotation)], "depth", layout).map((k) => ({ ...k, x: r4(k.x), y: r4(k.y), scale: r4(k.scale) }));
    return { ...sc, mode: "depth", keys };
  });
}

type Light = { relief: number; reflect: number; sweep: number; twice: boolean };
/**
 * The cut-out stage's light, per family: relief light (the depth model runs once on the cut-out), floor
 * reflection strength, the sweep's length factor, a second sweep. Retail: hard and quick; Quiet: soft
 * and slow; Social: bright, two passes. All of them are in the 1.2.0 binary (spec.relief, spec.reflection,
 * look.reflectionStrength, spec.sweeps: docs/_snap/sprint2), so none sits behind a gate.
 */
const LIGHT: Record<Family, Light> = {
  retail: { relief: 0.6, reflect: 0.5, sweep: 0.65, twice: false },
  quiet: { relief: 0.3, reflect: 0.3, sweep: 1.5, twice: false },
  social: { relief: 0.5, reflect: 0.45, sweep: 1, twice: true },
};
/** A product that does not stand (a bag, a ring) mirrors less: its floor line is not a floor. */
const NOT_STANDING = 0.7;

export function stageLight(
  fam: Family,
  scenes: ProductScene[],
  sweeps: { start: number; duration: number }[],
  duration: number,
  stands: boolean,
) {
  const l = LIGHT[fam];
  const endOf = (t: number) => {
    const i = scenes.reduce((m, sc, j) => (sc.start <= t + 1e-6 ? j : m), 0);
    return i + 1 < scenes.length ? scenes[i + 1].start : duration;
  };
  const out: { start: number; duration: number }[] = [];
  const add = (start: number, d: number) => {
    // A sweep never runs into the next scene: it would light whatever product stands there.
    const len = Math.min(d, endOf(start) - start - 0.05);
    if (len >= 0.3 && out.length < 6) out.push({ start: r4(start), duration: r4(len) });
  };
  for (const s of sweeps) {
    const d = s.duration * l.sweep;
    add(s.start, d);
    if (l.twice) add(s.start + d + 0.15, d);
  }
  return { sweeps: out, relief: l.relief, reflectionStrength: r4(l.reflect * (stands ? 1 : NOT_STANDING)) };
}

/** The 3D shot's scene length (s): shorter has no room for the arc, longer repeats itself. */
const SHOT_LEN: [number, number] = [2, 5];
/** Frame pixels per source pixel a shot's product may be drawn at (photoZoom's 1.5). */
const SHOT_SHARP = 1.5;

/** Round 5 framing: the product box at the END of the push is at most this wide (frame widths), about this tall (frame heights), and its base sits at BASE_END of the frame height. */
const SHOT_END_W = 0.92;
const SHOT_SIZE_MAX = 0.85;
const SHOT_END_H = 0.5;
const SHOT_BASE_END = 0.7;
/** The push of a shot `len` s long (>= 12 % scale change in both). */
const shotPush = (len: number) => (len >= 3 ? 0.84 : 0.88);

/** Big framing of a product with width / height `aspect`: `size` (box width at the start of the push) and `y` (box centre). A wide product is held by the width, a tall one by the height. */
export function bigFrame(aspect: number, push: number, hw: number): { size: number; y: number } {
  const a = aspect > 0.05 ? aspect : 1;
  const endW = Math.min(SHOT_END_W, SHOT_END_H * a * hw);
  return { size: endW * push, y: SHOT_BASE_END - endW / (a * hw) / 2 };
}

/** Round 6: the product box may shrink toward the old framing's size (never below) and move up or down this far to clear a text. */
const FIT_STEPS = 8;
const FIT_SHIFTS = [0, 0.03, -0.03, 0.06, -0.06, 0.09, -0.09, 0.12, -0.12];
/** No box in the photo (the default framing): how small it may get to clear a text (the old default was 0.58). */
const SHOT_DEFAULT_FLOOR = 0.4;

/**
 * Round 6: the biggest box that clears the texts. `want` (size, y) is tried first; then it shrinks toward `floor`
 * (never below it nor 0.3) in steps, and at each size moves up or down (nearest first) inside y 0.3...0.7.
 * `clear(box)` says a box meets no text. null = nothing clears (or `want` is already under 0.3: too soft).
 */
export function fitFrame(want: { size: number; y: number }, floor: number, clear: (c: { size: number; y: number }) => boolean): { size: number; y: number } | null {
  if (want.size < 0.3 - 1e-9) return null;
  const lo = Math.min(want.size, Math.max(floor, 0.3));
  for (let k = 0; k <= FIT_STEPS; k++) {
    const size = r4(want.size - ((want.size - lo) * k) / FIT_STEPS);
    for (const dy of FIT_SHIFTS) {
      const y = r4(want.y + dy);
      if (y >= 0.3 - 1e-9 && y <= 0.7 + 1e-9 && clear({ size, y })) return { size, y };
    }
  }
  return null;
}

/** Where the product box lands in the frame (fractions of the frame), from its box in the photo under the photo's cover fill. */
export function shotBox(box: { x: number; y: number; w: number; h: number }, photo: { width: number; height: number }, ratio: FrameRatio) {
  const hw = ratioHeight(ratio);
  // frame width = 1, frame height = hw; cover scale in frame widths per photo pixel (the camera offset of key 0 is ignored: it is small)
  const k = Math.max(1 / photo.width, hw / photo.height);
  const cx = 0.5 + (box.x + box.w / 2 - 0.5) * photo.width * k;
  const cy = 0.5 + ((box.y + box.h / 2 - 0.5) * photo.height * k) / hw;
  return { w: box.w * photo.width * k, cx, cy };
}

/**
 * LOOK V2 "photo3d": the longest depth scene of a photo that has a cut-out plays as a 3D shot (camera arc
 * and push around the product). One scene per film. Texts stay put: the product box keeps its place.
 * `shift` alternates the arc direction between cuts. Scene `keys` stay as depthify made them (the fallback move).
 * `cutoutOf(image)`: the cut-out file of a scene's photo (null = none), `boxOf`: the product box (fractions of the
 * photo), `sizeOf`: the photo's pixels; the last two may be missing (default framing).
 */
export function shoot3d(
  scenes: ProductScene[],
  opts: {
    duration: number;
    ratio: FrameRatio;
    frameWidth: number;
    shift?: number;
    calm?: ReadonlySet<number>;
    cutoutOf: (image: string) => string | null | undefined;
    boxOf?: (image: string) => { x: number; y: number; w: number; h: number } | null | undefined;
    sizeOf?: (image: string) => { width: number; height: number } | null | undefined;
    /** The film's texts: a scene where one on screen would lie over the shot's product box (grown by the push) is not taken. */
    texts?: ProductText[];
    layout?: RatioLayout;
    /** The cut-out's width / height (the product box's height); unknown = 1. */
    aspect?: number;
  },
): ProductScene[] {
  let best: { i: number; len: number; size: number; y: number; score: number } | null = null;
  scenes.forEach((sc, i) => {
    if (sc.mode !== "depth" || sc.shot3d || opts.calm?.has(sc.start) || !opts.cutoutOf(sc.image)) return;
    const end = i + 1 < scenes.length ? scenes[i + 1].start : opts.duration;
    const len = end - sc.start;
    if (len < SHOT_LEN[0] - 1e-6 || len > SHOT_LEN[1] + 1e-6 || len + (i + 1 < scenes.length ? 10 : 0) <= (best?.score ?? 0) + 1e-9) return;
    const push = shotPush(len);
    // candidates, best first: round 5's big framing, then the photo's own size and place (texts stay where they are);
    // each may shrink (down to `floor`) and move to clear a text (round 6)
    const tries: { size: number; y: number; floor: number }[] = [];
    const box = opts.boxOf?.(sc.image);
    const px = opts.sizeOf?.(sc.image);
    if (box && px && px.width > 0 && px.height > 0) {
      const cap = (SHOT_SHARP * box.w * px.width * push) / opts.frameWidth; // the push draws the product 1/push larger: never past the photo's sharpness
      const big = bigFrame(opts.aspect ?? 1, push, ratioHeight(opts.ratio));
      const f = shotBox(box, px, opts.ratio);
      const old = { size: Math.min(Math.max(0.3, Math.min(0.8, f.w)), cap), y: Math.max(0.3, Math.min(0.7, f.cy)) };
      tries.push({ size: Math.min(big.size, SHOT_SIZE_MAX, cap), y: Math.max(0.3, Math.min(0.7, big.y)), floor: old.size }, { ...old, floor: old.size });
    } else tries.push({ size: 0.58, y: 0.54, floor: SHOT_DEFAULT_FLOOR });
    let ok: { size: number; y: number } | null = null;
    for (const t of tries) {
      ok = fitFrame(t, t.floor, (c) => !(opts.texts && opts.layout && clashes(opts.texts, opts.layout, sc.start, end, c.size, c.y, push, opts.aspect ?? 1)));
      if (ok) break;
    }
    if (!ok) return; // too soft to play as a shot, or a text over the product
    const { size, y } = ok;
    // (round 6: the closing card is taken only when no other scene qualifies: it should stay still)
    best = { i, len, size, y, score: len + (i + 1 < scenes.length ? 10 : 0) };
  });
  const pick = best as { i: number; len: number; size: number; y: number } | null;
  if (!pick) return scenes;
  const shot3d = shotOf(opts.cutoutOf(scenes[pick.i].image) as string, pick.len, opts.shift ?? 0, pick.size, pick.y);
  return scenes.map((s, i) => (i === pick.i ? { ...s, shot3d } : s));
}

/** The shot's product box at the end of the push (Swift: width size / push, height from the cut-out's aspect, at most 0.7 H), grown 0.02. */
function shotRect(size: number, y: number, push: number, aspect: number, hw: number): Rect {
  const grow = 1 / push + 0.02;
  const half = (size * grow) / 2;
  const halfH = Math.min((size * grow) / (aspect * hw), 0.7) / 2;
  return { l: 0.5 - half, r: 0.5 + half, t: y - halfH, b: y + halfH };
}

/** Some text on screen in [from, end) touches the shot's product box. */
function clashes(texts: ProductText[], layout: RatioLayout, from: number, end: number, size: number, y: number, push: number, aspect: number): boolean {
  const prod = shotRect(size, y, push, aspect, ratioHeight(layout.ratio));
  return texts.some((t) => {
    if (t.start >= end - 1e-3 || t.end <= from + 1e-3) return false;
    const bx = boxOf(t, layout, true);
    const x = t.x ?? 0.5;
    return overlaps({ l: x - bx.w / 2, r: x + bx.w / 2, t: t.y - bx.h / 2, b: t.y + bx.h / 2 }, prod, 0);
  });
}

/** The shot's parameters for a scene `len` s long: the arc alternates with `shift`, the push is shorter in a short scene. */
function shotOf(cutout: string, len: number, shift: number, size: number, y: number): NonNullable<ProductScene["shot3d"]> {
  const sign = shift % 2 === 0 ? 1 : -1;
  const arc = sign * Math.max(10, Math.min(14, 4.2 * len));
  return { cutout, arc: r4(arc), push: shotPush(len), ease: "inOut", size: r4(size), y: r4(y), focus: 0.6, shadow: 0.35, sweep: 0.4 };
}

/** The longest plate a text turned into one may be (photo-first's end card: 0.11). */
const PLATE_MAX = 0.11;
/** A text's rectangle in frame widths (x) and heights (y). */
type Rect = { l: number; r: number; t: number; b: number };
const overlaps = (a: Rect, b: Rect, slack = 0.004) => a.l < b.r - slack && b.l < a.r - slack && a.t < b.b - slack && b.t < a.b - slack;

/** A plain text as photo-first's plate: an ink plate with cream type (a struck old price: cream plate, ink type), at most PLATE_MAX. */
function plate(t: ProductText, pal: Pal, layout: RatioLayout): ProductText {
  const rest: ProductText = { ...t };
  delete rest.noShadow;
  delete rest.fitWidth;
  const font = t.font ?? "system";
  const size = fitLine(t.text, font, font === "script" ? 0 : (t.tracking ?? 0), true, Math.min(t.size, r4(PLATE_MAX * layout.text)), SIZE_FLOOR);
  return { ...rest, size, ...(t.strike ? { fill: pal.cream, color: pal.ink } : { fill: pal.ink, color: pal.cream }) };
}

/**
 * LOOK V2 "photo3d", stage films of a trusted cut-out: when no depth scene plays the shot, ONE run of
 * scenes turns into it. A run is consecutive scenes, each a cut-out scene of the own cut-out (its product
 * there the whole scene) or the photo beat (F), neither the hook (H), the price beat (P), a reason (W)
 * nor the end card, not calm; at least one cut-out scene, 2...5 s. A run shorter than 2 s may take the
 * rest from the end of the cut-out scene before it (not H, P, W), which keeps at least 1 s (its keys and
 * punches squeezed). The run plays the photo with the product where the cut-out stood (the mean of its
 * poses); a neighbour showing the photo would replay it, so the run takes the photo beat in instead.
 * Texts: the plain type coloured for the stage ground becomes the plates photo-first.ts uses over a
 * photo (a pill stays); a plain text or shape from before the run that ends inside it ends where the
 * run starts (it keeps 0.5 s, its order stays); a plain text or a shape that lives past the run, a shape
 * inside it, or any text over the product's box (grown by the push) rules the run out; plates that run
 * into each other stack downward. Choice: a run without a match cut of the name (M), then one with the
 * photo beat, then the fewest cut-out seconds replaced, one that starts with the photo beat, the fewest
 * characters, the earliest. `codes`: the row code of each scene (stage.ts). null = nothing qualifies. Pure.
 */
export function shootStage3d(
  scenes: ProductScene[],
  texts: ProductText[],
  shapes: ProductShape[],
  opts: {
    layout: RatioLayout;
    shift: number;
    codes: readonly string[];
    geo: Geo;
    photo: string;
    cutout: string;
    /** Pixel sizes: the cut-out (its 2048 decode) and the photo; unknown = the default framing. */
    cutoutPx?: Px | null;
    photoPx?: Px | null;
    calm?: ReadonlySet<number>;
    pal: Pal;
    logo?: boolean;
  },
): { scenes: ProductScene[]; texts: ProductText[]; shapes: ProductShape[]; index: number } | null {
  const { layout, geo } = opts;
  const hw = ratioHeight(layout.ratio);
  const n = scenes.length;
  const endOf = (i: number) => scenes[i + 1].start;
  const fixed = (i: number) => ["H", "P", "W", "E"].includes(opts.codes[i]) || !!opts.calm?.has(scenes[i].start);
  const cut = (i: number) => scenes[i].mode === "cutout" && scenes[i].image === opts.cutout && scenes[i].keys.every((k) => k.opacity >= 0.99);
  const beat = (i: number) => opts.codes[i] === "F" && scenes[i].image === opts.photo;
  type Pick = {
    a: number;
    b: number;
    /** Keeps the name's match cut (no M scene in the run), has the photo beat, starts with it. */
    rank: [boolean, boolean, boolean];
    replaced: number;
    chars: number;
    scene: ProductScene;
    texts: Map<ProductText, ProductText>;
    shapes: Map<ProductShape, ProductShape>;
    prev?: ProductScene;
  };
  let best: Pick | null = null;
  const better = (p: Pick, q: Pick) => {
    const r = p.rank.findIndex((v, i) => v !== q.rank[i]);
    if (r >= 0 && r < 2) return p.rank[r];
    if (Math.abs(p.replaced - q.replaced) > 1e-6) return p.replaced < q.replaced;
    return r === 2 ? p.rank[2] : p.chars < q.chars;
  };
  for (let a = 1; a < n - 1; a++)
    for (let b = a; b < n - 1; b++) {
      if (fixed(b) || !(cut(b) || beat(b))) break;
      const end = endOf(b);
      if (end - scenes[a].start > SHOT_LEN[1] + 1e-6) break;
      const run = scenes.slice(a, b + 1);
      if (!run.some((sc) => sc.mode === "cutout") || scenes[a - 1].image === opts.photo || scenes[b + 1].image === opts.photo) continue;
      // too short: the cut-out scene before gives the rest and keeps 1 s
      let from = scenes[a].start;
      if (end - from < SHOT_LEN[0] - 1e-6) {
        from = r4(end - SHOT_LEN[0]);
        if (a - 1 < 1 || fixed(a - 1) || !cut(a - 1) || from - scenes[a - 1].start < 1 - 1e-6) continue;
      }
      const len = r4(end - from);
      const replaced = run.reduce((s, sc, j) => s + (sc.mode === "cutout" ? endOf(a + j) - sc.start : 0), scenes[a].start - from);
      // the texts and shapes on screen in the run: one from before that ends inside it ends where the run starts
      // (a pill reads on any picture: it stays as it is)
      const clip = <T extends { start: number; end: number }>(t: T, plain: boolean): T | null => {
        if (!plain) return t;
        if (t.end > end + 0.03) return null;
        if (t.start >= from - 0.03) return t;
        return from - t.start >= 0.5 ? { ...t, end: from } : null;
      };
      const on = <T extends { start: number; end: number }>(t: T) => t.start < end - 1e-3 && t.end > from + 1e-3;
      const shaped = new Map<ProductShape, ProductShape>();
      const texted = new Map<ProductText, ProductText>();
      let fail = false;
      for (const sh of shapes.filter(on)) {
        const c = sh.start < from - 0.03 ? clip(sh, true) : null;
        if (!c || c.end > from + 1e-6) fail = true;
        else shaped.set(sh, c);
      }
      for (const t of texts.filter(on)) {
        const c = clip(t, !t.fill);
        if (!c) fail = true;
        else texted.set(t, c);
      }
      if (fail) continue;
      // the ones still on screen in the run: a plain one turns into a plate
      const live = [...texted].filter(([, c]) => c.end > from + 1e-3).map(([, c]) => c);
      const plated = live.map((c) => (c.fill ? c : plate(c, opts.pal, layout)));
      // where the product stood: the mean of its poses in the run's cut-out scenes
      const boxes = run.flatMap((sc) => (sc.mode === "cutout" ? sc.keys.map((k) => productBox(k, geo)) : []));
      const push = shotPush(len);
      // candidates, best first: round 5's big framing, then where the product stood (the first whose box clears the texts plays)
      const tries: { size: number; y: number; floor: number }[] = [];
      if (opts.cutoutPx && opts.cutoutPx.width > 0) {
        const cx = boxes.reduce((s, x) => s + (x.left + x.right) / 2, 0) / boxes.length;
        const y0 = boxes.reduce((s, x) => s + (x.top + x.bottom) / 2, 0) / boxes.length;
        if (Math.abs(cx - 0.5) > 0.08 || y0 < 0.3 || y0 > 0.7) continue; // the shot stands on the middle line, 0.3...0.7 H
        // the cut-out px are already in the 2048 decode: the sharpness the push leaves
        // (a narrow product, 0.2...0.3 W where it stood, plays at 0.3 W: the contract's floor)
        const w = boxes.reduce((s, x) => s + x.w, 0) / boxes.length;
        if (w < 0.2) continue; // too small where it stood: not a shot
        const cap = (SHOT_SHARP * opts.cutoutPx.width * push) / geo.frame.width;
        const big = bigFrame(geo.aspect, push, hw);
        const old = { size: Math.min(Math.max(0.3, w), 0.8, cap), y: y0 };
        tries.push({ size: Math.min(big.size, SHOT_SIZE_MAX, cap), y: Math.max(0.3, Math.min(0.7, big.y)), floor: old.size }, { ...old, floor: old.size });
      } else tries.push({ size: 0.58, y: 0.54, floor: SHOT_DEFAULT_FLOOR });
      const boxFor = (c: { size: number; y: number }): Rect => {
        // the box the shot draws (the push grows it by 1 / push)
        const grow = 1 / push + 0.02;
        const half = (c.size * grow) / 2;
        const halfH = (c.size * grow) / (geo.aspect * hw) / 2;
        return { l: 0.5 - half, r: 0.5 + half, t: c.y - halfH, b: c.y + halfH };
      };
      const rects = plated.map((t): Rect => {
        const bx = boxOf(t, layout, true);
        const x = t.x ?? 0.5;
        return { l: x - bx.w / 2, r: x + bx.w / 2, t: t.y - bx.h / 2, b: t.y + bx.h / 2 };
      });
      // a plate is taller than its type: it stays in the safe frame, and one that runs into the plate under it (a name in two lines) moves that one down
      const [top, bottom] = layout.box ? [FEED_BAND.top, FEED_BAND.bottom] : [0.09, 0.8];
      const move = (i: number, dy: number) => {
        rects[i] = { ...rects[i], t: rects[i].t + dy, b: rects[i].b + dy };
        plated[i] = { ...plated[i], y: r4(plated[i].y + dy) };
      };
      plated.forEach((t, i) => t !== live[i] && rects[i].t < top && move(i, top - rects[i].t));
      const order = plated.map((_, i) => i).sort((i, j) => rects[i].t - rects[j].t);
      for (let x = 0; x < order.length && !fail; x++)
        for (let z = 0; z < x; z++) {
          const i = order[x],
            j = order[z];
          if ((plated[i] === live[i] && plated[j] === live[j]) || Math.min(plated[i].end, plated[j].end) - Math.max(plated[i].start, plated[j].start) <= 0.05 || !overlaps(rects[i], rects[j])) continue;
          if (plated[i] === live[i]) fail = true; // a pill keeps its place
          move(i, rects[j].b + 0.006 - rects[i].t);
        }
      if (fail || rects.some((r, i) => plated[i] !== live[i] && r.b > bottom)) continue;
      // the biggest framing whose box clears every text on screen in it (round 6: shrunk or moved if it must)
      let framing: { size: number; y: number } | null = null;
      for (const t of tries) {
        framing = fitFrame(t, t.floor, (c) => !rects.some((r) => overlaps(r, boxFor(c), 0)));
        if (framing) break;
      }
      if (!framing) continue; // too small or too soft to play as a shot, or a text over the product
      const { size, y } = framing;
      // a plate that grew must not run into another text on screen with it
      for (let i = 0; i < plated.length; i++)
        for (let j = i + 1; j < plated.length; j++)
          if ((plated[i] !== live[i] || plated[j] !== live[j]) && Math.min(plated[i].end, plated[j].end) - Math.max(plated[i].start, plated[j].start) > 0.05 && overlaps(rects[i], rects[j])) fail = true;
      if (fail) continue;
      const chars = live.reduce((s, t) => s + t.text.length, 0);
      const rank: Pick["rank"] = [!run.some((_, j) => opts.codes[a + j] === "M"), run.some((_, j) => beat(a + j)), beat(a)];
      if (best && !better({ ...best, rank, replaced, chars }, best)) continue;
      // the fallback move: what depthify gives this photo
      const still = (t: number): ProductKey => ({ t, x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, yaw: 0, ease: "linear" });
      const transition = from < scenes[a].start - 1e-6 ? { kind: "cut" as const, duration: 0 } : scenes[a].transition;
      const [moved] = depthify([{ start: from, image: opts.photo, mode: "photo", keys: [still(0), still(len)], transition }], layout, {
        shift: opts.shift,
        sharp: () => photoZoom(opts.photoPx, geo.frame),
      });
      if (moved.mode !== "depth") continue;
      live.forEach((c, i) => {
        for (const [t, v] of texted) if (v === c) texted.set(t, plated[i]);
      });
      let prev: ProductScene | undefined;
      if (from < scenes[a].start - 1e-6) {
        // the scene before, squeezed: its keys and punches keep their order over the shorter time
        const p = scenes[a - 1];
        const k = (from - p.start) / (scenes[a].start - p.start);
        prev = { ...p, keys: p.keys.map((x) => ({ ...x, t: r4(x.t * k) })), ...(p.shots ? { shots: p.shots.map((s) => ({ ...s, t: r4(s.t * k) })) } : {}) };
      }
      best = {
        a,
        b,
        rank,
        replaced,
        chars,
        texts: texted,
        shapes: shaped,
        prev,
        scene: { start: from, image: opts.photo, mode: "depth", keys: moved.keys, transition, shot3d: shotOf(opts.cutout, len, opts.shift, size, y) },
      };
    }
  if (!best) return null;
  const pick: Pick = best;
  const out = scenes.flatMap((s, j) => (j === pick.a ? [pick.scene] : j > pick.a && j <= pick.b ? [] : j === pick.a - 1 && pick.prev ? [pick.prev] : [s]));
  return { scenes: out, texts: texts.map((t) => pick.texts.get(t) ?? t), shapes: shapes.map((s) => pick.shapes.get(s) ?? s), index: pick.a };
}
