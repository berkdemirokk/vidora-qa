// Run with: node --test apps/mobile/src/*.test.mjs
// Gaps closed after the completeness critic (2026-11-23): no paywall before the first preview,
// batch videos with music, name and price, the message cuts' on-video line, a cut's own photo
// minimum, the caption in the app language, the brand kit's type in the editor, the privacy footer.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { withKitFont } from "./batch-cuts.ts";
import { cutLabels } from "./cut-ux.ts";
import { DICTS, translate } from "./i18n/index.ts";
import { LANGS } from "./i18n/lang.ts";
import { setSprint4Native } from "./native-gate.ts";
import { specProblems } from "./product-templates.ts";
import {
  EDITORIAL_CUTS,
  buildEditorialSpec,
  cutById,
  cutMinPhotos,
  cutShortfall,
} from "./recipes/editorial.ts";
import { SEASON_PACKS, dressSpec } from "./seasons.ts";

// caption.ts imports without extensions: it loads through the test resolver.
await import("./test-support/register.mjs");
const { captionLangs } = await import("./caption.ts");

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
const RATIOS = ["9:16", "4:5", "1:1"];
const input = (over = {}) => ({
  ai: [null, null, null],
  photos: ["p-main.jpg", "p-tight.jpg", "p-detail.jpg"],
  cutouts: ["c.png", null, null],
  name: "Lavanta Yağı",
  price: "349 TL",
  palette: "ivory",
  music: null,
  watermark: false,
  quality: "1080p",
  ...over,
});
const words = (spec) => spec.texts.map((t) => t.text);

test("stok, kargo and neden say their message on the video, inside the old binary's 6 texts", () => {
  for (const ratio of RATIOS) {
    const stok = buildEditorialSpec(input({ ratio }), cutById("stok"));
    const line = stok.texts.find((t) => t.text === "SON ÜRÜNLER");
    assert.ok(line && line.start === 5 && line.end === 8.4, ratio);
    const kargo = buildEditorialSpec(input({ ratio }), cutById("kargo"));
    assert.ok(words(kargo).includes("KARGOYA HAZIR"), ratio);
    const neden = buildEditorialSpec(input({ ratio }), cutById("neden"));
    assert.deepEqual(
      neden.texts.filter((t) => /^[123]$/.test(t.text)).map((t) => [t.text, t.start]),
      [["1", 0], ["2", 3.6], ["3", 7.2]],
      ratio,
    );
    for (const spec of [stok, kargo, neden]) {
      assert.ok(spec.texts.length <= 6, ratio);
      assert.deepEqual(specProblems(spec), [], ratio);
    }
  }
});

test("the stok and kargo lines follow the app language (all seven)", () => {
  for (const lang of LANGS) {
    const labels = cutLabels((tr, en) => translate(lang, tr, en));
    for (const word of Object.values(labels)) assert.ok(word.trim().length > 0, lang);
    assert.ok(words(buildEditorialSpec(input({ labels }), cutById("stok"))).includes(labels.stock), lang);
    assert.ok(words(buildEditorialSpec(input({ labels }), cutById("kargo"))).includes(labels.ship), lang);
  }
  assert.equal(cutLabels((tr) => tr).stock, "SON ÜRÜNLER");
  assert.equal(cutLabels((_tr, en) => en).ship, "READY TO SHIP");
  // Two languages may share a word, but none falls back to the English one unsaid.
  for (const lang of ["de", "es", "fr", "it", "pt-BR"]) {
    assert.ok(DICTS[lang]["SON ÜRÜNLER"], lang);
    assert.ok(DICTS[lang]["KARGOYA HAZIR"], lang);
  }
});

