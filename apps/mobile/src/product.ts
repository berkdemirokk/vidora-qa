import { Directory, File, Paths } from "expo-file-system";
import { randomUUID } from "expo-crypto";
import { requireOptionalNativeModule } from "expo";
import * as ImagePicker from "expo-image-picker";
import { Image } from "react-native";
import {
  LocalizedError,
  discardTarget,
  newExportTarget,
  registerExport,
  type Clip,
} from "./media";
import { nativeErrorEnglish, nativeErrorTurkish } from "./native-errors";
import { diag } from "./diag";
import { look2, setLook2Native, setSprint4Native } from "./native-gate";
import {
  fallbackErrorText,
  frameSize,
  isWholePhotoCutout,
  posterTime,
  specProblems,
  stillSize,
  type ImageInfo,
  type PhotoQuality,
  type ProductVideoSpec,
} from "./product-templates";
import {
  categoryById,
  parseCopySuggestions,
  type CategoryId,
  type CopySuggestions,
} from "./product-catalog";

type Subscription = { remove: () => void };
type NativeProduct = {
  cinematicFeatures?: () => string[];
  cutout: (source: string, dest: string) => Promise<Cutout>;
  render: (spec: ProductVideoSpec, dest: string) => Promise<string>;
  /** Missing in builds made before the preview was added. */
  frame?: (
    spec: ProductVideoSpec,
    time: number,
    dest: string,
  ) => Promise<string>;
  /** Missing in builds made before the playing preview was added. */
  frames?: (
    spec: ProductVideoSpec,
    times: number[],
    destDir: string,
    /** Builds before the width argument ignore it and draw 360 px. */
    width?: number,
  ) => Promise<string[]>;
  /**
   * Missing in builds made before the proxy preview: the video as a low-resolution MP4 (music
   * muxed in) plus a poster JPEG next to it (dest with .jpg). Fails as stale like `frames`.
   */
  proxy?: (
    spec: ProductVideoSpec,
    dest: string,
    width: number,
    fps: number,
    posterTime: number,
  ) => Promise<{
    uri: string;
    poster: string;
    width: number;
    height: number;
    fps: number;
    ms: number;
    thermal: number;
  }>;
  /** Missing in builds made before the proxy preview: makes the running preview pass stale. */
  cancelPreview?: () => void;
  /**
   * Missing in builds made before still export was added. `width` 0 = video
   * size; `maxBytes` 0 = no cap. Builds before the size cap return the URI only.
   */
  still?: (
    spec: ProductVideoSpec,
    time: number,
    dest: string,
    width: number,
    maxBytes: number,
  ) => Promise<StillResult | string>;
  /** Missing in builds made before the cover template. */
  subjectMask?: (
    source: string,
    dest: string,
    method: string,
  ) => Promise<SubjectInfo>;
  /** Missing in builds made before the own-photo scene was added. */
  imageInfo?: (source: string) => Promise<ImageInfo>;
  cancelRender: () => void;
  suggestCopy?: (
    category: string,
    product: string,
    lang: string,
  ) => Promise<{ available: boolean; text?: string }>;
  /** Missing in builds made before the availability check. */
  copyAvailability?: (
    lang: string,
  ) => Promise<{ available: boolean; reason?: string }>;
  /**
   * Missing in builds made before listing text. Raw model text (JSON asked
   * in the prompt); throws "product-listing-unavailable" when it cannot run.
   */
  listingText?: (
    name: string,
    category: string,
    price: string,
    lang: string,
  ) => Promise<string>;
  /** Missing in builds made before listing text; throws "product-translate-unavailable". */
  translateTexts?: (
    texts: string[],
    from: string,
    to: string,
  ) => Promise<string[]>;
  /** Missing in builds made before listing text: {write: langs, translate: langs}. */
  textAvailability?: () => Promise<unknown>;
  /** Missing in builds made before listing text: puts text on the pasteboard. */
  copyText?: (text: string) => Promise<boolean>;
  /** True in builds with split/grid scenes, karusel v2, logo, particles, 12 texts and 4 insets (Sprint 4). */
  sprint4Features?: () => boolean;
  /** Missing before the LOOK V2 build: the names of the additions it draws (native-gate.ts Look2Cap). */
  look2Features?: () => string[];
  /** Missing before the LOOK V2 build: six raw colours of a cut-out PNG (#RRGGBB). */
  productPalette?: (source: string) => Promise<string[]>;
  // Sprint 4 native does NOT keep rendering in the background (DidEnterBackground still cancels with
  // product-backgrounded), so it never sets this: hasBackgroundRender() stays false, the old copy stays.
  /** Missing until the build that renders under beginBackgroundTask. */
  backgroundRender?: boolean | (() => boolean);
  /** Missing in builds before 1.2.0: physical RAM in bytes (synchronous). */
  deviceMemory?: () => number;
  addListener: (
    event: "onRenderProgress",
    listener: (payload: { progress: number }) => void,
  ) => Subscription;
};
const native = requireOptionalNativeModule<NativeProduct>("KareviaProduct");
try {
  setSprint4Native(native?.sprint4Features?.() === true);
  setLook2Native(native?.look2Features?.());
} catch {
  setSprint4Native(false);
  setLook2Native(null);
}

