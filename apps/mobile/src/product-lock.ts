/**
 * "The product never changes": after an AI shot arrives, the seller's real
 * product pixels are pasted back over the model's redraw, on the phone (spec
 * docs/superpowers/specs/2026-11-24-urun-degismez.md). Native code (module
 * "KareviaLock", modules/karevia-editor/ios/ProductLock.swift) only measures
 * where the model left the product and composites; every decision is made
 * here, so it is unit-tested in node and tunable over the air.
 *
 * Never loses the paid image: any failure returns the raw shot.
 */
import { requireOptionalNativeModule } from "expo";
import { AppState } from "react-native";
import { SCENE_STYLES, type ProductRect } from "./cloud-rules";

export type LockKind = "context" | "hand" | "macro" | "hero";
export type LockMode = "locked" | "bbox" | "ai";
export type Placement = { x: number; y: number; scale: number };

/** OTA kill switch: false returns every shot unchanged. */
export const LOCK_ENABLED = true;

/**
 * AI Sahne hero paste-back (spec phase 3). Off until the worker with the hero
 * "placed" wording is deployed and the device pass is done; deploy the worker
 * before any client turns this on.
 */
export const HERO_LOCK = false;

export type LockPolicy = {
  /** Vision path: best IoU (coverage rule) to paste at the refined rect. */
  lockIoU: number;
  /** Simulator / edges path: best normalised cross-correlation. */
  lockNcc: number;
  /** Device build with an edges measure: stricter NCC (Vision failed there). */
  deviceNcc: number;
  bboxIoU: number;
  maxAspectDelta: number;
  maxGhost: number;
};
export const LOCK_POLICY: LockPolicy = {
  lockIoU: 0.85,
  lockNcc: 0.6,
  deviceNcc: 0.8,
  bboxIoU: 0.6,
  maxAspectDelta: 0.15,
  maxGhost: 0.06,
};

/** What native measureLock returns; rects are fractions of the AI image (y down). */
export type LockMeasure = {
  maskSource: "vision" | "edges";
  expected: ProductRect;
  refined: ProductRect;
  score: number;
  iouExpected: number;
  bbox: ProductRect | null;
  iouBbox: number;
  aspectDelta: number;
  ghost: number;
  ghostBbox: number;
  occluder: number;
  ms: number;
  /** The best candidate sat on the border of the search grid: no convergence. */
  refinedAtEdge?: boolean;
  /** True on a real device build (false in the simulator). Absent = simulator. */
  device?: boolean;
};
export type LockResult = { uri: string; mode: LockMode; score: number };

const SHOT_KINDS: Record<string, LockKind> = {
  "shot-context": "context",
  "shot-hand": "hand",
  "shot-macro": "macro",
};

/** Shot or hero style id to lock kind; null = never paste (garment model styles, unknown ids). */
export function lockKind(style: string): LockKind | null {
  if (Object.prototype.hasOwnProperty.call(SHOT_KINDS, style)) return SHOT_KINDS[style];
  if (style === "model-studio" || style === "model-street") return null;
  return SCENE_STYLES.some((s) => s.id === style) ? "hero" : null;
}

/**
 * The rect the still renderer drew the cut-out at (mirrors drawFrame + fit,
 * single key, yaw 0): centre at (x, y), height `scale` of the frame, shrunk
 * by fit = min(1, 0.9 W / (scale H aspect)). Fractions of the frame, top-left origin.
 */
export function expectedRect(
  at: Placement,
  cutout: { width: number; height: number },
  frame: { width: number; height: number },
): ProductRect {
  const W = frame.width;
  const H = frame.height;
  const aspect = Math.max(1, cutout.width) / Math.max(1, cutout.height);
  const fit = Math.min(1, (W * 0.9) / Math.max(1, at.scale * H * aspect));
  const h = at.scale * H * fit;
  const w = h * aspect;
  return {
    x: (at.x * W - w / 2) / W,
    y: (at.y * H - h / 2) / H,
    width: w / W,
    height: h / H,
  };
}

/**
 * Contain-fit a cut-out in a box: bottom-aligned (standing products),
 * centred for "hand". `aspect` is the cut-out's width / height in the box's
 * own units (fractions of the image), i.e. pixel aspect times frame height / width.
 */
export function fitInBox(box: ProductRect, aspect: number, kind: LockKind): ProductRect {
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 1;
  let width = box.width;
  let height = width / a;
  if (height > box.height) {
    height = box.height;
    width = height * a;
  }
  return {
    x: box.x + (box.width - width) / 2,
    y: kind === "hand" ? box.y + (box.height - height) / 2 : box.y + box.height - height,
    width,
    height,
  };
}

/** The decision table of spec section 3.2. Pure. */
export function lockPlan(
  m: LockMeasure | null,
  kind: LockKind | null,
  policy: LockPolicy = LOCK_POLICY,
): { mode: LockMode; rect: ProductRect | null } {
  const ai = { mode: "ai" as const, rect: null };
  if (!m || !kind) return ai;
  if (m.maskSource === "vision") {
    if (!m.refinedAtEdge && m.score >= policy.lockIoU && m.ghost <= policy.maxGhost)
      return { mode: "locked", rect: m.refined };
    if (
      m.bbox &&
      m.iouBbox >= policy.bboxIoU &&
      m.aspectDelta <= policy.maxAspectDelta &&
      m.ghostBbox <= policy.maxGhost
    )
      return { mode: "bbox", rect: m.bbox };
    return ai;
  }
  // Edges only: no mask, so nothing to rim-fill or fit a box to.
  if (m.refinedAtEdge) return ai;
  if (m.device)
    return m.score >= policy.deviceNcc && m.ghost <= policy.maxGhost
      ? { mode: "locked", rect: m.refined }
      : ai;
  return m.score >= policy.lockNcc ? { mode: "locked", rect: m.refined } : ai;
}

