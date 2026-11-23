// Instagram caption: offline bank per category, mapping from a listing.
import assert from "node:assert/strict";
import test from "node:test";

await import("./test-support/register.mjs");
const { offlineCaption, captionFromListing, captionText, captionLangFor, hashtag, writeCaption, MIN_TAGS, MAX_TAGS } =
  await import("./caption.ts");
const { BANK, CAPTION_LANGS, MAX_CAPTION_CHARS } = await import("./caption-bank.ts");
const CATS = ["cosmetics", "jewellery", "fashion", "home", "food", "electronics"];
const input = (category, lang, over = {}) => ({ name: "Lavanta Yağı", category, price: "349 TL", lang, ...over });

test("offline bank: every category, both languages, hook + body + 3-5 hashtags", () => {
  for (const category of CATS)
    for (const lang of ["tr", "en", "de", "es", "fr", "it", "pt-BR"]) {
      const c = offlineCaption(input(category, lang));
      assert.ok(c.hook.length > 5 && !c.hook.includes("{"), `${category} ${lang} hook`);
      assert.ok(c.body.includes("Lavanta Yağı") || c.body.length > 20);
      assert.ok(c.body.includes("349 TL"));
      assert.ok(c.hashtags.length >= MIN_TAGS && c.hashtags.length <= MAX_TAGS);
      assert.ok(c.hashtags.every((t) => /^#[\p{L}\p{N}]+$/u.test(t)));
      assert.deepEqual(c, offlineCaption(input(category, lang)), "stable");
    }
  assert.ok(offlineCaption(input("food", "tr")).body.includes("Fiyat:"));
  assert.ok(offlineCaption(input("food", "en")).body.includes("Price:"));
  assert.equal(offlineCaption(input("food", "tr", { price: "" })).body.includes("Fiyat"), false);
  assert.ok(offlineCaption(input("food", "tr", { name: "" })).hashtags.length >= MIN_TAGS);
});

test("hashtag keeps Turkish letters and drops the rest", () => {
  assert.equal(hashtag("Lavanta Yağı"), "#lavantayağı");
  assert.equal(hashtag("İpek"), "#ipek");
  assert.equal(hashtag("  !! "), null);
});

test("caption from a listing: title -> hook, description -> body, keywords -> tags, padded to 3", () => {
  const listing = {
    title: "Doğal lavanta yağı 50 ml",
    description: "Cam şişede soğuk sıkım. Rahatlatıcı koku. Üçüncü cümle çok uzun olsun diye eklendi ve devam ediyor.".repeat(1),
    bullets: [],
    keywords: ["lavanta", "doğal yağ"],
  };
  const c = captionFromListing(listing, input("cosmetics", "tr"));
  assert.equal(c.hook, "Doğal lavanta yağı 50 ml");
  assert.ok(c.body.startsWith("Cam şişede soğuk sıkım."));
  assert.deepEqual(c.hashtags.slice(0, 2), ["#lavanta", "#doğalyağ"]);
  assert.ok(c.hashtags.length >= MIN_TAGS && c.hashtags.length <= MAX_TAGS);
  assert.equal(captionFromListing({ ...listing, title: "" }, input("home", "tr")), null);
  const many = captionFromListing({ ...listing, keywords: ["a1", "b2", "c3", "d4", "e5", "f6", "g7"] }, input("home", "tr"));
  assert.equal(many.hashtags.length, MAX_TAGS);
});

test("captionText and language choice", () => {
  const c = offlineCaption(input("home", "en"));
  assert.equal(captionText(c), `${c.hook}\n\n${c.body}\n\n${c.hashtags.join(" ")}`);
  assert.deepEqual(["tr", "en", "de", "es", "fr", "it", "pt-BR", "ja"].map(captionLangFor), ["tr", "en", "de", "es", "fr", "it", "pt-BR", "en"]);
});

test("without Apple Intelligence the caption comes from the offline bank", async () => {
  const c = await writeCaption(input("fashion", "tr"), { write: [], translate: [] });
  assert.equal(c.source, "offline");
  const n = await writeCaption(input("fashion", "tr"), null);
  assert.equal(n.source, "offline");
  // Model offered but the native module is missing (node): still offline, never throws.
  const m = await writeCaption(input("fashion", "tr"), { write: ["tr"], translate: [] });
  assert.equal(m.source, "offline");
});

test("every language's bank mirrors English: categories, counts, placeholders, limit", () => {
  const slots = (arr) => arr.map((x) => x.includes("{name}"));
  for (const category of CATS) {
    const en = BANK[category].en;
    for (const lang of CAPTION_LANGS) {
      const b = BANK[category][lang];
      assert.ok(b, `${category} ${lang}`);
      assert.equal(b.hooks.length, en.hooks.length, `${category} ${lang} hooks`);
      assert.equal(b.bodies.length, en.bodies.length, `${category} ${lang} bodies`);
      assert.equal(b.tags.length, en.tags.length, `${category} ${lang} tags`);
      assert.deepEqual(slots(b.hooks), slots(en.hooks), `${category} ${lang} hook slots`);
      assert.deepEqual(slots(b.bodies), slots(en.bodies), `${category} ${lang} body slots`);
      for (const t of [...b.hooks, ...b.bodies]) assert.equal(/\{(?!name\})[^}]*\}/.test(t), false, t);
      // Long name, price and the longest pick: still far below the platform limit.
      const long = "x".repeat(80);
      const c = offlineCaption({ name: long, category, price: "9".repeat(40), lang });
      assert.ok(captionText(c).length <= MAX_CAPTION_CHARS, `${category} ${lang} length`);
    }
  }
  assert.deepEqual(Object.keys(BANK).sort(), [...CATS].sort());
  // French: a no-break space before : in the price line.
  assert.ok(offlineCaption(input("food", "fr")).body.includes("Prix : 349 TL"));
});
