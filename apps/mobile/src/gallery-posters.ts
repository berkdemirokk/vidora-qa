/**
 * Posters of the gallery's recipe variants: one still per variant, drawn
 * once on the phone with the bundled sample (photo + its cut-out) and the
 * sample copy, then kept in the cache:
 *
 *   Library/Caches/vidora-gallery/<variantId>-<rev>.jpg
 *
 * The Editoryal cards' posters ("editorial-<rev>.jpg" for the signature cut,
 * "editorial-<cutId>-<rev>.jpg" for the others) are drawn the same way from
 * the editorial video's bundled sample (editorial-sample.ts).
 *
 * `rev` holds the app version, the native build number, GALLERY_REVISION and
 * the copy language. Posters are drawn POSTER_WIDTH pixels wide with the
 * native batch call (`frames`, one time); builds without it use `frame`
 * (540 px). Both write JPEG, hence .jpg. Drawing goes through the renderer
 * queue the editor preview shares, at "idle" priority (Home's hero poster and
 * the editor go first), one frame at a time. Older posters are removed by
 * `pruneGalleryPosters`, called once after the gallery mounts. Screens use
 * `useGalleryPoster`, which returns a file URI, or null while it is drawn,
 * when it failed, or before the screen asks for it (`enabled`).
 */
import { useContext, useEffect, useState } from "react";
import { Directory, File, Paths } from "expo-file-system";
import { Asset } from "expo-asset";
import Constants from "expo-constants";
import { requireOptionalNativeModule } from "expo";
import sampleProduct from "../assets/sample-product.jpg";
import { translate } from "./i18n/index";
import { baseLang, type Lang } from "./i18n/lang";
import { specProblems, type ProductVideoSpec } from "./product-templates";
import { buildRecipeSpec } from "./recipes/build";
import {
  buildEditorialSpec,
  cutDuration,
  EDITORIAL_CUTS,
  type EditorialCut,
} from "./recipes/editorial";
import { sampleProductById, sampleProductName, type SampleProduct } from "./sample-products";
import { sampleProductCutout, sampleProductPhotos } from "./sample-product-files";
import { LOOP_WIDTH, cutLabels, loopTimes } from "./cut-ux";
import { editorialSample } from "./editorial-sample";
import type { RecipeVariant } from "./recipes";
import { tonedPosterTime } from "./gallery";
import { isStaleError, nativePreviewQueue } from "./native-queue";
import { diag } from "./diag";
import { SAMPLE_COPY, getSampleCutout } from "./sample-frames";
import { Language } from "./ui";

type NativeFrames = {
  frame?: (
    spec: ProductVideoSpec,
    time: number,
    dest: string,
  ) => Promise<string>;
  frames?: (
    spec: ProductVideoSpec,
    times: number[],
    destDir: string,
    width?: number,
  ) => Promise<string[]>;
};
const native = requireOptionalNativeModule<NativeFrames>("KareviaProduct");

/** Bump when the gallery posters change (moments, copy, recipes). */
// 4: the shelves show the sample products round-robin (posterProduct).
// 6: recipe-variant posters back on the lavender set (their Örnekle dene opens it).
// 7: krem photo relabelled (no MOCKUP), cleaner krem/ayakkabı/takı cut-outs.
// 8: stok, kargo and neden carry their message (notes).
// 9: the cut posters and loops follow the app language (name, labels, caution line).
//    Also the krem jar without a wordmark.
const GALLERY_REVISION = 9;
/** Pixel width of a poster: cards are 132 pt wide (about 400 px at 3x). */
const POSTER_WIDTH = 360;
/**
 * The native build number: a new build (renderer change) draws posters
 * again even when the app version stays. eas.json uses appVersionSource
 * "remote" with autoIncrement, so app.json's ios.buildNumber ("1") never
 * changes; the binary's own CFBundleVersion (Constants.platform.ios) is the
 * real one. expo-application is not installed. An OTA that changes recipes
 * still bumps GALLERY_REVISION (same binary, same build number).
 */
const buildNumber =
  Constants.platform?.ios?.buildNumber ??
  Constants.expoConfig?.ios?.buildNumber ??
  "0";
const VERSION =
  `${Constants.expoConfig?.version ?? "0"}b${buildNumber}r${GALLERY_REVISION}`.replace(
    /[^a-zA-Z0-9.]/g,
    "_",
  );
const revOf = (lang: Lang) => `${VERSION}${lang}`;

