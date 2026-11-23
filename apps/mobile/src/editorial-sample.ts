/**
 * File URIs of the editorial video's bundled sample (assets/editorial, our
 * own AI-generated shots, see docs/assets-src/SOURCES.md): "Örnekle dene" on
 * Home's Editoryal card and the QA build (EXPO_PUBLIC_QA_EDITORIAL=1) open
 * it without the network; the card's poster is drawn from it.
 */
import { Asset } from "expo-asset";
import { BACKDROPS, backdropUri } from "./backdrops";
import { QA_LOCK } from "./config";
import { diag } from "./diag";
import { lockModeOf, lockShot, expectedRect } from "./product-lock";
import { saveStill } from "./product";
import { buildMainImageSpec } from "./product-templates";
import { shotPlacement } from "./cloud-rules";
import { getSampleCutout } from "./sample-frames";
import flatlay from "../assets/editorial/flatlay.jpg";
import hand from "../assets/editorial/hand.jpg";
import macro from "../assets/editorial/macro.jpg";
import refLavanta from "../assets/editorial/ref-lavanta.jpg";
import refSpa from "../assets/editorial/ref-spa.jpg";
import vanity from "../assets/editorial/vanity.jpg";

/** Same order as EDITORIAL_SAMPLE in editorial-flow.ts. */
const AI = [refLavanta, hand, macro];
const PHOTOS = [flatlay, refSpa, vanity];

async function fileUri(module: number): Promise<string> {
  const asset = await Asset.fromModule(module).downloadAsync();
  const uri = asset.localUri ?? asset.uri;
  if (!uri) throw new Error("editorial sample has no local file");
  return uri;
}

/**
 * QA only (EXPO_PUBLIC_QA_LOCK=1): three synthetic "AI" shots made on the device, so the simulator
 * can check the paste-back without the network. A: the cut-out exactly at shotPlacement("shot-context"),
 * B: 4 % of the rect width to the right and 4 % larger (inside the search window), C: 15 % of the rect
 * width to the right (outside it). Each goes through lockShot with the unshifted placement; the log
 * line "[vidora] qa-lock A|B|C" carries the mode (expected: A locked, B locked, C ai).
 */
async function qaLockShots(fallback: string[]): Promise<string[]> {
  try {
    const { cutout } = await getSampleCutout();
    const background = await backdropUri(BACKDROPS[0].id);
    const at = shotPlacement("shot-context", 0, cutout);
    const frame = { width: 768, height: 1344 };
    const rect = expectedRect(at, cutout, frame);
    const variants = [
      { name: "A", at },
      { name: "B", at: { x: at.x + 0.04 * rect.width, y: at.y, scale: at.scale * 1.04 } },
      { name: "C", at: { x: at.x + 0.15 * rect.width, y: at.y, scale: at.scale } },
    ];
    const out: string[] = [];
    for (const v of variants) {
      const spec = buildMainImageSpec({
        product: cutout.uri,
        productSize: { width: cutout.width, height: cutout.height },
        ratio: "9:16",
        fill: 0.7,
        width: frame.width,
        at: v.at,
      });
      spec.background = { ...spec.background, image: background, imageX: 0, imageWidth: 1 };
      const still = await saveStill(spec, { time: 0, format: "jpg", width: frame.width });
      const started = Date.now();
      const result = await lockShot({ scene: still.uri, cutout, at, kind: "context" });
      diag("qa-lock " + v.name, {
        mode: result.mode,
        stored: lockModeOf(result.uri),
        score: result.score,
        ms: Date.now() - started,
      });
      out.push(result.uri);
    }
    return out;
  } catch (error) {
    diag("qa-lock failed", String(error));
    return fallback;
  }
}

let loaded: Promise<{ ai: string[]; photos: string[] }> | null = null;

/** The sample's AI shots [context, hand, macro] and seller photos. */
export function editorialSample(): Promise<{ ai: string[]; photos: string[] }> {
  loaded ??= Promise.all([
    Promise.all(AI.map(fileUri)),
    Promise.all(PHOTOS.map(fileUri)),
  ]).then(async ([ai, photos]) => ({
    ai: QA_LOCK ? await qaLockShots(ai) : ai,
    photos,
  }));
  // A failed load is tried again next time.
  loaded.catch(() => {
    loaded = null;
  });
  return loaded;
}
