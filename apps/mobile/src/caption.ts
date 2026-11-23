/**
 * Instagram caption: one hook line, a short body and 3 to 5 hashtags.
 * Written on the phone by the Foundation Models listing path (src/listing.ts:
 * the listing's title becomes the hook, its description the body, its keywords
 * the hashtags). Phones without Apple Intelligence get a ready text from the
 * offline bank below, one per product category, in the seven app languages.
 * The listing prompt is reused: a dedicated caption prompt would need its own native function.
 */
import { type CategoryId } from "./product-catalog";
import { BANK, CAPTION_LANGS, MAX_CAPTION_CHARS, type CaptionLang } from "./caption-bank";
export { MAX_CAPTION_CHARS, type CaptionLang };
import {
  writeListing,
  type ListingAvailability,
  type ListingText,
  type WriteLang,
} from "./listing";

export type Caption = { hook: string; body: string; hashtags: string[] };
export const MIN_TAGS = 3;
export const MAX_TAGS = 5;

/** The full text to paste: hook, body, then the hashtags. */
export function captionText(c: Caption): string {
  return [c.hook, c.body, c.hashtags.join(" ")].filter(Boolean).join("\n\n");
}

/** "Lavanta Yağı" -> "#lavantayağı"; null when nothing is left or it is too long. */
export function hashtag(word: string, lang: CaptionLang = "tr"): string | null {
  const tag = word
    .toLocaleLowerCase(lang === "tr" ? "tr" : "en")
    .replace(/[^\p{L}\p{N}]/gu, "");
  return tag && tag.length <= 30 ? "#" + tag : null;
}

/** Unique hashtags from words (a phrase becomes one tag), at most MAX_TAGS. */
function tags(words: readonly string[], lang: CaptionLang): string[] {
  const out: string[] = [];
  for (const w of words) {
    const t = hashtag(w, lang);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

const ONE_LINE = (s: string, max: number) => {
  const text = s.replace(/\s+/g, " ").trim();
  return text.length <= max ? text : text.slice(0, max).replace(/\s\S*$/, "").trim();
};

/** The first sentences of `text` up to `max` characters. */
function sentences(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const parts = flat.match(/[^.!?]+[.!?]+/g) ?? [flat];
  let out = "";
  for (const p of parts) {
    if ((out + p).length > max && out) break;
    out += p;
  }
  return ONE_LINE(out || flat, max);
}

const THIS_PRODUCT: Record<CaptionLang, string> = {
  tr: "Bu ürün",
  en: "This product",
  de: "Dieses Produkt",
  es: "Este producto",
  fr: "Ce produit",
  it: "Questo prodotto",
  "pt-BR": "Este produto",
};
// French puts a no-break space before the colon.
const PRICE_LABEL: Record<CaptionLang, string> = {
  tr: "Fiyat:",
  en: "Price:",
  de: "Preis:",
  es: "Precio:",
  fr: "Prix :",
  it: "Prezzo:",
  "pt-BR": "Preço:",
};

/** A stable number for a name, so the same product gets the same pick. */
function pick(name: string, n: number): number {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 9973;
  return h % n;
}

/**
 * The offline caption for a product: a hook and a body from the category bank
 * (the same product always gets the same pick), the price line when there is
 * one, the name as a hashtag and the category's tags (3 to 5 in all).
 */
export function offlineCaption(input: {
  name: string;
  category: CategoryId;
  price: string;
  lang: CaptionLang;
}): Caption {
  const bank = BANK[input.category][input.lang];
  const name = ONE_LINE(input.name, 60) || THIS_PRODUCT[input.lang];
  const fill = (s: string) => s.replace(/\{name\}/g, name);
  const price = ONE_LINE(input.price, 30);
  const body =
    fill(bank.bodies[pick(input.name, bank.bodies.length)]) +
    (price ? ` ${PRICE_LABEL[input.lang]} ${price}.` : "");
  return {
    hook: fill(bank.hooks[pick(input.name + "!", bank.hooks.length)]),
    body,
    hashtags: tags([input.name, ...bank.tags], input.lang).slice(0, MAX_TAGS),
  };
}

/**
 * A caption from a listing the model wrote: the title is the hook, the first
 * sentences of the description the body, the keywords the hashtags. Short of
 * 3 tags, the offline bank's fill them up. Null when the listing has no title.
 */
export function captionFromListing(
  listing: ListingText,
  input: { name: string; category: CategoryId; price: string; lang: CaptionLang },
): Caption | null {
  const hook = ONE_LINE(listing.title, 90);
  if (!hook) return null;
  const body = sentences(listing.description || listing.bullets.join(". "), 240);
  let hashtags = tags(listing.keywords, input.lang);
  if (hashtags.length < MIN_TAGS)
    hashtags = [
      ...hashtags,
      ...offlineCaption(input).hashtags.filter((t) => !hashtags.includes(t)),
    ].slice(0, MAX_TAGS);
  return { hook, body, hashtags };
}

/** The language the caption is written in for the app language: its own when the bank has it, else English. */
export function captionLangFor(app: string): CaptionLang {
  return CAPTION_LANGS.find((l) => l === app) ?? "en";
}

/** The sheet's languages: the app's own first (the caption opens in it), Turkish as the other one. */
export function captionLangs(app: string): CaptionLang[] {
  const own = captionLangFor(app);
  return own === "tr" ? ["tr"] : [own, "tr"];
}

/**
 * The caption in `lang`: written on the device when the model offers that
 * language, otherwise (or when it fails) from the offline bank. `source` says
 * which one it was. Only tr/en/de have the model; the rest always use the bank.
 */
export async function writeCaption(
  input: { name: string; category: CategoryId; price: string; lang: CaptionLang },
  availability: ListingAvailability | null,
): Promise<Caption & { source: "device" | "offline" }> {
  const lang = input.lang as WriteLang;
  if (availability?.write.includes(lang)) {
    try {
      const listing = await writeListing({ ...input, lang });
      const caption = listing ? captionFromListing(listing, input) : null;
      if (caption) return { ...caption, source: "device" };
    } catch {
      // The offline text below is the fallback.
    }
  }
  return { ...offlineCaption(input), source: "offline" };
}