/** Attempts per poster when a render made the frame call stale. */
const TRIES = 3;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The poster folder; nothing is created or deleted here (safe in render). */
const galleryDir = () => new Directory(Paths.cache, "vidora-gallery");

let pruned = false;
/**
 * Remove posters of an older app version, build or revision (and leftover
 * drawing folders). Once per session, from an effect after the gallery
 * mounts, never during render.
 */
export function pruneGalleryPosters(): void {
  if (pruned) return;
  pruned = true;
  try {
    const dir = galleryDir();
    if (!dir.exists) return;
    for (const entry of dir.list())
      if (!entry.name.includes(`-${VERSION}`))
        entry.delete();
  } catch {
    // Cache trouble only means posters are drawn again later.
  }
}

/** `id` is a variant id, or an Editoryal card's (editorialPosterId). */
function posterFile(id: string, lang: Lang): File {
  const rev = revOf(lang);
  return new File(galleryDir(), `${id}-${rev}.jpg`);
}

/**
 * One frame at `time`, POSTER_WIDTH wide, written to `dest`: the batch call
 * draws into a scratch folder, its file is moved into place. Builds without
 * it fall back to the single-frame call.
 */
async function drawPoster(
  spec: ProductVideoSpec,
  time: number,
  dest: File,
): Promise<string> {
  const frames = native?.frames;
  if (!frames) {
    const frame = native?.frame;
    if (!frame) throw new Error("no native renderer");
    return frame(spec, time, dest.uri);
  }
  const scratch = new Directory(galleryDir(), "draw-" + dest.name);
  try {
    const [drawn] = await frames(spec, [time], scratch.uri, POSTER_WIDTH);
    if (!drawn) throw new Error("no frame drawn");
    const file = new File(drawn);
    if (dest.exists) dest.delete();
    file.moveSync(dest);
    return dest.uri;
  } finally {
    try {
      if (scratch.exists) scratch.delete();
    } catch {
      // A leftover folder goes with the next prune.
    }
  }
}

const pending = new Map<string, Promise<string | null>>();

/** The poster already on disk, without drawing; null when there is none. */
function cachedGalleryPoster(id: string, lang: Lang): string | null {
  try {
    const file = posterFile(id, lang);
    // Read from disk each time: "delete all data" may have removed it.
    if (file.exists) return file.uri;
  } catch {
    // Treat as not cached.
  }
  return null;
}

/** A file URI for the bundled sample photo (the photo-mode scenes). */
async function samplePhoto(): Promise<string> {
  const asset = await Asset.fromModule(sampleProduct).downloadAsync();
  const uri = asset.localUri ?? asset.uri;
  if (!uri) throw new Error("sample photo has no local file");
  return uri;
}

/**
 * Draw (or reuse) poster `id`: `make` builds the spec and the moment; null
 * when it cannot be drawn.
 */
function drawnPoster(
  id: string,
  lang: Lang,
  make: () => Promise<{ spec: ProductVideoSpec; at: number }>,
): Promise<string | null> {
  const cached = cachedGalleryPoster(id, lang);
  if (cached) return Promise.resolve(cached);
  const dest = posterFile(id, lang);
  const running = pending.get(dest.uri);
  if (running) return running;
  const job = (async () => {
    if (!native?.frames && !native?.frame) return null;
    const dir = galleryDir();
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const { spec, at } = await make();
    const problems = specProblems(spec);
    if (problems.length > 0) throw new Error("spec: " + problems.join(", "));
    for (let attempt = 1; ; attempt++) {
      try {
        const uri = await nativePreviewQueue.enqueue(
          () => drawPoster(spec, at, dest),
          "idle",
        );
        return uri;
      } catch (error) {
        if (!isStaleError(error) || attempt >= TRIES) throw error;
        await wait(500 * attempt);
      }
    }
  })()
    .catch((error: unknown) => {
      diag("gallery poster failed", {
        variant: id,
        reason: error instanceof Error ? error.message : String(error),
      });
      return null;
    })
    .finally(() => pending.delete(dest.uri));
  pending.set(dest.uri, job);
  return job;
}


/**
 * The sample product an Editoryal cut's poster shows: the shelf goes round the lavender set (null)
 * and the six sample products, so neighbouring cards show different categories.
 * Cuts with an inset card need AI shots, which only the lavender set bundles.
 */
const POSTER_ROUND: readonly (string | null)[] = [
  null, "canta", "ayakkabi", "krem", "kahve", "taki", "mum",
];
function roundRobin(index: number): SampleProduct | null {
  const id = POSTER_ROUND[Math.max(0, index) % POSTER_ROUND.length];
  return id ? sampleProductById(id) : null;
}
export function posterProductForCut(cut: EditorialCut): SampleProduct | null {
  if (cut.inset) return null;
  return roundRobin(
    EDITORIAL_CUTS.filter((c) => !c.inset).findIndex((c) => c.id === cut.id),
  );
}

