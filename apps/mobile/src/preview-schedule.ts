/**
 * When the editor asks the renderer for preview frames. Pure (timers are
 * injected), so the sequence "cut-out arrives, backdrop resolves, frames are
 * requested for the final spec" is tested in Node.
 *
 * - Each change waits `debounceMs`; only the last spec of a burst is drawn.
 * - A quick pass comes first, then the full pass (when `twoPasses`).
 * - A pass that brings nothing back (cancelled as stale, or a passing native
 *   error) for a valid spec is retried after `retryMs`, up to `maxRetries`
 *   times. Before this, a cancelled first pass left the editor on a still
 *   picture until the next edit (QA run 13).
 * - The result of a pass is generic (`R`: frame URIs, or a proxy video).
 * - `cancelInFlight` is called once when a new spec arrives while a pass is
 *   running, so the renderer stops at once instead of finishing a pass nobody
 *   will show (the JS queue only runs the next call after the running one).
 * - `skipQuick` lets edits that do not change the picture go straight to the
 *   full pass.
 */
export type PreviewPass = "quick" | "full";

export type PreviewScheduleOptions<S, R = string[]> = {
  /**
   * `control.isCurrent()` is false once a newer spec arrived: a job still
   * queued then must return null without touching the renderer. The job
   * calls `control.started()` when it begins native work; only then does a
   * newer spec cancel it (a queued job is not running, and cancelling would
   * stop whatever else holds the native side).
   */
  request: (
    spec: S,
    pass: PreviewPass,
    control: { isCurrent: () => boolean; started: () => void },
  ) => Promise<R | null>;
  onFrames: (spec: S, result: R, pass: PreviewPass) => void;
  /** True for a result with nothing in it (default: an empty array). */
  isEmpty?: (result: R) => boolean;
  /** Stop the pass that is running (a newer spec arrived). */
  cancelInFlight?: () => void;
  /** True: skip the quick pass for this spec and run the full pass alone. */
  skipQuick?: (spec: S) => boolean;
  onUpdating: (busy: boolean) => void;
  /** False for specs the renderer refuses; those are not retried. */
  isValid: (spec: S) => boolean;
  twoPasses: () => boolean;
  debounceMs: number;
  retryMs: number;
  maxRetries: number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  /** A pass came back empty and is tried again (`tries` so far). */
  onRetry?: (tries: number) => void;
  /** Retries used up without a full set of frames. */
  onGiveUp?: () => void; /** Retries used up and this spec got no frames at all. */
  onFailed?: () => void;
};

export function createPreviewSchedule<S, R = string[]>(
  options: PreviewScheduleOptions<S, R>,
) {
  let token = 0;
  let timer: unknown = null;
  /** Requests running natively (a stale one may still be winding down); `cancelSent`: told to stop. */
  let inFlight = 0;
  let cancelSent = false;
  const empty = (result: R | null): boolean =>
    result === null ||
    (options.isEmpty
      ? options.isEmpty(result)
      : Array.isArray(result) && result.length === 0);
  const later = (fn: () => void, ms: number) => {
    if (timer !== null) options.clearTimer(timer);
    timer = options.setTimer(() => {
      timer = null;
      fn();
    }, ms);
  };
  const attempt = async (
    mine: number,
    spec: S,
    tries: number,
    shownQuick: boolean,
  ) => {
    const current = () => mine === token;
    const ask = async (pass: PreviewPass) => {
      let begun = false;
      const control = {
        isCurrent: current,
        started: () => {
          if (begun) return;
          begun = true;
          inFlight++;
          cancelSent = false;
        },
      };
      try {
        return await options.request(spec, pass, control);
      } catch {
        return null;
      } finally {
        if (begun) inFlight--;
      }
    };
    let quick = shownQuick;
    if (!quick && options.twoPasses() && options.skipQuick?.(spec)) quick = true;
    if (!quick) {
      const result = await ask("quick");
      if (!current()) return;
      if (result !== null && !empty(result)) {
        options.onFrames(spec, result, "quick");
        quick = true;
      }
    }
    let full = !options.twoPasses();
    if (!full && quick) {
      const result = await ask("full");
      if (!current()) return;
      if (result !== null && !empty(result)) {
        options.onFrames(spec, result, "full");
        full = true;
      }
    }
    if (
      (!quick || !full) &&
      options.isValid(spec) &&
      tries < options.maxRetries
    ) {
      options.onRetry?.(tries + 1);
      later(() => void attempt(mine, spec, tries + 1, quick), options.retryMs);
      return;
    }
    if (!quick || !full) options.onGiveUp?.();
    if (!quick) options.onFailed?.();
    options.onUpdating(false);
  };
  return {
    /** A new spec (null clears). Only the last one of a burst is drawn. */
    update(spec: S | null) {
      if (inFlight > 0 && !cancelSent) {
        cancelSent = true;
        options.cancelInFlight?.();
      }
      token++;
      const mine = token;
      if (timer !== null) {
        options.clearTimer(timer);
        timer = null;
      }
      if (spec === null) {
        options.onUpdating(false);
        return;
      }
      options.onUpdating(true);
      later(() => void attempt(mine, spec, 0, false), options.debounceMs);
    },
    /** A pass is being asked for right now. */
    isInFlight: () => inFlight > 0,
    dispose() {
      token++;
      if (timer !== null) options.clearTimer(timer);
      timer = null;
    },
  };
}