test("the before/after caution line follows the app language (all seven), Turkish stays the cut's own", () => {
  setSprint4Native(true);
  try {
    const seen = new Set();
    for (const lang of LANGS) {
      const labels = cutLabels((tr, en) => translate(lang, tr, en));
      seen.add(labels.caution);
      for (const ratio of RATIOS) {
        const spec = buildEditorialSpec(input({ ratio, labels }), cutById("kaydirma"));
        assert.ok(words(spec).includes(labels.caution), lang + " " + ratio);
        if (lang !== "tr") assert.ok(!words(spec).some((w) => w.startsWith("Görseller")), lang + " " + ratio);
        assert.deepEqual(specProblems(spec), [], lang + " " + ratio);
      }
    }
    assert.equal(seen.size, LANGS.length, "one sentence per language, none left in English or Turkish");
    const tr = cutById("kaydirma").notes.find((n) => n.label === "caution").text;
    assert.equal(cutLabels((t) => t).caution, tr);
  } finally {
    setSprint4Native(false);
  }
});

test("a Sezon hook keeps its place: neden's numerals go whole or not at all", () => {
  const pack = SEASON_PACKS.find((p) => p.cut === "neden");
  assert.ok(pack, "a pack opens on the neden cut");
  const nums = (spec) => spec.texts.filter((t) => /^[123]$/.test(t.text)).length;
  for (const ratio of RATIOS) {
    // Old binary (6 texts), name and price: the hook stays, the count is left out whole.
    setSprint4Native(false);
    const tight = dressSpec(buildEditorialSpec(input({ ratio, reserve: 1 }), cutById("neden")), pack, "tr");
    assert.equal(nums(tight), 0, ratio);
    assert.ok(words(tight).includes(pack.hook.tr), ratio);
    assert.ok(tight.texts.length <= 6, ratio);
    // No price: room for both.
    const roomy = dressSpec(buildEditorialSpec(input({ ratio, price: "", reserve: 1 }), cutById("neden")), pack, "tr");
    assert.equal(nums(roomy), 3, ratio);
    assert.ok(words(roomy).includes(pack.hook.tr), ratio);
    // The new native build (12 texts): both, always.
    setSprint4Native(true);
    try {
      const wide = dressSpec(buildEditorialSpec(input({ ratio, reserve: 1 }), cutById("neden")), pack, "tr");
      assert.equal(nums(wide), 3, ratio);
      assert.ok(words(wide).includes(pack.hook.tr), ratio);
    } finally {
      setSprint4Native(false);
    }
  }
  assert.match(read("../app/create.tsx"), /\.\.\.\(pack \? \{ reserve: 1 \} : \{\}\),/);
});

test("a Sezon hook keeps its place on doruk too: the flash letters leave the reserved place free", () => {
  const pack = SEASON_PACKS[0];
  for (const ratio of RATIOS) {
    setSprint4Native(false);
    const full = buildEditorialSpec(input({ ratio }), cutById("doruk"));
    assert.equal(full.texts.length, 6, ratio); // without a reserve the letters fill the old binary's cap
    const tight = dressSpec(buildEditorialSpec(input({ ratio, reserve: 1 }), cutById("doruk")), pack, "tr");
    assert.ok(words(tight).includes(pack.hook.tr), ratio);
    assert.ok(tight.texts.length <= 6, ratio);
    assert.deepEqual(specProblems(tight), [], ratio);
  }
});