/**
 * The six raw colours of a cut-out (LOOK-V2 3.1), for `EditorialInput.look`; null on a binary
 * without the function, or when the picture cannot be measured: the picked palette is used then.
 */
export async function productPalette(cutoutUri: string): Promise<string[] | null> {
  if (!look2("palette") || typeof native?.productPalette !== "function") return null;
  try {
    const raw = await native.productPalette(cutoutUri);
    return Array.isArray(raw) && raw.length === 6 && raw.every((c) => /^#[0-9A-Fa-f]{6}$/.test(c)) ? raw : null;
  } catch {
    return null;
  }
}

/** A saved still: file, size in bytes, pixel size and the JPEG quality used (1 for PNG). */
export type StillResult = {
  uri: string;
  bytes: number;
  width: number;
  height: number;
  quality: number;
};

/**
 * The full-frame subject mask of a photo (cover template), measured on the phone.
 * `uri` is an 8-bit gray PNG at the photo's upright size (2048 px long side at most),
 * white = subject.
 */
export type SubjectInfo = {
  uri: string;
  width: number;
  height: number;
  method: "instance" | "person" | "depth" | "color";
  /** Share of the photo's edge pixels the plain-background flood reached (0...1); 0 when it did not run. */
  plainEdge: number;
  /** 1 for person, depth and color. */
  instances: number;
  /** Largest instance (or the whole mask), fractions of the photo, y down. */
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** Subject area / photo area, 0...1. */
  coverage: number;
  /** 16 columns x 20 rows, row-major: share of each cell that is subject (0...1). */
  grid: number[];
  /** The same cells: mean luma (0...1) of the NON-subject pixels; -1 when the cell is all subject. */
  luma: number[];
};

export type Cutout = {
  uri: string;
  width: number;
  height: number;
  /** Center in the upright source and opaque share of the cropped mask. */
  x?: number;
  y?: number;
  fill?: number;
  /** Missing on builds made before the photo check; see `photoWarnings`. */
  quality?: PhotoQuality;
};

function needNative(): NativeProduct {
  if (!native)
    throw new LocalizedError(
      "Ürün videosu için uygulamanın yeni iOS derlemesi gerekir.",
      "Product videos require the latest iOS build of the app.",
    );
  return native;
}

/**
 * Native errors carry English text, sometimes with a "product-code:" prefix
 * and the bridge's wrapper. Known messages become clean text in both languages.
 */
function localized(
  error: unknown,
  context: "video" | "cutout" | "still" = "video",
): unknown {
  if (error instanceof LocalizedError) return error;
  const message = error instanceof Error ? error.message : String(error);
  // Specific codes first: "product-cutout-backgrounded" and
  // "product-still-backgrounded" are not the video's background stop.
  for (const [code, tr, en] of CODED)
    if (message.includes(code)) {
      return new LocalizedError(tr, en, code);
    }
  if (message.includes("product-backgrounded"))
    return new LocalizedError(
      "Uygulama arka plana geçtiği için video durduruldu. Video hazırlanırken Vidora'yı açık tut.",
      "The video was stopped because the app went to the background. Keep Vidora open while it renders.",
      "product-backgrounded",
    );
  const tr = nativeErrorTurkish(message),
    en = nativeErrorEnglish(message);
  // Unknown system errors still get a readable sentence in both languages;
  // the raw text goes to the diagnostic log, not to the user.
  const fallback = fallbackErrorText(context);
  if (tr === null || en === null)
    diag("product: unmapped native error", message);
  return new LocalizedError(
    tr ?? fallback.tr,
    en ?? fallback.en,
    message.includes("product-no-subject") ? "product-no-subject" : undefined,
  );
}

/** Native error codes this file words itself (native-errors.ts may add them too). */
const CODED: readonly [code: string, tr: string, en: string][] = [
  [
    "product-no-space",
    "iPhone'da yer kalmadı. Biraz yer açıp tekrar dene.",
    "Your iPhone is out of storage. Free up some space and try again.",
  ],
  [
    "product-cutout-failed",
    "Ürün arka plandan ayrılamadı. Tekrar dene.",
    "The product could not be cut out. Try again.",
  ],
  [
    "product-cutout-backgrounded",
    "Ürün ayrılırken uygulama arka plana geçti. Tekrar dene.",
    "The app went to the background while cutting out the product. Try again.",
  ],
  [
    "product-still-backgrounded",
    "Görsel hazırlanırken uygulama arka plana geçti. Tekrar dene.",
    "The app went to the background while the image was being made. Try again.",
  ],
];

/** Room kept free on top of every estimate (the system needs some too). */
const SPACE_HEADROOM = 30 * 1024 * 1024;

/**
 * Throws the "out of storage" message when the device clearly lacks
 * `bytes` (plus headroom). Unknown free space never blocks.
 */
export function ensureFreeSpace(bytes: number): void {
  let free: number;
  try {
    free = Paths.availableDiskSpace;
  } catch {
    return;
  }
  if (!Number.isFinite(free) || free <= 0) return;
  if (free >= bytes + SPACE_HEADROOM) return;
  diag("product: not enough free space", {
    freeMB: Math.round(free / 1048576),
    neededMB: Math.round((bytes + SPACE_HEADROOM) / 1048576),
  });
  const [, tr, en] = CODED[0];
  throw new LocalizedError(tr, en);
}

/** About how many bytes a render of `spec` writes (bitrate x duration). */
export function renderBytes(spec: ProductVideoSpec): number {
  const high = spec.quality === "1080p";
  const bitsPerSecond =
    spec.bitrate === "compact"
      ? high
        ? 4_500_000
        : 2_500_000
      : high
        ? 10_000_000
        : 5_000_000;
  // Music adds a little; 1.2 covers it and the container.
  return Math.ceil(((bitsPerSecond * spec.duration) / 8) * 1.2);
}

/** A newer preview request (or a render) replaced this preview pass. */
function isStalePreview(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("product-preview-stale");
}

/**
 * Let the user choose product photos (one by default); an empty list when
 * cancelled. `selectionLimit` above 1 turns on multi-select (Batch: 10).
 */
export async function pickProductPhotos(selectionLimit = 1): Promise<string[]> {
  const limit = Math.max(1, Math.floor(selectionLimit));
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: limit > 1,
    orderedSelection: limit > 1,
    selectionLimit: limit,
    allowsEditing: false,
    quality: 1,
  });
  if (result.canceled) return [];
  return result.assets.slice(0, limit).map((asset) => asset.uri);
}

