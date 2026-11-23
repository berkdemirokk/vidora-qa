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
import type { CategoryId } from "./product-catalog.ts";
import { SAMPLE_NAMES } from "./sample-product-names.ts";

export type SampleProduct = {
  id: string;
  name: { tr: string; en: string };
  price: { tr: string; en: string };
  oldPrice: { tr: string; en: string };
  category: CategoryId;
  /** The cut the product opens with (an EDITORIAL_CUTS id that works on photos alone). */
  cut: string;
  /** Pixel size and mean brightness (0...1) of its bundled cut-out PNG. */
  cutout: { width: number; height: number; brightness: number };
};

export const SAMPLE_PRODUCTS: readonly SampleProduct[] = [
  {
    id: "canta",
    name: SAMPLE_NAMES.canta,
    price: { tr: "1.249 TL", en: "$39" },
    oldPrice: { tr: "1.499 TL", en: "$49" },
    category: "fashion",
    cut: "signature",
    cutout: { width: 798, height: 574, brightness: 0.664 },
  },
  {
    id: "ayakkabi",
    name: SAMPLE_NAMES.ayakkabi,
    price: { tr: "899 TL", en: "$29" },
    oldPrice: { tr: "1.099 TL", en: "$39" },
    category: "fashion",
    cut: "pop",
    cutout: { width: 910, height: 625, brightness: 0.839 },
  },
  {
    id: "krem",
    name: SAMPLE_NAMES.krem,
    price: { tr: "349 TL", en: "$19" },
    oldPrice: { tr: "449 TL", en: "$25" },
    category: "cosmetics",
    cut: "karusel",
    cutout: { width: 766, height: 485, brightness: 0.692 },
  },
  {
    id: "kahve",
    name: SAMPLE_NAMES.kahve,
    price: { tr: "279 TL", en: "$15" },
    oldPrice: { tr: "329 TL", en: "$18" },
    category: "food",
    cut: "vitrin",
    cutout: { width: 536, height: 821, brightness: 0.825 },
  },
  {
    id: "taki",
    name: SAMPLE_NAMES.taki,
    price: { tr: "649 TL", en: "$24" },
    oldPrice: { tr: "799 TL", en: "$30" },
    category: "jewellery",
    cut: "sakin-luks",
    cutout: { width: 526, height: 450, brightness: 0.867 },
  },
  {
    id: "mum",
    name: SAMPLE_NAMES.mum,
    price: { tr: "229 TL", en: "$12" },
    oldPrice: { tr: "279 TL", en: "$15" },
    category: "home",
    cut: "detay",
    cutout: { width: 770, height: 844, brightness: 0.575 },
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
