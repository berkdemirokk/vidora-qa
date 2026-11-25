/**
 * The sample products of "Örnek ürünler" (Home) and of the gallery posters:
 * one licensed studio photo each (assets/samples, docs/samples/products/LICENSES.md),
 * plus its cut-out and two frames derived from the same photo (a tight crop and a
 * detail), so every cut that wants 2 or 3 distinct images still has them.
 * No AI shot is bundled: the engine draws the photos only. Pure data (tests run it
 * in Node); the files are resolved by sample-product-files.ts.
 *
 * Deep link: vidora://create?sample=<id>&editorial=1&cut=<cutId> (sample=1 stays the lavender set).
 */
import { translate } from "./i18n/index.ts";
import { baseLang, LANGS, type Lang } from "./i18n/lang.ts";
import { standsUpright, type CategoryId } from "./product-catalog.ts";
import { SAMPLE_NAMES } from "./sample-product-names.ts";
import type { RawBands } from "./recipes/look.ts";

export type SampleProduct = {
  id: string;
  name: { tr: string; en: string };
  price: { tr: string; en: string };
  oldPrice: { tr: string; en: string };
  category: CategoryId;
  /** The cut the product opens with (an EDITORIAL_CUTS id that works on photos alone). */
  cut: string;
  /** Pixel size and mean brightness (0...1) of its bundled cut-out PNG. */
  cutout: {
    width: number;
    height: number;
    brightness: number;
    /** Opaque share of its box (measured on the PNG's alpha): 0.90 or more = the backdrop came with it (stage.ts cutoutTrusted). */
    fill: number;
    /** Where the subject's centre stands in the photo (fractions; template match of the cut-out on the photo): the photo-first film's camera. */
    x?: number;
    y?: number;
  };
  /** Pixel size of its main photo (assets/samples/<id>.jpg): the stage films cap their zoom by it. */
  photo: { width: number; height: number };
  /**
   * The cut-out's six raw colours (luma bands 0-5, 5-25, 40-60, 75-95, 95-100 % and the saturated
   * cluster), measured with docs/look-v2/tools/palette_bands.py: the film's palette (palFromBands).
   */
  look: RawBands;
  /** Pixel size of its tight crop (assets/samples/<id>-2.jpg), a second sharp picture for the photo-first film. */
  card?: { width: number; height: number; /** The subject's box in that crop (fractions, measured on a render): the card crop's centre and extent. */ box?: { x: number; y: number; w: number; h: number } };
};

/** Pixel size of the lavender sample's cut-out (assets/sample-product-cutout.png). */
export const LAVENDER_CUTOUT = { width: 484, height: 1224 } as const;
/** Pixel size of every bundled editorial picture (assets/editorial: seller photos and AI shots). */
export const EDITORIAL_PHOTO = { width: 768, height: 1344 } as const;

/**
 * The editorial builder's `sizes` and `independent` for a sample product's three files: the main
 * photo, and two crops of it that are no pictures of their own.
 */
export const sampleSources = (product: SampleProduct) => ({
  independent: 1,
  stands: standsUpright(product.category),
  sizes: {
    photos: [product.photo, product.card ?? null, null],
    cutout: { width: product.cutout.width, height: product.cutout.height, fill: product.cutout.fill, ...(product.cutout.x !== undefined ? { x: product.cutout.x, y: product.cutout.y } : {}) },
  },
});

/** The same six colours of the lavender sample's cut-out (assets/sample-product-cutout.png). */
export const LAVENDER_LOOK: RawBands = ["#140A07", "#33180B", "#763908", "#815A43", "#C4C1D2", "#883F00"];