/** Let the user choose one product photo; null when cancelled. */
export async function pickProductPhoto(
  selectionLimit = 1,
): Promise<string | null> {
  return (await pickProductPhotos(selectionLimit))[0] ?? null;
}

/** Throws the "needs the new iOS build" message when there is no native module. */
export function assertNativeProduct(): void {
  needNative();
}

/**
 * Cut the product out of the photo (on device, iOS 17+). The PNG goes to a
 * new file in the cache, or to `destUri` (which must not exist yet: the
 * native call refuses to overwrite). The bundled sample uses `destUri`.
 */
export async function cutOut(
  photoUri: string,
  destUri?: string,
): Promise<Cutout> {
  const product = needNative();
  // The PNG (up to 2048 px, RGBA) plus Vision's working buffers.
  ensureFreeSpace(40 * 1024 * 1024);
  const dest = destUri
    ? new File(destUri)
    : new File(Paths.cache, "vidora-cutout-" + randomUUID() + ".png");
  try {
    return await product.cutout(photoUri, dest.uri);
  } catch (error) {
    // The raw native error (a code such as product-no-subject) is for QA;
    // the user gets the localized one.
    diag("cut-out failed", { error });
    if (dest.exists) dest.delete();
    throw localized(error, "cutout");
  }
}

/** Only a failed separation can use the original. Storage, permission and decoding errors still surface. */
export async function filmCutout(uri: string): Promise<Cutout | null> {
  try {
    return await cutOut(uri);
  } catch (error) {
    if (error instanceof LocalizedError &&
        (error.code === "product-no-subject" || error.code === "product-cutout-failed")) return null;
    throw error;
  }
}

/** Source dimensions also bound close-ups when Vision cannot separate the product. */
export const photoPixelSize = (uri: string) =>
  new Promise<{ width: number; height: number } | null>((resolve) =>
    Image.getSize(
      uri,
      (width, height) => resolve(width > 0 && height > 0 ? { width, height } : null),
      () => resolve(null),
    ),
  );

/** Editorial films and batches have a photo-only path. Cutout-only templates still require a mask. */
export async function prepareProductPhoto(uri: string, allowOriginal: boolean) {
  const [mask, size] = await Promise.all([
    allowOriginal ? filmCutout(uri) : cutOut(uri),
    photoPixelSize(uri),
  ]);
  const cutout = mask ?? (size && { uri, ...size });
  if (!cutout) throw new LocalizedError("Fotoğraf açılamadı.", "Could not open the photo.");
  return { cutout, size, whole: !mask || isWholePhotoCutout(cutout, size) };
}

