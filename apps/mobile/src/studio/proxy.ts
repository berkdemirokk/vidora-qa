/**
 * Pure logic for the editor's proxy preview (a real low-resolution MP4 drawn
 * by the same engine as the final video). Tested in src/proxy.test.mjs.
 */

export type ProxyTier = { width: number; fps: number };

/**
 * Cheapest quality last. Tier 0 draws on the same 1/30 s grid as the final
 * video; 24 fps is made safe by the native sub-frame rule.
 */
export const PROXY_TIERS: readonly ProxyTier[] = [
  { width: 540, fps: 30 },
  { width: 540, fps: 24 },
  { width: 360, fps: 24 },
];

/** Tier state kept in memory for the app session. */
export type TierState = { index: number; fastStreak: number };

export const INITIAL_TIER: TierState = { index: 0, fastStreak: 0 };

/** A proxy slower than this (ms per video second) drops one tier. */
export const SLOW_MS_PER_SECOND = 1000;
/** A proxy faster than this counts towards going back up. */
export const FAST_MS_PER_SECOND = 500;
/** Fast cool proxies in a row before going back up one tier. */
export const FAST_STREAK = 3;
/** thermalState values: 2 = serious, 1 = fair. */
const THERMAL_SERIOUS = 2;
const THERMAL_FAIR = 1;

/**
 * The tier for the next proxy. Down one tier when the last proxy took more
 * than 1.0 s per video second or the device is `serious` hot; back up one tier
 * after 3 in a row under 0.5 s per video second while at most `fair`. Never
 * leaves the tier list.
 */
export function nextTier(
  current: TierState,
  lastMsPerVideoSecond: number,
  thermal: number,
): TierState {
  const last = PROXY_TIERS.length - 1;
  const slow = lastMsPerVideoSecond > SLOW_MS_PER_SECOND;
  const hot = thermal >= THERMAL_SERIOUS;
  if (slow || hot)
    return { index: Math.min(last, current.index + 1), fastStreak: 0 };
  const fast =
    lastMsPerVideoSecond >= 0 &&
    lastMsPerVideoSecond < FAST_MS_PER_SECOND &&
    thermal <= THERMAL_FAIR;
  if (!fast) return { index: current.index, fastStreak: 0 };
  const streak = current.fastStreak + 1;
  if (streak >= FAST_STREAK)
    return { index: Math.max(0, current.index - 1), fastStreak: 0 };
  return { index: current.index, fastStreak: streak };
}

/** The playhead for a new proxy of `newDuration`, from the old one's time. */
export function swapTime(oldTime: number, newDuration: number): number {
  if (!Number.isFinite(oldTime) || !(newDuration > 0) || oldTime < 0) return 0;
  return oldTime % newDuration;
}

/** Calibrated on the device from 10 final renders (section 7, P3). */
export const RENDER_ETA_K = 1;

/**
 * Seconds left for the final render, from the last proxy's speed: wall time
 * per video second, scaled by the pixel ratio, the frame rate ratio and the
 * part still to do. Null without a measurement.
 */
export function renderEta(
  msPerVideoSecond: number | null | undefined,
  proxyPixels: number,
  finalPixels: number,
  duration: number,
  k: number = RENDER_ETA_K,
  /** `progress` 0...1 of the final render; fps of the proxy and of the final. */
  extra: { progress?: number; proxyFps?: number; finalFps?: number } = {},
): number | null {
  if (
    msPerVideoSecond === null ||
    msPerVideoSecond === undefined ||
    !(msPerVideoSecond > 0) ||
    !(proxyPixels > 0) ||
    !(finalPixels > 0) ||
    !(duration > 0) ||
    !(k > 0)
  )
    return null;
  const { progress = 0, proxyFps, finalFps } = extra;
  const left = 1 - Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  // Nearly done: the estimate would only flicker, so it is hidden.
  if (left < 0.03) return null;
  // The proxy draws fewer frames per second than the final render.
  const fpsRatio =
    proxyFps !== undefined && finalFps !== undefined && proxyFps > 0 && finalFps > 0
      ? finalFps / proxyFps
      : 1;
  const seconds =
    ((msPerVideoSecond / 1000) * duration * finalPixels * k * fpsRatio * left) /
    proxyPixels;
  return Number.isFinite(seconds) ? Math.max(1, Math.round(seconds)) : null;
}

/** Wall time of a proxy per second of video (ms); null when unknown. */
export function msPerVideoSecond(ms: number, duration: number): number | null {
  return ms > 0 && duration > 0 ? ms / duration : null;
}