export const SAMPLE_PRODUCTS: readonly SampleProduct[] = [
  {
    id: "canta",
    name: SAMPLE_NAMES.canta,
    price: { tr: "1.249 TL", en: "$39" },
    oldPrice: { tr: "1.499 TL", en: "$49" },
    category: "fashion",
    cut: "stok",
    cutout: { width: 798, height: 574, brightness: 0.664, fill: 0.83 },
    photo: { width: 1280, height: 1600 },
    look: ["#381207", "#5D230E", "#9B4F2E", "#C48262", "#D0AB97", "#C1683D"],
  },
  {
    id: "ayakkabi",
    name: SAMPLE_NAMES.ayakkabi,
    price: { tr: "899 TL", en: "$29" },
    oldPrice: { tr: "1.099 TL", en: "$39" },
    category: "fashion",
    cut: "pop",
    cutout: { width: 910, height: 625, brightness: 0.839, fill: 0.40 },
    photo: { width: 1280, height: 1600 },
    look: ["#3C0101", "#760405", "#C4090A", "#C52D25", "#E05854", "#E00D0E"],
  },
  {
    id: "krem",
    name: SAMPLE_NAMES.krem,
    price: { tr: "349 TL", en: "$19" },
    oldPrice: { tr: "449 TL", en: "$25" },
    category: "cosmetics",
    cut: "sakin-luks",
    cutout: { width: 766, height: 485, brightness: 0.692, fill: 0.67 },
    photo: { width: 1280, height: 1600 },
    look: ["#4C1B01", "#A36220", "#DE994D", "#ECD8B1", "#F3EEE0", "#F0B261"],
  },
  {
    id: "kahve",
    name: SAMPLE_NAMES.kahve,
    price: { tr: "279 TL", en: "$15" },
    oldPrice: { tr: "329 TL", en: "$18" },
    category: "food",
    cut: "kargo",
    cutout: { width: 536, height: 821, brightness: 0.825, fill: 0.78 },
    photo: { width: 1280, height: 1600 },
    look: ["#65492B", "#8B6B49", "#F0D8B1", "#F4E0BC", "#F7E8CB", "#F3DDB6"],
  },
  {
    id: "taki",
    name: SAMPLE_NAMES.taki,
    price: { tr: "649 TL", en: "$24" },
    oldPrice: { tr: "799 TL", en: "$30" },
    category: "jewellery",
    cut: "signature",
    cutout: { width: 526, height: 450, brightness: 0.867, fill: 0.64, x: 0.497, y: 0.641 },
    photo: { width: 1100, height: 1375 },
    card: { width: 720, height: 900, box: { x: 0.48, y: 0.48, w: 0.7, h: 0.47 } },
    look: ["#0D0802", "#3D301D", "#B8AB8D", "#D9CDAE", "#E4E0CE", "#D0C1A0"],
  },
  {
    id: "mum",
    name: SAMPLE_NAMES.mum,
    price: { tr: "229 TL", en: "$12" },
    oldPrice: { tr: "279 TL", en: "$15" },
    category: "home",
    cut: "detay",
    cutout: { width: 770, height: 844, brightness: 0.575, fill: 0.93, x: 0.504, y: 0.56 },
    photo: { width: 1280, height: 1600 },
    card: { width: 1024, height: 1280, box: { x: 0.5, y: 0.49, w: 0.78, h: 0.66 } },
    look: ["#425154", "#677477", "#8A9BA5", "#B4C3C9", "#C6D4D8", "#93ADB9"],
  },
];

/** The product behind a `sample` link parameter ("1" and unknown ids are none). */
export function sampleProductById(
  id: string | null | undefined,
): SampleProduct | null {
  return SAMPLE_PRODUCTS.find((p) => p.id === id) ?? null;
}

/** The product's name in `lang`: its own dictionary entry, English when one is missing. */
export const sampleProductName = (product: SampleProduct, lang: Lang): string =>
  translate(lang, product.name.tr, product.name.en);

/**
 * Its price and old price in `lang`: TL in Turkish, the app's "$" sample
 * format in every other language (as SAMPLE_COPY and the price placeholders).
 */
export const sampleProductPrices = (
  product: SampleProduct,
  lang: Lang,
): { price: string; oldPrice: string } => ({
  price: product.price[baseLang(lang)],
  oldPrice: product.oldPrice[baseLang(lang)],
});

/** True for the untouched copy of a sample product in any app language (Home's resume check). */
export const isSampleProductCopy = (headline: string, price: string): boolean =>
  SAMPLE_PRODUCTS.some((p) =>
    LANGS.some(
      (lang) =>
        headline === sampleProductName(p, lang) &&
        price === sampleProductPrices(p, lang).price,
    ),
  );