/** Only show the template on a binary that can render it. */
export function darkRevealAvailable(): boolean {
  try {
    return native?.cinematicFeatures?.()?.includes("dark-reveal") === true;
  } catch {
    return false;
  }
}

/** True when this build can separate a subject for the cover template. */
export function hasSubjectMask(): boolean {
  return typeof native?.subjectMask === "function";
}

/**
 * Separates the person or product of a photo on the phone (never uploaded) and writes the
 * mask PNG into the cache. null when nothing could be separated (the cover then uses its
 * front layout); other failures throw a localized error. `method` is "auto" except in QA.
 */
export async function makeSubjectMask(
  photoUri: string,
  method: "auto" | SubjectInfo["method"] = "auto",
): Promise<SubjectInfo | null> {
  const make = native?.subjectMask;
  if (!make)
    throw new LocalizedError(
      "Dergi kapağı için uygulamanın yeni iOS derlemesi gerekir.",
      "The magazine cover requires the latest iOS build of the app.",
    );
  // The PNG (up to 2048 px, 8-bit gray) plus Vision's working buffers.
  ensureFreeSpace(30 * 1024 * 1024);
  removeLeftoverSubjectMasks();
  const dest = new File(
    Paths.cache,
    `vidora-subject-${flipSession}-${randomUUID()}.png`,
  );
  try {
    return await make(photoUri, dest.uri, method);
  } catch (error) {
    forget(dest);
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("product-subject-none")) return null;
    diag("subject mask failed", { error });
    throw localized(error, "cutout");
  }
}

/** `info` when its mask file is still there, else a fresh mask of the photo (null when none). */
export async function ensureSubjectMask(
  photoUri: string,
  info: SubjectInfo,
): Promise<SubjectInfo | null> {
  try {
    if (new File(info.uri).exists) return info;
  } catch {
    // Treated as gone: made again below.
  }
  return makeSubjectMask(photoUri);
}

/** Deletes a mask file (the cover screen is closing). */
export function discardSubjectMask(info: SubjectInfo | null): void {
  if (info) forget(new File(info.uri));
}

/**
 * Cover moment of a product video (seconds): product fully visible, texts
 * in. Use it for the Library thumbnail and posters instead of frame 0.
 */
export function productPosterTime(spec: ProductVideoSpec): number {
  return posterTime(spec);
}

/** Render a product video into the library. */
export async function renderProductVideo(
  spec: ProductVideoSpec,
  name: string,
  onProgress: (progress: number) => void,
): Promise<Clip> {
  const product = needNative();
  if (spec.cinematic && !darkRevealAvailable())
    throw new LocalizedError(
      "Dark Reveal için uyumlu bir iOS derlemesi gerekir.",
      "Dark Reveal requires a compatible iOS build.",
    );
  const problems = specProblems(spec);
  if (problems.length > 0)
    throw new LocalizedError(
      "Şablon ayarları geçersiz: " + problems.join(", "),
      "The template settings are invalid: " + problems.join(", "),
    );
  ensureFreeSpace(renderBytes(spec));
  const target = newExportTarget();
  const subscription = product.addListener("onRenderProgress", (event) => {
    const progress = Number(event?.progress);
    if (Number.isFinite(progress))
      onProgress(Math.min(1, Math.max(0, progress)));
  });
  try {
    await product.render(spec, target.uri);
    return await registerExport(
      target,
      name,
      spec.duration,
      spec.cinematic ? { thumbAt: 4.5 } : undefined,
    );
  } catch (error) {
    discardTarget(target);
    throw localized(error);
  } finally {
    subscription.remove();
  }
}

/** Moments shown in the preview strip, as fractions of the duration. */
export const PREVIEW_MOMENTS = [0.2, 0.5, 0.9] as const;
let previewRound = 0;
/** Files written per preview round, so stale rounds can be removed. */
const previewFiles = new Map<number, File[]>();
/** The last two rounds handed to the UI; their frames may still be on screen. */
let shownRounds: number[] = [];

function forget(file: File) {
  try {
    if (file.exists) file.delete();
  } catch {
    // Only a leftover file in the cache.
  }
}

/** Remove every round's files except the newest round and the shown ones. */
function sweepPreviews() {
  for (const [round, files] of previewFiles) {
    if (round === previewRound || shownRounds.includes(round)) continue;
    files.forEach(forget);
    previewFiles.delete(round);
  }
}

/**
 * Half-resolution frames of the video at PREVIEW_MOMENTS. Returns null when
 * the build has no preview support or a newer preview request replaced this one.
 */