type LockNative = {
  measureLock(request: {
    scene: string;
    cutout: string;
    x: number;
    y: number;
    scale: number;
    kind: LockKind;
  }): Promise<LockMeasure>;
  applyLock(request: {
    scene: string;
    cutout: string;
    dest: string;
    rect: ProductRect;
    kind: LockKind;
    mode: LockMode;
    maxScale: number;
  }): Promise<{ uri: string; width: number; height: number }>;
};

const native = requireOptionalNativeModule<LockNative>("KareviaLock");

/** Paste-back can run here: switch on and the native module is in this binary. */
export const lockAvailable = (): boolean => LOCK_ENABLED && native != null;

const modes = new Map<string, LockMode>();

/**
 * Release gate: a lockable shot that paste-back could not match ("ai") must not be shown as the
 * product. True = drop it (the film uses the seller's own photo instead). Only when the lock can
 * run on this build; an older binary without the module keeps its previous behaviour.
 */
export function shotRejected(mode: LockMode, kind: LockKind | null, available: boolean): boolean {
  return available && kind !== null && mode === "ai";
}

/** Mode of a shot this session produced; for the "küçük farklar olabilir" note. */
export function lockModeOf(uri: string): LockMode | null {
  return modes.get(uri) ?? null;
}

/** Core Image GPU work is refused in the background: wait until the app is active. */
function waitActive(): Promise<void> {
  if (AppState.currentState === "active") return Promise.resolve();
  return new Promise((resolve) => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        subscription.remove();
        resolve();
      }
    });
  });
}

export type LockDeps = {
  native?: LockNative | null;
  enabled?: boolean;
  waitActive?: () => Promise<void>;
};

/** Shots are 9:16 (768 x 1344) unless the caller says otherwise (hero ratios). */
const SHOT_FRAME = { width: 768, height: 1344 };

/**
 * Measure, decide, composite. Never throws and never loses the paid image:
 * missing native module (older build), LOCK_ENABLED false, kind null, a
 * native error or mode "ai" all return the raw URI. Waits for AppState
 * "active" first.
 */
export async function lockShot(
  input: {
    scene: string;
    cutout: { uri: string; width: number; height: number };
    at: Placement;
    kind: LockKind | null;
    /** Pixel size of the AI image; default 768 x 1344. */
    frame?: { width: number; height: number };
  },
  deps: LockDeps = {},
): Promise<LockResult> {
  const raw: LockResult = { uri: input.scene, mode: "ai", score: 0 };
  const lib = deps.native === undefined ? native : deps.native;
  const enabled = deps.enabled ?? LOCK_ENABLED;
  const { kind } = input;
  if (!kind) return raw;
  modes.set(input.scene, "ai");
  if (!enabled || !lib) return raw;
  // Core Image may hand back a degraded image if the app leaves the foreground mid-way.
  let away = false;
  const watch = AppState.addEventListener("change", (state) => {
    if (state !== "active") away = true;
  });
  try {
    await (deps.waitActive ?? waitActive)();
    away = false;
    const measure = await lib.measureLock({
      scene: input.scene,
      cutout: input.cutout.uri,
      x: input.at.x,
      y: input.at.y,
      scale: input.at.scale,
      kind,
    });
    const plan = lockPlan(measure, kind);
    const { mode } = plan;
    if (mode === "ai" || !plan.rect) return { ...raw, score: measure.score };
    // "bbox": the model's product box; the cut-out is contain-fitted in it.
    const rect =
      mode === "bbox"
        ? fitInBox(plan.rect, boxAspect(input.cutout, input.frame), kind)
        : plan.rect;
    // Same "vidora-ai-scene-" prefix, so the editor's cache sweep still finds it.
    const dest = input.scene.replace(/(\.jpe?g)?$/i, "-locked.jpg");
    const out = await lib.applyLock({
      scene: input.scene,
      cutout: input.cutout.uri,
      dest,
      rect,
      kind,
      mode,
      maxScale: 1.5,
    });
    // The leftover file is only cache: the editor's "vidora-ai-scene-" sweep removes it.
    if (away || AppState.currentState !== "active") return raw;
    modes.set(out.uri, mode);
    return { uri: out.uri, mode, score: measure.score };
  } catch {
    return raw;
  } finally {
    watch.remove();
  }
}

/**
 * The aspect `fitInBox` wants for a cut-out inside an image of `frame`:
 * pixel aspect times frame height over frame width.
 */
export function boxAspect(
  cutout: { width: number; height: number },
  frame: { width: number; height: number } = SHOT_FRAME,
): number {
  return (Math.max(1, cutout.width) / Math.max(1, cutout.height)) * (frame.height / frame.width);
}
