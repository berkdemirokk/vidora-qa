import type { ProductKey, ProductScene } from "../product-templates.ts";
import { keysForRatio, type RatioLayout } from "./build.ts";
import type { Family } from "./look.ts";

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
