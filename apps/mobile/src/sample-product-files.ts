/**
 * Files of the sample products (sample-products.ts): the photos [main, tight crop,
 * detail] and the cut-out, as local file URIs. The cut-out comes as a working copy
 * in the cache (the editor discards or sweeps it, drafts copy it like any other),
 * named like a native cut-out. Bundled assets are read straight from the app.
 */
import { Asset } from "expo-asset";
import { File, Paths } from "expo-file-system";
import { randomUUID } from "expo-crypto";
import { sampleProductById, type SampleProduct } from "./sample-products";
import type { Cutout } from "./product";
import canta1 from "../assets/samples/canta.jpg";
import canta2 from "../assets/samples/canta-2.jpg";
import canta3 from "../assets/samples/canta-3.jpg";
import cantaCut from "../assets/samples/canta-cutout.png";
import ayakkabi1 from "../assets/samples/ayakkabi.jpg";
import ayakkabi2 from "../assets/samples/ayakkabi-2.jpg";
import ayakkabi3 from "../assets/samples/ayakkabi-3.jpg";
import ayakkabiCut from "../assets/samples/ayakkabi-cutout.png";
import krem1 from "../assets/samples/krem.jpg";
import krem2 from "../assets/samples/krem-2.jpg";
import krem3 from "../assets/samples/krem-3.jpg";
import kremCut from "../assets/samples/krem-cutout.png";
import kahve1 from "../assets/samples/kahve.jpg";
import kahve2 from "../assets/samples/kahve-2.jpg";
import kahve3 from "../assets/samples/kahve-3.jpg";
import kahveCut from "../assets/samples/kahve-cutout.png";
import taki1 from "../assets/samples/taki.jpg";
import taki2 from "../assets/samples/taki-2.jpg";
import taki3 from "../assets/samples/taki-3.jpg";
import takiCut from "../assets/samples/taki-cutout.png";
import mum1 from "../assets/samples/mum.jpg";
import mum2 from "../assets/samples/mum-2.jpg";
import mum3 from "../assets/samples/mum-3.jpg";
import mumCut from "../assets/samples/mum-cutout.png";

const FILES: Record<string, { photos: number[]; cutout: number }> = {
  canta: { photos: [canta1, canta2, canta3], cutout: cantaCut },
  ayakkabi: { photos: [ayakkabi1, ayakkabi2, ayakkabi3], cutout: ayakkabiCut },
  krem: { photos: [krem1, krem2, krem3], cutout: kremCut },
  kahve: { photos: [kahve1, kahve2, kahve3], cutout: kahveCut },
  taki: { photos: [taki1, taki2, taki3], cutout: takiCut },
  mum: { photos: [mum1, mum2, mum3], cutout: mumCut },
};

async function fileUri(module: number): Promise<string> {
  const asset = await Asset.fromModule(module).downloadAsync();
  const uri = asset.localUri ?? asset.uri;
  if (!uri) throw new Error("sample product has no local file");
  return uri;
}

/** The card thumbnail (the product photo's asset module). */
export function sampleProductThumb(id: string): number | null {
  return FILES[id]?.photos[0] ?? null;
}

/** [main, tight crop, detail] photo file URIs of the product. */
export async function sampleProductPhotos(id: string): Promise<string[]> {
  const files = FILES[id];
  if (!files) throw new Error("unknown sample product " + id);
  return Promise.all(files.photos.map(fileUri));
}

/** A working copy of the product's cut-out (same shape as the native cut-out call). */
export async function sampleProductCutout(
  product: SampleProduct | string,
  /** A fixed file (the gallery's poster folder); reused when it is there. Default: a new working copy. */
  dest?: File,
): Promise<Cutout> {
  const found =
    typeof product === "string" ? sampleProductById(product) : product;
  const files = found && FILES[found.id];
  if (!found || !files) throw new Error("unknown sample product");
  const copy =
    dest ?? new File(Paths.cache, "vidora-cutout-" + randomUUID() + ".png");
  if (!(dest && copy.exists)) {
    const source = new File(await fileUri(files.cutout));
    copy.parentDirectory.create({ intermediates: true, idempotent: true });
    source.copySync(copy);
  }
  if (!copy.exists) throw new Error("sample cut-out working copy is missing");
  return {
    uri: copy.uri,
    width: found.cutout.width,
    height: found.cutout.height,
    fill: found.cutout.fill,
    x: found.cutout.x,
    y: found.cutout.y,
    quality: { sharpness: 200, brightness: found.cutout.brightness },
  };
}
