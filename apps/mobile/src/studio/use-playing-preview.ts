import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useVideoPlayer } from "expo-video";
import { Image, PixelRatio } from "react-native";
import {
  cancelPreview,
  hasPlayingPreview,
  hasProxyPreview,
  previewFlipbook,
  productPosterTime,
  renderProxy,
  type ProxyPreview,
} from "../product";
import { specProblems, type ProductVideoSpec } from "../product-templates";
import { nativePreviewQueue } from "../native-queue";
import { createPreviewSchedule } from "../preview-schedule";
import { previewFreezeStep } from "../preview-freeze";
import { diag } from "../diag";
import {
  FLIPBOOK_FPS,
  QUICK_FPS,
  flipbookTimes,
  fullPassWidth,
} from "./flipbook";
import {
  INITIAL_TIER,
  PROXY_TIERS,
  SLOW_MS_PER_SECOND,
  msPerVideoSecond,
  nextTier,
  type TierState,
} from "./proxy";

export type Flipbook = { uris: string[]; duration: number };

/** The real video of the cut (proxy MP4) and its poster frame. */
export type ProxyVideo = { uri: string; poster: string; duration: number };

/** Speed of the last proxy, for the render's "about N s" line. */
export type ProxyStats = {
  msPerVideoSecond: number;
  pixels: number;
  fps: number;
};

/** Tier state lives for the app session (not per editor visit). */
let sessionTier: TierState = INITIAL_TIER;

/** What a pass brings back: frame files, or the proxy video. */
type PassResult = string[] | ProxyPreview;

/** The spec without its music: equal keys mean the picture is the same. */
function pictureKey(spec: ProductVideoSpec): string {
  return JSON.stringify({ ...spec, music: undefined });
}

/** Wait after the last edit before drawing new frames. */
const DEBOUNCE_MS = 400;
/** Wait before asking again when a pass came back empty (e.g. stale). */
const RETRY_MS = 600;
const MAX_RETRIES = 8;

/**
 * The video for the looping preview, redrawn shortly after each edit. A
 * quick pass (3 fps frames) arrives first, then the full pass: on builds
 * with the native proxy a real low-resolution MP4 (music inside), else the
 * 24 fps flipbook. When the proxy fails the flipbook is the fallback. The
 * previous picture stays on screen until the new one is ready; with a proxy
 * on screen a newer quick result is shown over it as a still
 * (`proxyStale`) until the new proxy swaps in.
 *
 * Calls go through the shared native preview queue (posters use it too), so
 * a poster never cancels the preview; a pass that still comes back empty is
 * retried (`preview-schedule.ts`).
 *
 * `frozen` (a video render is running): no native call is made, the retry
 * timer is dropped and a pass still in flight is ignored, so no new frames
 * are committed and the frame on screen stays. The native render takes the
 * device to itself and makes every pending preview pass stale (its
 * PreviewGate.invalidate), so a preview asking during the render would only
 * come back empty and be retried again and again. When `frozen` ends the
 * preview continues exactly as before: nothing is asked again if the last
 * ask had finished for this spec (the frames are still valid); an ask that
 * was cut short, or a spec that changed meanwhile, is asked again.
 */