export async function previewFrames(
  spec: ProductVideoSpec,
): Promise<string[] | null> {
  const frame = native?.frame;
  if (!frame || specProblems(spec).length > 0) return null;
  const round = ++previewRound;
  const uris: string[] = [];
  for (const [index, moment] of PREVIEW_MOMENTS.entries()) {
    // A fresh name per round so the Image component reloads it.
    const dest = new File(Paths.cache, `vidora-preview-${index}-${round}.jpg`);
    let uri: string;
    try {
      uri = await frame(spec, spec.duration * moment, dest.uri);
    } catch (error) {
      forget(dest);
      // Replaced by a newer request or a render: nothing to show, not an error.
      if (isStalePreview(error)) {
        sweepPreviews();
        return null;
      }
      throw localized(error);
    } finally {
      // Tracked once written, so a sweep never races a file being written.
      previewFiles.set(round, [...(previewFiles.get(round) ?? []), dest]);
    }
    uris.push(uri);
    if (round !== previewRound) {
      sweepPreviews();
      return null;
    }
  }
  // Keep the previous round too: the UI may still show it if it drops this one.
  shownRounds = [...shownRounds, round].slice(-2);
  sweepPreviews();
  return uris;
}

let flipRound = 0;
/** Folder written per flipbook round, so stale rounds can be removed. */
const flipDirs = new Map<number, Directory>();
/** The last two rounds handed to the UI; their frames may still be on screen. */
let shownFlipRounds: number[] = [];
/** Per launch, so frame files from an earlier launch never collide. */
const flipSession = randomUUID().slice(0, 8);
let subjectLeftoversRemoved = false;

/** Mask PNGs (a person's photo) left by a launch that was killed on the cover screen. */
function removeLeftoverSubjectMasks() {
  if (subjectLeftoversRemoved) return;
  subjectLeftoversRemoved = true;
  try {
    for (const entry of new Directory(Paths.cache).list()) {
      if (
        entry instanceof File &&
        entry.name.startsWith("vidora-subject-") &&
        !entry.name.startsWith(`vidora-subject-${flipSession}-`)
      )
        entry.delete();
    }
  } catch {
    // Only leftover files in the cache.
  }
}
let leftoversRemoved = false;

/** Flipbook folders from earlier launches are not needed any more. */
function removeLeftoverFlipbooks() {
  if (leftoversRemoved) return;
  leftoversRemoved = true;
  try {
    for (const entry of new Directory(Paths.cache).list()) {
      if (
        entry instanceof Directory &&
        entry.name.startsWith("vidora-flip-") &&
        !entry.name.startsWith(`vidora-flip-${flipSession}-`)
      )
        entry.delete();
    }
  } catch {
    // Only leftover files in the cache.
  }
}

function sweepFlipbooks() {
  for (const [round, dir] of flipDirs) {
    if (round === flipRound || shownFlipRounds.includes(round)) continue;
    try {
      if (dir.exists) dir.delete();
    } catch {
      // Only leftover files in the cache.
    }
    flipDirs.delete(round);
  }
}

/** True when this build can draw a playing preview (batch frames). */
export function hasPlayingPreview(): boolean {
  return typeof native?.frames === "function";
}

/**
 * Small frames of the video at `times` (seconds), drawn from one prepared
 * scene, for the editor's looping preview. Builds without the batch function
 * fall back to the three still preview frames. Returns null when there is no
 * preview support or a newer request replaced this one.
 */
export async function previewFlipbook(
  spec: ProductVideoSpec,
  times: number[],
  /** Pixel width of each frame (240...1080, default 360): the display size. */
  width?: number,
): Promise<string[] | null> {
  const frames = native?.frames;
  if (!frames) return previewFrames(spec);
  if (times.length === 0 || specProblems(spec).length > 0) return null;
  removeLeftoverFlipbooks();
  const round = ++flipRound;
  // A fresh folder per round so the Image component reloads every frame.
  const dir = new Directory(Paths.cache, `vidora-flip-${flipSession}-${round}`);
  flipDirs.set(round, dir);
  let uris: string[];
  try {
    uris =
      width !== undefined && Number.isFinite(width)
        ? await frames(spec, times, dir.uri, Math.round(width))
        : await frames(spec, times, dir.uri);
  } catch (error) {
    if (round !== flipRound || isStalePreview(error)) {
      sweepFlipbooks();
      return null;
    }
    throw localized(error);
  }
  if (round !== flipRound) {
    sweepFlipbooks();
    return null;
  }
  shownFlipRounds = [...shownFlipRounds, round].slice(-2);
  sweepFlipbooks();
  return uris;
}

/** A proxy preview: a low-resolution MP4 of the real video and its poster frame. */
export type ProxyPreview = {
  uri: string;
  poster: string;
  /** Seconds (the spec's duration). */
  duration: number;
  width: number;
  height: number;
  fps: number;
  /** Wall time of the native call. */
  ms: number;
  /** ProcessInfo thermalState (0 nominal ... 3 critical). */
  thermal: number;
};

