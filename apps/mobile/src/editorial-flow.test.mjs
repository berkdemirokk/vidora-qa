// Editorial video app flow (task 4 of docs/.superpowers editoryal): route,
// shot requests, failure note, bundled sample and the editor wiring.
// Run with: node --test apps/mobile/src/*.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  EDITORIAL_SAMPLE,
  editorialStart,
  fewShotsNote,
  mergeShots,
  shotsNote,
  shotsToRequest,
  startCutId,
} from "./editorial-flow.ts";
import { requestShots } from "./cloud-net.ts";
import { CloudError, SHOT_STYLES, cloudErrorText } from "./cloud-rules.ts";
import { buildEditorialSpec as buildRawSpec } from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import { specProblems } from "./product-templates.ts";

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");

test("editorial route: editorial=1 opens the local editor without a cloud request", () => {
  assert.deepEqual(editorialStart({ editorial: "1", photos: "[]" }, false), {
    editorial: true,
    sample: false,
  });
  // A plain new video, a gallery variant or a draft: not editorial.
  assert.equal(editorialStart({}, false).editorial, false);
  assert.equal(
    editorialStart({ variant: "indirim-1" }, false).editorial,
    false,
  );
  assert.equal(
    editorialStart({ editorial: "1", draft: "x" }, false).editorial,
    false,
    "a draft brings its own mode",
  );
  // The card's "Örnekle dene": the bundled sample, no cloud request.
  assert.deepEqual(editorialStart({ editorial: "1", sample: "1" }, false), {
    editorial: true,
    sample: true,
  });
});

test("QA flag: the sample flow opens the bundled editorial sample", () => {
  assert.equal(editorialStart({ sample: "1" }, false).editorial, false);
  assert.deepEqual(editorialStart({ sample: "1" }, true), {
    editorial: true,
    sample: true,
  });
  // A variant's sample stays that variant.
  assert.equal(
    editorialStart({ sample: "1", variant: "indirim-1" }, true).editorial,
    false,
  );
});

test("Home hero sample: the signature editorial cut; the classic editor stays behind the plain link and a card's sample", () => {
  const home = read("../app/(tabs)/(studio)/index.tsx");
  // The hero's "Örnekle dene" pushes the QA link's params (vidora://create?sample=1&editorial=1).
  assert.match(
    home,
    /const sample = \(\) => \{[^}]*params: \{ sample: "1", editorial: "1" \} \}\);\s*\};/,
  );
  assert.match(home, /onSample=\{sample\}/);
  const hero = { sample: "1", editorial: "1" };
  assert.deepEqual(editorialStart(hero, false), { editorial: true, sample: true });
  assert.equal(startCutId(hero), "signature");
  // Classic: the link without `editorial`, and a recipe card's sample.
  assert.equal(editorialStart({ sample: "1" }, false).editorial, false);
  // Look v2: the card's sheet opens its variant on the product its poster shows ("1" = the lavender set).
  assert.match(home, /params: \{ sample: product\?\.id \?\? "1", variant: variant\.id \}/);
  assert.equal(editorialStart({ sample: "canta", variant: "indirim-1" }, false).editorial, false);
  assert.equal(editorialStart({ sample: "canta" }, false).editorial, true);
  // Maestro: the first-run flow follows the hero into the editorial editor; the flows that need
  // the classic editor open it by link (alert handled as in the qa-all flows).
  const flow = (name) => read("../.maestro/" + name + ".yaml");
  assert.match(flow("qa-first-run"), /id: "sample-try"[\s\S]*id: "editorial-panel"/);
  assert.match(read("./studio/editorial-panel.tsx"), /testID="editorial-panel"/);
  assert.match(
    flow("qa-classic-sample"),
    /- openLink: "vidora:\/\/create\?sample=1"\s+- runFlow:\s+file: qa-all-alert\.yaml/,
  );
  for (const name of ["qa-flow", "qa-recipe", "store-screens"])
    assert.match(flow(name), /file: qa-classic-sample\.yaml/, name);
});