export function usePlayingPreview(
  spec: ProductVideoSpec | null,
  mediaKey: string,
  boxWidth = 0,
  frozen = false,
  /** Turns the spec into what the proxy draws (adds the beat music, like the final render). */
  prepare?: (spec: ProductVideoSpec) => Promise<ProductVideoSpec>,
  /** Changes when `prepare` would give another result for the same spec (the beat). */
  prepareKey = "",
): {
  flipbook: Flipbook | null;
  /** The real video; null until the first proxy, on builds without one, and after a flipbook fallback. */
  proxy: ProxyVideo | null;
  /** The flipbook is newer than the proxy on screen: show it over the video. */
  proxyStale: boolean;
  proxyStats: ProxyStats | null;
  updating: boolean;
  /** The passes gave up and this spec has no frames. */
  failed: boolean;
  /** Ask again for the current spec. */
  retry: () => void;
} {
  const [flipbook, setFlipbook] = useState<Flipbook | null>(null),
    [proxy, setProxy] = useState<ProxyVideo | null>(null),
    [proxyStale, setProxyStale] = useState(false),
    [proxyStats, setProxyStats] = useState<ProxyStats | null>(null),
    [updating, setUpdating] = useState(false),
    [failed, setFailed] = useState(false);
  // Read by the full pass; kept outside the schedule so a resize alone does
  // not redraw.
  const box = useRef(boxWidth);
  box.current = boxWidth;
  const prepareNow = useRef(prepare);
  prepareNow.current = prepare;
  /** The picture key of the spec the proxy on screen was drawn from. */
  const proxyShown = useRef<string | null>(null);
  /** Even the lowest tier was too slow: this editor visit keeps the flipbook. */
  const flipbookOnly = useRef(false);
  // Read by every callback below; set while rendering, so it is current
  // before the commit that shows the frozen state.
  const frozenNow = useRef(frozen);
  frozenNow.current = frozen;
  /** The spec the schedule was last asked for, and whether that ask ended. */
  const asked = useRef<ProductVideoSpec | null>(null);
  const settled = useRef(false);
  /** The freeze cut an ask short or skipped a changed spec. */
  const wasFrozen = useRef(false);
  const schedule = useRef<ReturnType<
    typeof createPreviewSchedule<ProductVideoSpec, PassResult>
  > | null>(null);
  if (!schedule.current)
    schedule.current = createPreviewSchedule<ProductVideoSpec, PassResult>({
      request: (next, pass, control) =>
        nativePreviewQueue.enqueue(async (): Promise<PassResult | null> => {
          // A job queued before the render began, or superseded by a newer
          // edit while it waited, must not reach the native side.
          if (frozenNow.current || !control.isCurrent()) return null;
          control.started();
          // Older builds: the three still frames.
          if (!hasPlayingPreview()) return previewFlipbook(next, []);
          const full = pass === "full";
          if (full && hasProxyPreview() && !flipbookOnly.current) {
            const tier = PROXY_TIERS[sessionTier.index] ?? PROXY_TIERS[0];
            try {
              const made = await prepareNow.current?.(next);
              return await renderProxy(made ?? next, {
                width: tier.width,
                fps: tier.fps,
                posterTime: productPosterTime(next),
              });
            } catch (error) {
              // The flipbook below keeps the preview working.
              diag("proxy failed, flipbook used", { error });
            }
          }
          return previewFlipbook(
            next,
            flipbookTimes(next.duration, full ? FLIPBOOK_FPS : QUICK_FPS),
            full
              ? fullPassWidth(next.ratio, box.current, PixelRatio.get())
              : undefined,
          );
        }, "high"),
      isEmpty: (result) =>
        Array.isArray(result) ? result.length === 0 : !result.uri,
      // A stale pass stops now instead of holding the queue until it ends.
      cancelInFlight: cancelPreview,
      // Music and volume edits do not change the picture: no still needed
      // while a proxy of the same picture is on screen.
      skipQuick: (next) =>
        proxyShown.current !== null && proxyShown.current === pictureKey(next),
      onFrames: (next, result, pass) => {
        // A render started meanwhile: the frame on screen stays.
        if (frozenNow.current) return;
        if (!Array.isArray(result)) {
          const per = msPerVideoSecond(result.ms, result.duration);
          const used = sessionTier.index;
          diag("proxy", {
            ms: result.ms,
            tier: used,
            thermal: result.thermal,
            width: result.width,
            fps: result.fps,
          });
          if (per !== null) {
            sessionTier = nextTier(sessionTier, per, result.thermal);
            setProxyStats({
              msPerVideoSecond: per,
              pixels: result.width * result.height,
              fps: result.fps,
            });
            if (used === PROXY_TIERS.length - 1 && per > SLOW_MS_PER_SECOND) {
              flipbookOnly.current = true;
              diag("proxy too slow at the lowest tier, flipbook kept", { per });
            }
          }
          proxyShown.current = pictureKey(next);
          setProxy({
            uri: result.uri,
            poster: result.poster,
            duration: next.duration,
          });
          setProxyStale(false);
          return;
        }
        // Decode ahead so flipping never waits on the disk.
        result.forEach((uri) => void Image.prefetch(uri).catch(() => false));
        setFlipbook({ uris: result, duration: next.duration });
        if (pass === "quick") {
          // Over a proxy of the old picture: shown as a still until the new proxy.
          setProxyStale(proxyShown.current !== null);
        } else {
          // The flipbook is the full result (old build or proxy fallback).
          proxyShown.current = null;
          setProxy(null);
          setProxyStale(false);
        }
      },
      onUpdating: (busy) => {
        if (!busy) settled.current = true;
        setUpdating(busy);
      },
      isValid: (next) => specProblems(next).length === 0,
      twoPasses: hasPlayingPreview,
      debounceMs: DEBOUNCE_MS,
      retryMs: RETRY_MS,
      maxRetries: MAX_RETRIES,
      // A preview that does not start (QA run 13) shows up in the log.
      onRetry: (tries) => diag("preview retry", { tries }),
      onFailed: () => setFailed(true),
      onGiveUp: () => diag("preview stalled", { tries: MAX_RETRIES }),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (handle) =>
        clearTimeout(handle as ReturnType<typeof setTimeout>),
    });

  const latestSpec = useRef(spec);
  latestSpec.current = spec;
  /** Ask the schedule for these frames (debounced, quick pass then full). */
  const ask = useCallback((next: ProductVideoSpec | null) => {
    asked.current = next;
    settled.current = false;
    schedule.current?.update(next);
  }, []);
  // Text and beat edits keep the last frame. A different product must never inherit it.
  useLayoutEffect(() => {
    schedule.current?.dispose();
    setFlipbook(null);
    setProxy(null);
    setProxyStale(false);
    proxyShown.current = null;
  }, [mediaKey]);
  useEffect(() => {
    setFailed(false);
    // While frozen nothing is asked; the thaw below asks for the latest spec.
    if (!frozenNow.current) ask(spec);
    // `prepareKey`: the beat changed, the same spec needs a new proxy.
  }, [spec, mediaKey, prepareKey, ask]);
  const retry = useCallback(() => {
    if (frozenNow.current) return;
    setFailed(false);
    ask(latestSpec.current);
  }, [ask]);
  useEffect(() => {
    const step = previewFreezeStep({
      frozen,
      wasFrozen: wasFrozen.current,
      settled: settled.current,
      askedIsLatest: asked.current === latestSpec.current,
    });
    wasFrozen.current = frozen;
    if (step === "drop") {
      // Drop what is waiting (debounce, retry timer) and ignore a pass in
      // flight (its frames are never committed). An ask that already ended
      // keeps its frames ("keep"): they stay valid for this spec.
      schedule.current?.dispose();
      setUpdating(false);
    } else if (step === "restart") {
      ask(latestSpec.current);
    }
  }, [frozen, ask]);
  useEffect(() => () => schedule.current?.dispose(), []);

  return { flipbook, proxy, proxyStale, proxyStats, updating, failed, retry };
}

