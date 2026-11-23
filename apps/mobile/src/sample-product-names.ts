/**
 * Names of the sample products (sample-products.ts). They live here, not in
 * that file, so the i18n extractor reads them: sample-products.ts is skipped
 * (its prices are market data), while a name is shown on Home and typed into
 * the editor, so each has an entry in all five dictionaries (src/i18n/dict).
 */
export const SAMPLE_NAMES = {
  canta: { tr: "Deri Çanta", en: "Leather Tote" },
  ayakkabi: { tr: "Kırmızı Stiletto", en: "Red Stiletto" },
  krem: { tr: "Nemlendirici Krem", en: "Moisturizer" },
  kahve: { tr: "Filtre Kahve", en: "Filter Coffee" },
  taki: { tr: "Gümüş Yüzük", en: "Silver Ring" },
  mum: { tr: "Kokulu Mum", en: "Scented Candle" },
} as const;