/** The product's photos and its cut-out (a file in the poster folder, made once per version). */
async function makeMaterial(product: SampleProduct) {
  const [photos, cutout] = await Promise.all([
    sampleProductPhotos(product.id),
    sampleProductCutout(
      product,
      new File(galleryDir(), `cutout-${product.id}-${VERSION}.png`),
    ),
  ]);
  return { photos, cutout };
}
// One copy per product at a time: its posters and loops run together, and a second copy onto the same file throws.
const materials = new Map<string, ReturnType<typeof makeMaterial>>();
function productMaterial(product: SampleProduct) {
  let made = materials.get(product.id);
  if (!made) {
    made = makeMaterial(product);
    materials.set(product.id, made);
    made.catch(() => materials.delete(product.id));
  }
  return made;
}

/** Draw (or reuse) a variant's poster; null when it cannot be drawn. */
export function galleryPoster(
  variant: RecipeVariant,
  lang: "tr" | "en",
): Promise<string | null> {
  return drawnPoster(variant.id, lang, async () => {
    // The lavender set: the card's Örnekle dene opens sample=1, so the poster shows the same product.
    const [sampleCutout, photo] = await Promise.all([
      getSampleCutout(),
      samplePhoto(),
    ]);
    const cutout = sampleCutout.cutout;
    const copy = SAMPLE_COPY[lang];
    const spec = buildRecipeSpec(variant.recipe, {
      photos: [photo],
      cutouts: [cutout.uri],
      name: copy.headline,
      price: copy.price,
      oldPrice: copy.oldPrice,
      badge: copy.badge,
      cta: copy.cta,
      palette: variant.palette,
      ratio: "9:16",
      quality: "720p",
    });
    // A toned scene, so each variant shows its own palette.
    return { spec, at: tonedPosterTime(variant.recipe, spec) };
  });
}

/** The signature cut keeps its first poster file name ("editorial"). */
const editorialPosterId = (cut: EditorialCut) =>
  cut.id === "signature" ? "editorial" : "editorial-" + cut.id;

/** The cut on the bundled sample (the poster and the loop draw the same spec). */
async function editorialSampleSpec(
  cut: EditorialCut,
  appLang: Lang,
): Promise<ProductVideoSpec> {
  // The name and the labels follow the app language, as the tile and the editor do;
  // prices and the lavender copy exist in Turkish and English only.
  const labels = cutLabels((tr, en) => translate(appLang, tr, en));
  const lang = baseLang(appLang);
  const product = posterProductForCut(cut);
  if (product) {
    // One licensed photo plus the two frames derived from it; no AI shots.
    const { photos, cutout } = await productMaterial(product);
    return buildEditorialSpec(
      {
        ai: [null, null, null],
        photos,
        cutouts: photos.map((_, i) => (i === 0 ? cutout.uri : null)),
        name: sampleProductName(product, appLang),
        price: product.price[lang],
        oldPrice: product.oldPrice[lang],
        palette: "blush",
        music: null,
        watermark: false,
        quality: "720p",
        labels,
      },
      cut,
    );
  }
  const [sample, { cutout }] = await Promise.all([editorialSample(), getSampleCutout()]);
  const copy = SAMPLE_COPY[lang];
  return buildEditorialSpec(
    {
      ai: sample.ai,
      photos: sample.photos,
      cutouts: sample.photos.map((_, i) => (i === 0 ? cutout.uri : null)),
      name: copy.headline,
      price: copy.price,
      palette: "blush",
      music: null,
      watermark: false,
      quality: "720p",
      labels,
    },
    cut,
  );
}

/** Draw (or reuse) an Editoryal card's poster from the bundled sample, at the cut's own moment. */
function editorialPoster(
  cut: EditorialCut,
  lang: Lang,
): Promise<string | null> {
  return drawnPoster(editorialPosterId(cut), lang, async () => ({
    spec: await editorialSampleSpec(cut, lang),
    at: cut.poster,
  }));
}

const loopJobs = new Map<string, Promise<string[] | null>>();
/** Loops whose render failed this session (key = cut id + language). */
const loopFailed = new Set<string>();

const loopDir = (cut: EditorialCut, lang: Lang) =>
  new Directory(galleryDir(), `loop-${cut.id}-${revOf(lang)}`);