test("bundled sample: 6 files on disk, ai = lavender/hand/macro, photos = flatlay/spa/vanity", () => {
  assert.deepEqual(EDITORIAL_SAMPLE.ai, ["ref-lavanta", "hand", "macro"]);
  assert.deepEqual(EDITORIAL_SAMPLE.photos, ["flatlay", "ref-spa", "vanity"]);
  const src = read("./editorial-sample.ts");
  for (const name of [...EDITORIAL_SAMPLE.ai, ...EDITORIAL_SAMPLE.photos]) {
    assert.ok(
      fs.existsSync(
        new URL(`../assets/editorial/${name}.jpg`, import.meta.url),
      ),
      name,
    );
    assert.match(src, new RegExp(`assets/editorial/${name}\\.jpg`), name);
  }
  // The sample builds a clean editorial spec.
  const spec = buildEditorialSpec({
    ai: EDITORIAL_SAMPLE.ai.map((n) => `file:///a/${n}.jpg`),
    photos: EDITORIAL_SAMPLE.photos.map((n) => `file:///a/${n}.jpg`),
    cutouts: [null, null, null],
    name: "Lavanta Yağı",
    price: "349 TL",
    palette: "blush",
    music: null,
    watermark: false,
    quality: "720p",
  });
  assert.deepEqual(specProblems(spec), []);
});

test("shots: the 3 styles in order, 9:16, with the editor's category", async () => {
  const calls = [];
  const steps = [];
  const result = await requestShots(
    "food",
    async (fields, i) => {
      calls.push(fields);
      return `file:///cache/vidora-ai-scene-${i}.jpg`;
    },
    (i) => steps.push(i),
  );
  assert.deepEqual(SHOT_STYLES, ["shot-context", "shot-hand", "shot-macro"]);
  assert.deepEqual(calls, [
    { style: "shot-context", ratio: "9:16", category: "food" },
    { style: "shot-hand", ratio: "9:16", category: "food" },
    { style: "shot-macro", ratio: "9:16", category: "food" },
  ]);
  assert.deepEqual(steps, [0, 1, 2]);
  assert.equal(result.error, null);
  assert.deepEqual(
    result.ai,
    [0, 1, 2].map((i) => `file:///cache/vidora-ai-scene-${i}.jpg`),
  );
  // No category: the field is left out.
  const plain = [];
  await requestShots(null, async (fields) => {
    plain.push(fields);
    return "file:///x.jpg";
  });
  assert.deepEqual(plain[0], { style: "shot-context", ratio: "9:16" });
});

test("shots: a failure gives null shots, the Turkish error and the own-photos note", async () => {
  let calls = 0;
  const failed = await requestShots("cosmetics", async () => {
    calls++;
    throw new CloudError("quota-exceeded");
  });
  assert.equal(calls, 1, "stops at the first failure");
  assert.deepEqual(failed.ai, [null, null, null]);
  assert.equal(failed.error.code, "quota-exceeded");
  const tr = (a) => a,
    en = (_, b) => b;
  assert.equal(
    shotsNote(tr, failed.error.code, null, true),
    cloudErrorText("quota-exceeded").tr +
      " Videon kendi fotoğraflarınla hazırlanacak.",
  );
  assert.ok(
    shotsNote(en, "offline", null, true).endsWith(
      "Your video will be made from your own photos.",
    ),
  );
  // Some shots in use (a re-shoot): the error alone.
  assert.equal(
    shotsNote(tr, "offline", null, false),
    cloudErrorText("offline").tr,
  );
  // A non-cloud error (network stack, file write) is "failed".
  const odd = await requestShots(null, async () => {
    throw new Error("boom");
  });
  assert.equal(odd.error.code, "failed");
  // A later failure keeps the shots made before it (they used the quota).
  let n = 0;
  const partial = await requestShots(null, async () => {
    if (n++ === 1) throw new CloudError("offline");
    return "file:///shot.jpg";
  });
  assert.deepEqual(partial.ai, ["file:///shot.jpg", null, null]);
  assert.equal(partial.error.code, "offline");
});

test("shots: only the first `count` are asked for, the rest stay null", async () => {
  const styles = [];
  const steps = [];
  const two = await requestShots(
    null,
    async (fields, i) => {
      styles.push(fields.style);
      return `file:///s${i}.jpg`;
    },
    (i) => steps.push(i),
    2,
  );
  assert.deepEqual(styles, ["shot-context", "shot-hand"]);
  assert.deepEqual(steps, [0, 1]);
  assert.deepEqual(two.ai, ["file:///s0.jpg", "file:///s1.jpg", null]);
  assert.equal(two.error, null);
  const none = await requestShots(null, async () => assert.fail("no call"), undefined, 0);
  assert.deepEqual(none.ai, [null, null, null]);
});