test("cutMinPhotos is the photo count below which a cut falls back with no AI shot", () => {
  setSprint4Native(true);
  try {
    for (const cut of EDITORIAL_CUTS) {
      const min = cutMinPhotos(cut);
      const photos = (n) => Array.from({ length: n }, (_, i) => `p${i}.jpg`);
      const short = (n) => cutShortfall(cut, { photos: photos(n), ai: [null, null, null] });
      assert.ok(min >= 1 && min <= 3, cut.id);
      if (!cut.inset) assert.equal(short(min), null, cut.id);
      if (min > 1) assert.deepEqual(short(min - 1), { need: "images", count: min }, cut.id);
    }
  } finally {
    setSprint4Native(false);
  }
  assert.equal(cutMinPhotos(cutById("signature")), 1);
  assert.equal(cutMinPhotos(cutById("karusel")), 3);
  assert.equal(cutMinPhotos(cutById("vitrin")), 3);
  assert.equal(cutMinPhotos(cutById("kaydirma")), 2);
  const sheet = read("./studio/cut-sheet.tsx");
  assert.match(sheet, /t\(`\$\{min\}-8 fotoğraf`, `\$\{min\}-8 photos`\)/);
  assert.match(sheet, /shown\.inset && \(/);
  assert.equal(translate("de", "3-8 fotoğraf", "3-8 photos"), "3-8 Fotos");
  const home = read("../app/(tabs)/(studio)/index.tsx");
  assert.match(home, /!shotsFill\.current && photosMissing\(cutMinPhotos\(cutById\(cut\)\), photos\.length\) > 0/);
});

test("withKitFont leaves a handwritten text alone", () => {
  for (const cut of EDITORIAL_CUTS) {
    const out = withKitFont(cut, { font: "impact" });
    for (const k of ["title", "sub", "end"])
      if (cut[k]) assert.equal(out[k].font, cut[k].font === "script" ? "script" : "impact", cut.id + " " + k);
  }
  assert.ok(EDITORIAL_CUTS.some((c) => c.title?.font === "script"), "a cut with a handwritten title exists");
  const create = read("../app/create.tsx");
  assert.match(create, /withKitFont\(cutById\(cutId\), fontStyle \? \{ font: fontStyle \} : null\)/);
});

test("the caption opens in the app language; Turkish is the other one", () => {
  assert.deepEqual(captionLangs("tr"), ["tr"]);
  assert.deepEqual(captionLangs("en"), ["en", "tr"]);
  assert.deepEqual(captionLangs("de"), ["de", "tr"]);
  // Intended change: es/fr/it/pt-BR have their own offline bank now and open on their own language.
  for (const app of ["es", "fr", "it", "pt-BR"]) assert.deepEqual(captionLangs(app), [app, "tr"], app);
  assert.deepEqual(captionLangs("ja"), ["en", "tr"]);
  const sheet = read("./studio/caption-sheet.tsx");
  assert.match(sheet, /loadRef\.current\(captionLangs\(appLang\)\[0\]\)/);
  // Intended change: the chip rule needs no model check; every language has an offline bank.
  assert.doesNotMatch(sheet, /write\.includes\("de"\)/);
  assert.match(sheet, /captionLangs\(appLang\)/);
  assert.doesNotMatch(sheet, /loadRef\.current\("tr"\)/);
  // A Library or batch video reaches it too, without copying the draft's files.
  const video = read("../app/video.tsx");
  assert.match(video, /testID="video-caption"/);
  assert.match(video, /editCopy\(target\.id\)/);
  assert.match(video, /<CaptionSheet/);
});

test("no paywall before the first preview: without Pro the shots are the panel's own button", () => {
  const src = read("../app/create.tsx");
  const effect = src.slice(src.indexOf("const shotsAsked = useRef(false);"), src.indexOf("const shortSaid = useRef(false);"));
  const gate = effect.indexOf("if (!isPro) return;");
  assert.ok(gate > 0 && gate < effect.indexOf("shootLatest.current();"));
  assert.ok(effect.indexOf("shotsAsked.current = true;") < gate, "asked once, also without Pro");
  assert.match(effect, /\[startMode\.shots, editorial, cutout, busy, proLoading, isPro\]/);
  // The progress line counts the shots asked for, not always 3.
  assert.match(src, /const shotsLabel = \(n: number, total: number\) =>/);
  assert.match(src, /setBusy\(shotsLabel\(i \+ 1, count\)\)/);
  assert.doesNotMatch(src, /\/3…/);
  const panel = read("./studio/editorial-panel.tsx");
  assert.match(panel, /made\s*\? t\("Yeniden çek", "Shoot again"\)\s*: t\("Yapay zekâ çekimi ekle", "Add AI shots"\)/);
  assert.match(panel, /badge=\{reshootBadge\}/);
  // No empty shot boxes: the row and each thumb exist only for a made shot.
  assert.match(panel, /\{made && \(\s*<View testID="editorial-shots"/);
  assert.match(panel, /if \(!uri\) return null;/);
  assert.match(src, /reshootBadge=\{!isPro && !proLoading \? "PRO" : undefined\}/);
});

test("the Sezon pack lives in the draft state and comes back on restore", () => {
  const src = read("../app/create.tsx");
  assert.match(src, /const \[seasonId, setSeasonId\] = useState/);
  assert.match(src, /setSeasonId\(seasonById\(state\.season\)\?\.id \?\? null\);/);
  assert.match(src, /\.\.\.\(seasonId \? \{ season: seasonId \} : \{\}\),/);
});

test("batch: music, the message labels and each photo's own name and price reach the video", () => {
  const batch = read("../app/batch.tsx");
  assert.match(batch, /musicFile\(pattern, cutUsed\.bpm, cutDuration\(cutUsed\), musicOptionsForCut\(cutUsed\)\)\.catch\(\(\) => null\)/);
  assert.match(batch, /music: beat \? \{ uri: beat, volume: 0\.8 \} : null,/);
  assert.doesNotMatch(batch, /music: null,\s*watermark/);
  assert.match(batch, /labels: cutLabels\(t\),/);
  assert.match(batch, /\{ name: \(item\.name \?\? ""\)\.trim\(\), price: \(item\.price \?\? ""\)\.trim\(\) \}/);
  assert.match(batch, /testID=\{"batch-name-" \+ \(index \+ 1\)\}/);
  assert.match(batch, /testID=\{"batch-price-" \+ \(index \+ 1\)\}/);
});

test("Home's hero for a new user is the signature cut's loop, not the price flyer", () => {
  const home = read("../app/(tabs)/(studio)/index.tsx");
  const media = home.slice(home.indexOf("function PosterMedia("), home.indexOf("function PosterDiag("));
  assert.match(media, /<CutPicture cut=\{SIGNATURE\} playing=\{playing\} \/>/);
  assert.match(media, /source=\{sampleProduct\}/, "the bundled photo is still the first paint");
  assert.doesNotMatch(media, /useTemplatePoster/);
  // It shares the three loop places: off under a sheet or another screen.
  assert.match(home, /playing=\{heroVisible && focused && !sheetCut && !chooser\}/);
  assert.match(home, /t\(`\$\{seconds\} sn`, `\$\{seconds\} s`\)/);
});

test("Settings: with the cloud the privacy footer names the upload, in all seven languages", () => {
  const settings = read("../app/(tabs)/(settings)/settings.tsx");
  assert.match(settings, /const shownPrivacyText = cloudAvailable\(\)\s*\? privacyText\.replace\(/);
  assert.match(settings, /footer=\{shownPrivacyText\}/);
  const quoted = (needle) => new RegExp(`"([^"\\n]*${needle}[^"\\n]*)"`).exec(settings)?.[1];
  const base = [quoted("Ürün fotoğrafların, ayırma sonuçların"), quoted("Your product photos, cut-outs")];
  const find = ["yalnızca bu cihazda işlenir ve saklanır.", "are processed and stored only on this device."];
  const next = [quoted("bu cihazda işlenir ve saklanır. AI Sahne"), quoted("are processed and stored on this device. If you use")];
  const account = ["Vidora hesap açtırmaz ve seni takip etmez.", "Vidora has no account and does not track you."];
  assert.ok(base[0] && base[1] && next[0] && next[1]);
  for (const lang of LANGS) {
    const tr = (pair) => translate(lang, pair[0], pair[1]);
    const before = tr(base);
    assert.ok(before.includes(tr(find)), `${lang}: the sentence to replace is in the paragraph`);
    const after = before.replace(tr(find), tr(next));
    assert.ok(after.includes(tr(next)), lang);
    assert.ok(!after.includes(tr(find)), lang);
    // The accounts sentence is still there for its own replacement, and nothing else moved.
    assert.ok(after.includes(tr(account)), lang);
    assert.equal(after.replace(tr(next), tr(find)), before, lang);
  }
});