let proxyRound = 0;
/** Files (mp4 + jpg) written per proxy round, so stale rounds can be removed. */
const proxyFiles = new Map<number, File[]>();
/** The last two rounds handed to the UI; the older one may still be playing. */
let shownProxyRounds: number[] = [];
let proxyLeftoversRemoved = false;

/** Proxy files from earlier launches are not needed any more. */
function removeLeftoverProxies() {
  if (proxyLeftoversRemoved) return;
  proxyLeftoversRemoved = true;
  try {
    for (const entry of new Directory(Paths.cache).list()) {
      if (
        entry instanceof File &&
        entry.name.startsWith("vidora-proxy-") &&
        !entry.name.startsWith(`vidora-proxy-${flipSession}-`)
      )
        entry.delete();
    }
  } catch {
    // Only leftover files in the cache.
  }
}

/** Remove every round's files except the newest round and the shown ones. */
function sweepProxies() {
  for (const [round, files] of proxyFiles) {
    if (round === proxyRound || shownProxyRounds.includes(round)) continue;
    files.forEach(forget);
    proxyFiles.delete(round);
  }
}

/** True only when the native build says renders go on in the background. */
export function hasBackgroundRender(): boolean {
  const flag = native?.backgroundRender;
  return typeof flag === "function" ? flag() === true : flag === true;
}

/** True when this build can render the proxy preview (a real MP4). */
export function hasProxyPreview(): boolean {
  return typeof native?.proxy === "function";
}

/** Makes the running native preview pass stale at once; nothing on older builds. */
export function cancelPreview(): void {
  try {
    native?.cancelPreview?.();
  } catch {
    // Only an early stop.
  }
}

/**
 * The editor's preview as a real low-resolution video: the same engine that
 * draws the final file, `width` px wide at `fps`, music muxed in, with a
 * poster JPEG at `posterTime`. Returns null when the build has no proxy
 * support, the spec is invalid, or a newer request replaced this one (like
 * previewFlipbook). Other failures throw so the caller can fall back to the
 * flipbook.
 */
export async function renderProxy(
  spec: ProductVideoSpec,
  options: { width: number; fps: number; posterTime: number },
): Promise<ProxyPreview | null> {
  const proxy = native?.proxy;
  if (!proxy || specProblems(spec).length > 0) return null;
  removeLeftoverProxies();
  const round = ++proxyRound;
  // A fresh name per round so the player loads the new file.
  const dest = new File(Paths.cache, `vidora-proxy-${flipSession}-${round}.mp4`);
  const poster = new File(Paths.cache, `vidora-proxy-${flipSession}-${round}.jpg`);
  proxyFiles.set(round, [dest, poster]);
  let made: Awaited<ReturnType<typeof proxy>>;
  try {
    made = await proxy(
      spec,
      dest.uri,
      Math.round(options.width),
      Math.round(options.fps),
      options.posterTime,
    );
  } catch (error) {
    if (round !== proxyRound || isStalePreview(error)) {
      sweepProxies();
      return null;
    }
    // Not shown: its files go with the next sweep (or now).
    proxyFiles.delete(round);
    forget(dest);
    forget(poster);
    throw localized(error);
  }
  if (round !== proxyRound) {
    sweepProxies();
    return null;
  }
  shownProxyRounds = [...shownProxyRounds, round].slice(-2);
  sweepProxies();
  return { ...made, duration: spec.duration };
}

/** True when this build can save a frame of the video as an image. */
export function hasStillExport(): boolean {
  return typeof native?.still === "function";
}

/**
 * One frame of the video as a local image file; the caller saves or shares
 * it. `time` defaults to the end card, where every text is on screen. PNG
 * keeps the colours exact; JPEG (default) is smaller for marketplaces.
 * `width` asks for another pixel size of the same shape (e.g. 1200 for a
 * 1200 x 1800 image from a 2:3 spec; see `stillSize` for the limits).
 * `maxBytes` caps a JPEG's file size: it is re-encoded with lower quality
 * (down to 0.6) until it fits; the result says the size reached.
 */