test("trial allowance: ask for what is left today, ignore a stale count", () => {
  const now = Date.parse("2026-11-21T12:00:00Z");
  const quota = (used, limit, resetsAt = "2026-11-22T00:00:00Z") => ({
    plan: "pro",
    images: { used, limit },
    resetsAt,
  });
  assert.equal(shotsToRequest(null, now), 3, "unknown: all 3");
  assert.equal(shotsToRequest(quota(0, 4), now), 3);
  assert.equal(shotsToRequest(quota(3, 4), now), 1);
  assert.equal(shotsToRequest(quota(2, 4), now), 2);
  assert.equal(shotsToRequest(quota(4, 4), now), 0);
  assert.equal(shotsToRequest(quota(9, 4), now), 0);
  // Counted before today's reset: a new day, all 3.
  assert.equal(shotsToRequest(quota(4, 4, "2026-11-21T00:00:00Z"), now), 3);
  // No reset time in the headers: the count is used as it is.
  assert.equal(shotsToRequest(quota(3, 4, ""), now), 1);
  const tr = (a) => a;
  assert.equal(
    fewShotsNote(tr, 2),
    "Bugün 2 çekim hakkın kaldı; kalanlar kendi fotoğraflarınla tamamlanacak.",
  );
});

test("replacing the main photo drops demo crops and stale shots unless the seller explicitly keeps them", () => {
  const src = read("../app/create.tsx");
  const open = src.slice(src.indexOf("const openEditor = ("), src.indexOf("const trySample = ()"));
  assert.match(open, /setExtras\(\(list\) => list\.filter\(\(p\) => !p\.sample\)\)/);
  assert.ok(open.indexOf("setAiShots([...NO_SHOTS])") >= 0);
  assert.ok(open.indexOf("setAiShots([...NO_SHOTS])") < open.indexOf("Alert.alert("));
  assert.match(open, /if \(ask && editorial && !fromSample && previous\.some\(Boolean\)\)/);
  assert.match(open, /"Mevcut çekimleri koru".*setAiShots\(previous\)/);
  assert.match(open, /"Yalnızca fotoğraflarımı kullan".*style: "cancel"/);
  assert.match(src, /openEditor\(next, true/);
  assert.match(src, /openEditor\(sampleCutout\);/);
});

test("editorial edits can add or remove real source photos and preview the same material as the film", () => {
  const screen = read("../app/create.tsx");
  assert.match(screen, /<EditorialPanel\s+photoStrip=\{photoStrip\}/);
  assert.match(read("./studio/editorial-panel.tsx"), /\{photoStrip\}/);
  assert.match(screen, /ownCutouts = photos\.map\(\(p\) => \(p.cutout && p.cutout.uri !== wholePhotoUri/);
});

test("export-all saves the quality it rendered, not the editor's", () => {
  const src = read("../app/create.tsx");
  assert.match(src, /saveEdit\(clip\.id, \{ \.\.\.plan\.saved, quality: videoQuality \}, cutoutUri\)/);
});

test("paywall: the AI shots have their own heading and first fact in every build", () => {
  const src = read("../app/paywall.tsx");
  assert.match(src, /params\.reason === "shots"\s*\? \("shots" as const\)\s*: \("video" as const\)/);
  assert.match(src, /reason === "shots"\s*\? t\("Yapay zekâ çekimleri", "AI shots"\)/);
  assert.match(src, /"Ürünün için 3 profesyonel çekim üretilir; günlük hak Pro ile\."/);
  // The copy suggestions keep theirs.
  assert.match(src, /reason === "ai"\s*\? t\("Yapay zekâyla öneri al", "Get AI suggestions"\)/);
});

test("re-shoot replaces the old shots as a set (one setting per video); a request that made nothing keeps them", () => {
  assert.deepEqual(mergeShots([null, null, null], ["a", null, "c"]), ["a", null, "c"]);
  assert.deepEqual(mergeShots(["x", "y", "z"], [null, "b", null]), [null, "b", null]);
  assert.deepEqual(mergeShots(["x", "y", "z"], [null, null, null]), ["x", "y", "z"]);
});

test("editor wiring: editorial mode builds buildEditorialSpec and renders withBeat", () => {
  const src = read("../app/create.tsx");
  assert.match(src, /editorialStart\(params, QA_EDITORIAL\)/);
  // The spec memo takes the editorial branch first.
  const memo = src.slice(src.indexOf("const spec = useMemo("));
  const editorialAt = memo.indexOf("buildEditorialSpec(");
  assert.ok(editorialAt > 0 && editorialAt < memo.indexOf("buildRecipeSpec("));
  assert.match(memo.slice(0, editorialAt), /if \(editorial\)/);
  assert.match(memo, /ai: aiShots/);
  assert.match(memo, /watermark: !isPro/);
  // One render path: the beat is added by withBeat for editorial too.
  assert.match(src, /await withBeat\(spec\)/);
  assert.match(
    src,
    /resolveMusicPattern\(musicChoice, isRecipe \|\| editorial\)/,
  );
  // Shots: Pro first (paywall), then consent, then the cloud; the note on failure.
  assert.match(src, /showPaywall\("shots"\)/);
  assert.match(src, /generateShots\(/);
  assert.match(src, /shotsNote\(/);
  assert.match(src, /onReshoot=\{canShoot \? shoot : undefined\}/);
  assert.match(
    read("./studio/editorial-panel.tsx"),
    /testID="editorial-reshoot"/,
  );
  // Drafts keep the mode and the shots.
  assert.match(src, /editorial: true/);
  assert.match(src, /aiShots/);
});

test("Home: the Editoryal shelf comes first, picks up to 8 photos, sample opens editorial", () => {
  const home = read("../app/(tabs)/(studio)/index.tsx");
  assert.match(home, /pickProductPhotos\(8\)/);
  assert.match(home, /editorial: "1"/);
  const gallery = read("./studio/template-gallery.tsx");
  assert.ok(
    gallery.indexOf("<EditorialShelf") <
      gallery.indexOf("galleryShelves().map"),
    "first shelf",
  );
  // The card's picture (poster, loop while centred) lives in cut-loop.tsx.
  assert.match(gallery, /<CutPicture cut=\{cut\}/);
  assert.match(read("./studio/cut-loop.tsx"), /useEditorialPoster\(cut, draw\)/);
  const posters = read("./gallery-posters.ts");
  assert.match(posters, /buildEditorialSpec\(/);
  assert.match(posters, /at: posterProductForCut\(cut\) \? onePhotoPosterTime\(cut\) : cut\.poster/);
});

test("CI: qa_editorial input and the qa-editorial flow", () => {
  const yml = read("../../../.github/workflows/qa-flow.yml");
  assert.match(yml, /qa_editorial:/);
  assert.match(
    yml,
    /EXPO_PUBLIC_QA_EDITORIAL: \$\{\{ inputs\.qa_editorial \}\}/,
  );
  assert.match(yml, /- qa-editorial\.yaml/);
  const flow = read("../.maestro/qa-editorial.yaml");
  for (const id of [
    "home-create",
    "sample-try",
    "render-button",
    "save-photos",
  ])
    assert.match(flow, new RegExp(`id: "${id}"`));
  const config = read("./config.ts");
  assert.match(
    config,
    /QA_EDITORIAL = process\.env\.EXPO_PUBLIC_QA_EDITORIAL === "1"/,
  );
});

test("shot plan: one setting and mood per video, seeds per shot type and reroll, reproducible", async () => {
  const { hashSeed, planOf, shotSeed, shotFields, SETTING_COUNT, MOOD_COUNT } = await import("./cloud-rules.ts");
  const plan = { key: "photo-1", reroll: 0 };
  assert.deepEqual(planOf(plan), planOf({ ...plan }), "same input, same look");
  const p = planOf(plan);
  assert.ok(p.setting < SETTING_COUNT && p.mood < MOOD_COUNT && (p.side === 0 || p.side === 1));
  assert.equal(shotSeed(plan, "shot-context"), shotSeed({ ...plan }, "shot-context"));
  assert.notEqual(shotSeed(plan, "shot-context"), shotSeed(plan, "shot-hand"));
  assert.notEqual(shotSeed(plan, "shot-context"), shotSeed({ ...plan, reroll: 1 }, "shot-context"));
  assert.ok(Number.isInteger(hashSeed("a")) && hashSeed("a") >= 0 && hashSeed("a") <= 4294967295);
  // Settings rotate across products and rerolls.
  const seen = new Set();
  for (let i = 0; i < 40; i++) seen.add(planOf({ key: "p" + i, reroll: 0 }).setting);
  assert.equal(seen.size, SETTING_COUNT);
  // Every shot of one video carries the same setting and mood, plus ref=placed and a seed.
  const fields = SHOT_STYLES.map((s) => shotFields(s, "food", { ...plan, hero: "spa-slate" }));
  assert.equal(new Set(fields.map((f) => f.setting)).size, 1);
  assert.equal(new Set(fields.map((f) => f.mood)).size, 1);
  assert.ok(fields.every((f) => f.ref === "placed" && f.hero === "spa-slate" && /^\d+$/.test(f.seed)));
  assert.equal(new Set(fields.map((f) => f.seed)).size, 3);
  // Without a plan: the old request, byte for byte.
  assert.deepEqual(shotFields("shot-macro", "food"), { style: "shot-macro", ratio: "9:16", category: "food" });
});

test("shot placement: wide shot on a third and small, hand on the other side, wide products capped", async () => {
  const { shotPlacement } = await import("./cloud-rules.ts");
  const tall = { width: 400, height: 1000 };
  const ctx = shotPlacement("shot-context", 1, tall);
  const hand = shotPlacement("shot-hand", 1, tall);
  assert.equal(ctx.x, 0.67);
  assert.equal(shotPlacement("shot-context", 0, tall).x, 0.33);
  assert.ok(hand.x < 0.5 && Math.abs(hand.x - 0.5) >= 0.1, "off centre, opposite the wide shot");
  assert.ok(ctx.scale <= 0.3 && ctx.scale >= 0.2);
  const wide = shotPlacement("shot-context", 0, { width: 2000, height: 500 });
  assert.ok(wide.scale < ctx.scale, "a wide product shrinks to keep its width share");
});

test("macro from the seller photo only when the source has 2x the pixels, else the AI macro", async () => {
  const { macroFromPhoto } = await import("./cloud-rules.ts");
  assert.equal(macroFromPhoto(null), false);
  assert.equal(macroFromPhoto({ width: 0, height: 0 }), false);
  assert.equal(macroFromPhoto({ width: 4032, height: 3024 }), false);
  assert.equal(macroFromPhoto({ width: 6000, height: 12000 }), true);
});

test("shots: the macro is not requested when the seller photo is sharp enough (2 shots, 2 requests)", async () => {
  const styles = [];
  const r = await requestShots("food", async (f, i) => (styles.push(f.style), `file:///s${i}.jpg`), undefined, 2, { key: "k", reroll: 0 });
  assert.deepEqual(styles, ["shot-context", "shot-hand"]);
  assert.deepEqual(r.ai, ["file:///s0.jpg", "file:///s1.jpg", null]);
  const now = Date.parse("2026-11-21T12:00:00Z");
  assert.equal(shotsToRequest(null, now, 2), 2);
  assert.equal(shotsToRequest({ plan: "pro", images: { used: 11, limit: 12 }, resetsAt: "2026-11-22T00:00:00Z" }, now, 2), 1);
});

test("Sprint 2 UX: Home CTA opens editorial, text fields select on tap, 24 fps preview", async () => {
  const home = read("../app/(tabs)/(studio)/index.tsx");
  assert.match(home, /const create = \(\) => void pickEditorial\(""\);/);
  assert.doesNotMatch(home, /openEditor\(router, \{ start: \{\}, pick: true \}\)/);
  const panels = read("./studio/panels.tsx");
  assert.ok((panels.match(/selectTextOnFocus/g) ?? []).length >= 4);
  assert.ok((panels.match(/clearButtonMode="while-editing"/g) ?? []).length >= 3);
  const { FLIPBOOK_FPS, MAX_FRAMES, flipbookTimes } = await import("./studio/flipbook.ts");
  assert.equal(FLIPBOOK_FPS, 24);
  assert.equal(flipbookTimes(4, FLIPBOOK_FPS).length, 96);
  assert.equal(MAX_FRAMES, 120);
  assert.match(read("./studio/editorial-panel.tsx"), /clockLabel\(cutDuration\(cut\)\)/);
  // Home create opens the system picker: no Maestro flow may wait for the old source sheet.
  for (const f of ["store-screens", "qa-flow", "qa-extra"]) {
    assert.doesNotMatch(read("../.maestro/" + f + ".yaml"), /Galeriden seç\|Choose from library/, f);
  }
});