/** The loop already on disk (frame URIs in order), or null. */
function cachedCutLoop(cut: EditorialCut, lang: Lang): string[] | null {
  try {
    const dir = loopDir(cut, lang);
    const done = new File(dir, "done.json");
    if (!done.exists) return null;
    const files = (JSON.parse(done.textSync()) as string[]).map(
      (name) => new File(dir, name),
    );
    return files.length > 0 && files.every((f) => f.exists)
      ? files.map((f) => f.uri)
      : null;
  } catch {
    return null;
  }
}

/**
 * Draw (or reuse) a short muted loop of an Editoryal cut from the bundled
 * sample: LOOP_SECONDS of frames around the cut's poster moment, drawn once
 * on the phone and kept in the cache next to the posters (folder
 * "loop-<cutId>-<rev>", complete only once "done.json" lists its frames).
 * Null when it cannot be drawn (no native batch call, or a failed render).
 */
export function cutLoopFrames(
  cut: EditorialCut,
  lang: Lang,
): Promise<string[] | null> {
  const cached = cachedCutLoop(cut, lang);
  if (cached) return Promise.resolve(cached);
  const key = cut.id + "|" + lang;
  // A failed render is not retried on every play toggle in the same session.
  if (loopFailed.has(key)) return Promise.resolve(null);
  const running = loopJobs.get(key);
  if (running) return running;
  const job = (async () => {
    const frames = native?.frames;
    if (!frames) return null;
    const dir = loopDir(cut, lang);
    // A half-drawn folder from an earlier run goes first.
    if (dir.exists) dir.delete();
    dir.create({ intermediates: true, idempotent: true });
    const spec = await editorialSampleSpec(cut, lang);
    const problems = specProblems(spec);
    if (problems.length > 0) throw new Error("spec: " + problems.join(", "));
    const times = loopTimes(cut.poster, cutDuration(cut));
    const drawn = await nativePreviewQueue.enqueue(
      () => frames(spec, times, dir.uri, LOOP_WIDTH),
      "idle",
    );
    if (drawn.length === 0) throw new Error("no frames drawn");
    const done = new File(dir, "done.json");
    if (!done.exists) done.create();
    done.writeSync(JSON.stringify(drawn.map((uri) => new File(uri).name)));
    return drawn;
  })()
    .catch((error: unknown) => {
      loopFailed.add(key);
      diag("cut loop failed", {
        cut: cut.id,
        reason: error instanceof Error ? error.message : String(error),
      });
      return null;
    })
    .finally(() => loopJobs.delete(key));
  loopJobs.set(key, job);
  return job;
}

/** A poster URI for `id` that follows `draw` (see useGalleryPoster). */
function usePoster<L extends Lang>(
  id: string,
  enabled: boolean,
  draw: (lang: L) => Promise<string | null>,
  /** The app language to the poster's own: the recipe variants' copy exists in Turkish and English only. */
  langOf: (app: Lang) => L,
): string | null {
  const { lang: appLang } = useContext(Language);
  const lang = langOf(appLang);
  const key = `${id}|${lang}`;
  const [state, setState] = useState(() => ({
    key,
    uri: cachedGalleryPoster(id, lang),
  }));
  useEffect(() => {
    const cached = cachedGalleryPoster(id, lang);
    if (cached || !enabled) {
      setState((now) =>
        now.key === key && now.uri === cached ? now : { key, uri: cached },
      );
      return;
    }
    let live = true;
    void draw(lang).then((uri) => {
      if (live) setState({ key, uri });
    });
    return () => {
      live = false;
    };
    // `draw` is fixed per id (a constant list of variants and cuts).
  }, [key, enabled]);
  return state.key === key ? state.uri : null;
}

/**
 * The poster URI of a variant, or null while it is drawn (or when it could
 * not be). Nothing is drawn until `enabled` is true; a cached poster shows
 * at once either way. Depends only on the variant id, the language and
 * `enabled`, so it never re-runs on an unrelated render.
 */
export function useGalleryPoster(
  variant: RecipeVariant,
  enabled: boolean,
): string | null {
  return usePoster(variant.id, enabled, (lang) => galleryPoster(variant, lang), baseLang);
}

/** An Editoryal card's poster (same rules as useGalleryPoster). */
export function useEditorialPoster(
  cut: EditorialCut,
  enabled: boolean,
): string | null {
  return usePoster(
    editorialPosterId(cut),
    enabled,
    (lang) => editorialPoster(cut, lang),
    (app) => app,
  );
}