/** The mute choice lasts for the app session, across editor visits. */
let mutedThisSession = false;

/**
 * Plays the chosen music with the looping preview: it starts, stops and
 * jumps back to the start together with the frames (PreviewPlayer's
 * onPlayback). Muting lets other apps' audio keep playing.
 */
export function usePreviewMusic(
  uri: string | null,
  duration: number,
  volume: number,
): {
  onPlayback: (playing: boolean, time: number) => void;
  muted: boolean;
  setMuted: (muted: boolean) => void;
} {
  const [muted, setMutedState] = useState(mutedThisSession);
  const player = useVideoPlayer(uri ? { uri } : null, (created) => {
    created.loop = false;
    created.volume = volume;
    created.muted = mutedThisSession;
    // "auto": other apps keep playing while the preview is muted.
    created.audioMixingMode = "auto";
    created.showNowPlayingNotification = false;
    created.staysActiveInBackground = false;
  });
  /** Last state reported by the preview, to resume a newly chosen track. */
  const clock = useRef({ playing: false, time: 0, at: 0 });

  useEffect(() => {
    player.muted = muted;
  }, [player, muted]);
  useEffect(() => {
    player.volume = volume;
  }, [player, volume]);

  // A new track (or the first one) joins in at the preview's current time.
  useEffect(() => {
    const { playing, time, at } = clock.current;
    if (!uri || !playing) return;
    try {
      const elapsed = time + (Date.now() - at) / 1000;
      player.currentTime = duration > 0 ? elapsed % duration : 0;
      player.play();
    } catch {
      // The player is being replaced; the next loop restarts the music.
    }
  }, [player, uri, duration]);

  const onPlayback = useCallback(
    (playing: boolean, time: number) => {
      clock.current = { playing, time, at: Date.now() };
      if (!uri) return;
      try {
        if (playing) {
          player.currentTime = time;
          player.play();
        } else player.pause();
      } catch {
        // Released player (screen closing): nothing to stop.
      }
    },
    [player, uri],
  );

  const setMuted = useCallback((next: boolean) => {
    mutedThisSession = next;
    setMutedState(next);
  }, []);

  return { onPlayback, muted, setMuted };
}
