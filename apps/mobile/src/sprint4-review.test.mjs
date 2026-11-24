// Sprint 4 review fixes: hashtags, plan rows, batch cuts, sheet cancel, dressSpec.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

await import("./test-support/register.mjs");
const { hashtag, offlineCaption } = await import("./caption.ts");
const { planRows } = await import("./pro-rules.ts");
const { BATCH_CUTS, withKitFont } = await import("./batch-cuts.ts");
const { EDITORIAL_CUTS, buildEditorialSpec, cutById, cutShotScenes } = await import("./recipes/editorial.ts");
const { specProblems } = await import("./product-templates.ts");
const { SEASON_PACKS, dressSpec } = await import("./seasons.ts");

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("hashtag lowercases per language: Turkish dotless i only for tr", () => {
  assert.equal(hashtag("Interior", "en"), "#interior");
  assert.equal(hashtag("Ice Cream", "de"), "#icecream");
  assert.equal(hashtag("İpek", "tr"), "#ipek");
  assert.equal(hashtag("Interior"), "#ınterior");
  assert.ok(offlineCaption({ name: "Ice Cream", category: "food", price: "", lang: "en" }).hashtags.includes("#icecream"));
});

const P = (id, period) => ({ id, period, displayName: id, displayPrice: "1", price: 1, currencyCode: "TRY", priceLocale: null, hasTrial: false, trialDays: 0 });
test("planRows: weekly hides behind more plans unless chosen or the only one", () => {
  const all = [P("w", "week"), P("m", "month"), P("y", "year")];
  const ids = (r) => r.visible.map((p) => p.id);
  assert.deepEqual(ids(planRows(all, "y", false)), ["y", "m"]);
  assert.deepEqual(planRows(all, "y", false).hidden.map((p) => p.id), ["w"]);
  assert.deepEqual(ids(planRows(all, "y", true)), ["y", "m", "w"]);
  const chosen = planRows(all, "w", false);
  assert.ok(chosen.weeklyChosen);
  assert.deepEqual(ids(chosen), ["y", "m", "w"]);
  const only = planRows([P("w", "week")], null, false);
  assert.deepEqual(ids(only), ["w"]);
  assert.equal(only.hidden.length, 0);
});

test("batch cuts: no inset or carousel cut; each builds a valid 9:16 spec with no AI shots", () => {
  assert.ok(BATCH_CUTS.length >= 5);
  for (const c of BATCH_CUTS) {
    assert.ok(!c.inset && !c.shots.some((x) => x.layout === "carousel"), c.id);
    const spec = buildEditorialSpec(
      { ai: [null, null, null], photos: ["p.jpg"], cutouts: [], name: "Lavanta", price: "349 TL", palette: "ivory", music: null, watermark: false, quality: "1080p", ratio: "9:16" },
      c,
    );
    assert.deepEqual(specProblems(spec), [], c.id);
  }
});

test("withKitFont sets the kit's family (kitFont, and the cut's older text blocks) and changes nothing else", () => {
  const cut = cutById("signature");
  const out = withKitFont(cut, { font: "serif" });
  for (const k of ["title", "sub", "end"]) if (cut[k]) assert.equal(out[k].font, "serif", k);
  assert.equal(out.kitFont, "serif");
  const strip = (c) => JSON.stringify({ ...c, title: undefined, sub: undefined, end: undefined, kitFont: undefined });
  assert.equal(strip(out), strip(cut));
  assert.equal(withKitFont(cut, null), cut);
});

test("the cut sheet stays open when the picker is cancelled", () => {
  const src = read("../app/(tabs)/(studio)/index.tsx");
  assert.match(src, /if \(await pickEditorial\(cut\)\) setSheetCut\(null\)/);
  assert.match(src, /async \(cut: string, season\?: string\): Promise<boolean>/);
  assert.match(src, /if \(photos\.length === 0\) return false/);
});

test("dressSpec keeps the hook inside the safe top on 4:5 and 1:1", () => {
  for (const pack of SEASON_PACKS)
    for (const ratio of ["9:16", "4:5", "1:1"]) {
      const base = buildEditorialSpec(
        // reserve: the editor keeps the hook's place on the old binary's 6 texts (create.tsx).
        { ai: ["a.jpg", "b.jpg", "c.jpg"], photos: ["p.jpg"], cutouts: [], name: "Lavanta", price: "349 TL", palette: pack.palette, music: null, watermark: false, quality: "1080p", ratio, reserve: 1 },
        cutById(pack.cut),
      );
      const out = dressSpec(base, pack, "en", "Hook");
      const hook = out.texts.at(-1);
      assert.equal(hook.text, "Hook");
      assert.ok(hook.y - hook.size / 2 >= 0.04 && hook.y + hook.size / 2 <= 0.2, `${pack.id} ${ratio}`);
      assert.deepEqual(specProblems(out), [], `${pack.id} ${ratio}`);
    }
});

const ORIGINAL = EDITORIAL_CUTS.slice(0, 10).filter((c) => c.id !== "karusel");
test("the original cuts keep their old opening and closing spread", () => {
  const AI = ["ai-context.jpg", "ai-hand.jpg", "ai-macro.jpg"];
  const kind = (i) => (i === AI[0] ? "context" : i === AI[1] ? "hand" : i === AI[2] ? "macro" : "photo");
  // (the cuts' own shot lists: LOOK V2 opens and closes every video on its hook and end card)
  const specs = ORIGINAL.map((c) => ({ scenes: cutShotScenes({ ai: AI, photos: ["photo-0.jpg", "photo-1.jpg"], cutouts: [], name: "Lavanta", price: "349 TL", palette: "ivory", music: null, watermark: false, quality: "1080p" }, c) }));
  const count = (xs, v) => xs.filter((x) => x === v).length;
  const opens = specs.map((s) => kind(s.scenes[0].image)), closes = specs.map((s) => kind(s.scenes.at(-1).image));
  for (const o of new Set(opens)) assert.ok(count(opens, o) <= 3, `${o} opens ${count(opens, o)}`);
  for (const k of new Set(closes)) assert.ok(count(closes, k) <= 5, `${k} closes ${count(closes, k)}`);
});