export async function saveStill(
  spec: ProductVideoSpec,
  options: {
    time?: number;
    format?: "jpg" | "png";
    width?: number;
    maxBytes?: number;
  } = {},
): Promise<StillResult> {
  const still = native?.still;
  if (!still)
    throw new LocalizedError(
      "Görsel kaydetmek için uygulamanın yeni iOS derlemesi gerekir.",
      "Saving an image requires the latest iOS build of the app.",
    );
  const problems = specProblems(spec);
  if (problems.length > 0)
    throw new LocalizedError(
      "Şablon ayarları geçersiz: " + problems.join(", "),
      "The template settings are invalid: " + problems.join(", "),
    );
  const { width, maxBytes, format = "jpg" } = options;
  const size = width !== undefined ? stillSize(spec.ratio, width) : null;
  if (width !== undefined && !size)
    throw new LocalizedError(
      "Görsel boyutu desteklenmiyor (kenarlar 500–4096 piksel olmalı).",
      "That image size is not supported (sides must be 500–4096 pixels).",
    );
  const time = options.time ?? spec.duration - 0.5;
  const at = Number.isFinite(time)
    ? Math.min(spec.duration, Math.max(0, time))
    : spec.duration - 0.5;
  const cap =
    maxBytes !== undefined && Number.isFinite(maxBytes) && maxBytes > 0
      ? Math.round(maxBytes)
      : 0;
  const pixels = size
    ? size.width * size.height
    : (() => {
        const f = frameSize(spec.ratio, spec.quality);
        return f.width * f.height;
      })();
  // PNG at worst about raw RGBA, JPEG well under one byte per pixel.
  ensureFreeSpace(pixels * (format === "png" ? 4 : 1));
  const dest = new File(Paths.cache, `vidora-still-${randomUUID()}.${format}`);
  try {
    const result = await still(spec, at, dest.uri, size?.width ?? 0, cap);
    if (typeof result === "string") {
      // A build from before the size cap: only the file came back.
      const full = size ?? frameSize(spec.ratio, spec.quality);
      return {
        uri: result,
        bytes: dest.exists ? dest.size : 0,
        ...full,
        quality: format === "png" ? 1 : 0.93,
      };
    }
    return result;
  } catch (error) {
    forget(dest);
    throw localized(error, "still");
  }
}

/** `saveStill` returning only the file URI (kept for existing callers). */
export async function exportStill(
  spec: ProductVideoSpec,
  time: number = spec.duration - 0.5,
  format: "jpg" | "png" = "jpg",
  width?: number,
): Promise<string> {
  return (await saveStill(spec, { time, format, width })).uri;
}

/**
 * Size and brightness of a photo used as the scene ("Kendi fotoğrafın");
 * null on builds without it. Pass the result to `textColorsForScene`.
 */
export async function imageInfo(uri: string): Promise<ImageInfo | null> {
  const read = native?.imageInfo;
  if (!read) return null;
  try {
    return await read(uri);
  } catch (error) {
    throw localized(error);
  }
}

export function cancelProductRender(): void {
  native?.cancelRender();
}

/**
 * Why Apple Intelligence copy is (not) available: "" when it is; "device"
 * not eligible, "off" turned off in Settings, "notReady" still downloading,
 * "language" not offered in this language, "os" before iOS 26 or a build
 * without it, "error" the check itself failed.
 */
export type AiReason =
  "" | "device" | "off" | "notReady" | "language" | "os" | "error";
export type AiAvailability = { available: boolean; reason: AiReason };
const AI_REASONS: readonly AiReason[] = [
  "",
  "device",
  "off",
  "notReady",
  "language",
  "os",
  "error",
];

/** One check per language, shared by the editor and the paywall. */
const aiProbes = new Map<"tr" | "en", Promise<AiAvailability>>();

/**
 * Whether this device can write AI suggestions in `lang`, and why not.
 * Cached per language for the launch, except "notReady" and "error", which
 * are asked again next time. Builds with the native check never generate
 * text for it; older builds fall back to one short generation.
 */
export function aiAvailability(lang: "tr" | "en"): Promise<AiAvailability> {
  const cached = aiProbes.get(lang);
  if (cached) return cached;
  const probe = (async (): Promise<AiAvailability> => {
    const check = native?.copyAvailability;
    if (check) {
      try {
        const result = await check(lang);
        if (result.available) return { available: true, reason: "" };
        const reason = AI_REASONS.includes(result.reason as AiReason)
          ? (result.reason as AiReason)
          : "notReady";
        return { available: false, reason: reason || "notReady" };
      } catch (error) {
        diag("product: AI availability check failed", error);
        return { available: false, reason: "error" };
      }
    }
    if (!native?.suggestCopy) return { available: false, reason: "os" };
    const result = await aiCopyResult(
      "cosmetics",
      lang === "tr" ? "ürün" : "product",
      lang,
    );
    if (result.kind === "ok") return { available: true, reason: "" };
    return {
      available: false,
      reason: result.kind === "failed" ? "error" : "device",
    };
  })();
  aiProbes.set(lang, probe);
  void probe.then((r) => {
    const retry = r.reason === "notReady" || r.reason === "error";
    if (retry && aiProbes.get(lang) === probe) aiProbes.delete(lang);
  });
  return probe;
}

/** `aiAvailability(lang).available`, for callers that only need yes or no. */
export async function aiAvailable(lang: "tr" | "en"): Promise<boolean> {
  return (await aiAvailability(lang)).available;
}

/**
 * Forget the cached checks, e.g. when the app becomes active again or the
 * language changes.
 */
export function resetAiAvailability(): void {
  aiProbes.clear();
}

/**
 * Ad copy from Apple's on-device model: "ok" with the suggestions,
 * "unavailable" when the model cannot run here (or the build predates it),
 * "failed" when it ran but generation or parsing failed (worth a retry).
 */
export async function aiCopyResult(
  category: CategoryId,
  product: string,
  lang: "tr" | "en",
): Promise<
  | { kind: "ok"; suggestions: CopySuggestions }
  | { kind: "unavailable" }
  | { kind: "failed" }
> {
  const suggest = native?.suggestCopy;
  if (!suggest) return { kind: "unavailable" };
  const c = categoryById(category);
  let result: { available: boolean; text?: string };
  try {
    result = await suggest(lang === "tr" ? c.tr : c.en, product, lang);
  } catch (error) {
    // Model busy, guardrail or other failure.
    diag("product: AI copy failed", error);
    return { kind: "failed" };
  }
  if (!result.available) return { kind: "unavailable" };
  if (typeof result.text !== "string") return { kind: "failed" };
  const parsed = parseCopySuggestions(result.text);
  return parsed.headlines.length + parsed.ctas.length > 0
    ? { kind: "ok", suggestions: parsed }
    : { kind: "failed" };
}

/**
 * Which languages the device can write listing text in and translate it
 * into, as the native side reports it (src/listing.ts checks the shape).
 * Null on builds without it or when the check fails.
 */
export async function nativeTextAvailability(): Promise<unknown> {
  const check = native?.textAvailability;
  if (!check) return null;
  try {
    return await check();
  } catch (error) {
    diag("product: text availability check failed", error);
    return null;
  }
}

/**
 * Raw listing text from Apple's on-device model. Null when the build
 * predates it or the model / language cannot run; other failures throw.
 */
export async function nativeListingText(
  name: string,
  category: string,
  price: string,
  lang: string,
): Promise<string | null> {
  const write = native?.listingText;
  if (!write) return null;
  try {
    return await write(name, category, price, lang);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("product-listing-unavailable")) return null;
    diag("product: listing text failed", error);
    throw new LocalizedError(
      "İlan metni yazılamadı. Tekrar dene.",
      "Couldn't write the listing text. Try again.",
    );
  }
}

/**
 * The texts translated on the device (Apple's Translation framework), in
 * order. Null when the build predates it; failures throw a clear message.
 */
export async function nativeTranslateTexts(
  texts: string[],
  from: string,
  to: string,
): Promise<string[] | null> {
  const translate = native?.translateTexts;
  if (!translate) return null;
  try {
    return await translate(texts, from, to);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    diag("product: translation failed", error);
    throw new LocalizedError(
      nativeErrorTurkish(message) ?? TRANSLATE_UNAVAILABLE.tr,
      nativeErrorEnglish(message) ?? TRANSLATE_UNAVAILABLE.en,
    );
  }
}

const TRANSLATE_UNAVAILABLE = {
  tr: "Çeviri bu cihazda şu an kullanılamıyor.",
  en: "Translation isn't available on this device right now.",
};

/**
 * Puts `text` on the pasteboard. False on builds without it (the caller
 * then offers the share sheet, which has "Copy") or when it fails.
 */
export async function copyText(text: string): Promise<boolean> {
  const copy = native?.copyText;
  if (!copy) return false;
  try {
    return (await copy(text)) !== false;
  } catch (error) {
    diag("product: copy failed", error);
    return false;
  }
}

/**
 * The phone's physical RAM in bytes, for picking the render quality. Null on
 * builds without the native function (before 1.2.0) or when it fails or
 * reports something unusable.
 */
export function deviceMemoryBytes(): number | null {
  if (typeof native?.deviceMemory !== "function") return null;
  try {
    const bytes = native.deviceMemory();
    return typeof bytes === "number" && Number.isFinite(bytes) && bytes > 0
      ? bytes
      : null;
  } catch (error) {
    diag("product: device memory check failed", error);
    return null;
  }
}

/**
 * Ad copy from Apple's on-device model. Null when this device has no Apple
 * Intelligence, the build predates it, or generation failed; then the
 * offline bank is used. `aiCopyResult` tells those apart.
 */
export async function aiCopySuggestions(
  category: CategoryId,
  product: string,
  lang: "tr" | "en",
): Promise<CopySuggestions | null> {
  const result = await aiCopyResult(category, product, lang);
  return result.kind === "ok" ? result.suggestions : null;
}
