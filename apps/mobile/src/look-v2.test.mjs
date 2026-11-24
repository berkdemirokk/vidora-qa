// LOOK V2, work package A (docs/look-v2/LOOK-V2.md section 18): the shared colour, type, price,
// ladder and end-card system of the editorial cuts (recipes/look.ts, recipes/end-card.ts).
import assert from "node:assert/strict";
import test from "node:test";
import { setSprint4Native } from "./native-gate.ts";
import { luminance, ratioLayout } from "./recipes/build.ts";
import { EDITORIAL_CUTS, buildEditorialSpec as buildRawSpec, cutById, cutDuration, cutShortfall, cutWindows } from "./recipes/editorial.ts";
import { whole } from "./test-support/look-v2.mjs";

// The layout as the builder means it: an end half a frame before a scene start is that start (test-support whole).
const buildEditorialSpec = (...args) => whole(buildRawSpec(...args));
import {
  CUT_LOOK,
  boxOf,
  carries,
  contrast,
  cutLook,
  discountPct,
  endAt,
  fitDisplay,
  fitPrice,
  groundFor,
  palFromBands,
  palFromPalette,
  parsePrice,
  pillOn,
  withAccent,
} from "./recipes/look.ts";
import { PALETTES, specProblems, textLines } from "./product-templates.ts";
import { LAVENDER_LOOK, SAMPLE_PRODUCTS } from "./sample-products.ts";
import { isStage, ladderOf } from "./test-support/look-v2.mjs";

const RATIOS = ["9:16", "4:5", "1:1"];
const CTA = "Hemen sipariş ver";
const canta = SAMPLE_PRODUCTS.find((p) => p.id === "canta");
/** Lavender: three seller photos and three AI shots (the best case). Canta: one photo and its two derived frames. */
const MATERIAL = {
  lavender: {
    ai: ["ai-context.jpg", "ai-hand.jpg", "ai-macro.jpg"],
    photos: ["flatlay.jpg", "spa.jpg", "vanity.jpg"],
    cutouts: ["lavender-cutout.png", null, null],
    name: "Lavanta Yağı",
    price: "349 TL",
    oldPrice: "449 TL",
    look: LAVENDER_LOOK,
  },
  canta: {
    ai: [null, null, null],
    photos: ["canta.jpg", "canta-2.jpg", "canta-3.jpg"],
    cutouts: ["canta-cutout.png", null, null],
    name: canta.name.tr,
    price: canta.price.tr,
    oldPrice: canta.oldPrice.tr,
    look: canta.look,
  },
};
const build = (product, cut, over = {}) =>
  buildEditorialSpec(
    { ...MATERIAL[product], palette: "blush", music: null, watermark: false, quality: "720p", cta: CTA, lang: "tr", ...over },
    cut,
  );
/** Runs `fn(spec, tag, { cut, product, ratio, s4 })` over every cut x product x shape x binary. */
function matrix(fn, over = {}) {
  for (const s4 of [false, true]) {
    setSprint4Native(s4);
    try {
      for (const cut of EDITORIAL_CUTS)
        for (const product of Object.keys(MATERIAL))
          for (const ratio of RATIOS) {
            const spec = build(product, cut, { ratio, ...over });
            fn(spec, `${cut.id} ${product} ${ratio} s4=${s4}`, { cut, product, ratio, s4 });
          }
    } finally {
      setSprint4Native(false);
    }
  }
}
/** The cut the builder really drew (too little material, or a cut that needs the next build: the signature cut). */
const drawn = (cut, s4, product = "lavender") =>
  (cut.needs === "sprint4" && !s4) || cutShortfall(cut, MATERIAL[product]) ? cutById("signature") : cut;
const strobe = (t) => t.end - t.start <= 0.1;

// MARK: Colour (3)

/** LOOK-V2 3.1, computed there from the unrounded bands; the app works from their #RRGGBB (as Swift will return them). */
const TABLE = {
  canta: ["#290D05", "#58220E", "#9B4F2E", "#C48262", "#F3EBE7", "#73341B", "#E55C19", "#290D05"],
  ayakkabi: ["#290505", "#5C0A0B", "#C4090A", "#EFB1B1", "#F3E7E7", "#850A0A", "#E00D0E", "#FFFFFF"],
  krem: ["#291105", "#553311", "#DE994D", "#F8E8D1", "#FBFAF6", "#8C5C29", "#F0B261", "#291105"],
  kahve: ["#20170E", "#433423", "#F0D8B1", "#F7EAD4", "#F9F7F3", "#88765C", "#F0C275", "#20170E"],
  taki: ["#0D0802", "#3D301D", "#B8AB8D", "#F5EBD2", "#F7F6F0", "#6E614A", "#F0CA75", "#0D0802"],
  mum: ["#14191A", "#2F3537", "#8A9BA5", "#CCD0D1", "#EEF2F3", "#535E63", "#EEF2F3", "#14191A"],
};
const TOKENS = ["ink", "deep", "mid", "light", "cream", "tone", "accent", "onAccent"];
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

test("palFromBands: the six sample rows of LOOK-V2 3.1 (pinned; within 2 / 255 of the table, which was computed from unrounded bands)", () => {
  const rows = Object.fromEntries(SAMPLE_PRODUCTS.map((p) => [p.id, TOKENS.map((k) => palFromBands(p.look)[k])]));
  assert.deepEqual(rows, {
    canta: ["#290D05", "#59210D", "#9B4F2E", "#C48262", "#F3EBE7", "#73341A", "#E55C19", "#290D05"],
    ayakkabi: ["#290505", "#5C0A0B", "#C4090A", "#EFB1B1", "#F3E7E7", "#850A0B", "#E00D0E", "#FFFFFF"],
    krem: ["#291105", "#553311", "#DE994D", "#F8E8D1", "#FBFAF6", "#8C5C29", "#F0B261", "#291105"],
    kahve: ["#20170E", "#433323", "#F0D8B1", "#F7EAD3", "#F9F7F3", "#88755C", "#F0C475", "#20170E"],
    taki: ["#0D0802", "#3D301D", "#B8AB8D", "#F5EBD2", "#F7F6F0", "#6E614A", "#F0C975", "#0D0802"],
    mum: ["#14191A", "#2F3537", "#8A9BA5", "#CCD0D1", "#EEF2F3", "#545E63", "#EEF2F3", "#14191A"],
  });
  for (const [id, row] of Object.entries(rows))
    row.forEach((hex, i) =>
      rgb(hex).forEach((v, ch) => assert.ok(Math.abs(v - rgb(TABLE[id][i])[ch]) <= 2, `${id} ${TOKENS[i]} ${hex} vs ${TABLE[id][i]}`)),
    );
  // The lavender bottle, measured with the same tool.
  assert.deepEqual(TOKENS.map((k) => palFromBands(LAVENDER_LOOK)[k]), ["#140A07", "#33180B", "#763908", "#B18368", "#EDECF1", "#4E250A", "#E66A00", "#140A07"]);
});

test("grounds: the product never stands on its own colour, type and accent keep their contrast (3.2)", () => {
  const pals = [
    ...SAMPLE_PRODUCTS.map((p) => [p.id, palFromBands(p.look)]),
    ["lavender", palFromBands(LAVENDER_LOOK)],
    ...PALETTES.map((p) => ["palette " + p.id, palFromPalette(p.id)]),
    ["kit accent", palFromPalette("blush", "#0A84FF")],
  ];
  for (const [id, pal] of pals) {
    for (const role of ["light", "light2", "dark", "darkest", "accent"]) {
      const g = groundFor(role, pal);
      assert.match(g, /^#[0-9A-F]{6}$/, `${id} ${role}`);
      // Rule 1: 1.6:1 or more against the product's own colour (a picked palette has no product colour).
      if (pal.own) assert.ok(contrast(g, pal.mid) >= 1.6, `${id} ${role} ${g} on mid ${pal.mid}`);
      // Rule 5: a price pill never dissolves into its ground.
      const pill = pillOn(g, pal.accent, pal.onAccent, pal);
      assert.ok(contrast(pill.fill, g) >= 1.3, `${id} ${role} pill`);
      assert.ok(contrast(pill.color, pill.fill) >= 4.5, `${id} ${role} pill text`);
    }
    assert.ok(contrast(pal.cream, pal.deep) >= 7 && contrast(pal.cream, pal.ink) >= 7, `${id} cream on dark`);
    assert.ok(contrast(pal.onAccent, pal.accent) >= 4.5, `${id} onAccent`);
    // Rule 3: a role can step aside for its neighbour.
    assert.notEqual(groundFor("dark", pal, groundFor("dark", pal)), groundFor("dark", pal), id);
  }
  // The coffee bag is cream itself: no cream, no light under it.
  const kahve = palFromBands(SAMPLE_PRODUCTS.find((p) => p.id === "kahve").look);
  assert.deepEqual([carries(kahve.cream, kahve), carries(kahve.light, kahve)], [false, false]);
  assert.deepEqual([groundFor("light", kahve), groundFor("light2", kahve)], [kahve.tone, kahve.tone]);
  // A brand accent replaces the palette's; the type on it is recomputed.
  const kit = withAccent(palFromBands(canta.look), "#0a84ff");
  assert.equal(kit.accent, "#0A84FF");
  assert.ok(contrast(kit.onAccent, kit.accent) >= 4.5 || kit.onAccent === "#290D05");
});

// MARK: Price and time (7.1, 8.1)

test("parsePrice and discountPct (7.1)", () => {
  assert.deepEqual(
    ["1.249 TL", "1.499,90 TL", "349", "$1,249.50", "$39", "199 / 249 / 299", "Fiyat sor", ""].map(parsePrice),
    [1249, 1499.9, 349, 1249.5, 39, null, null, null],
  );
  assert.equal(discountPct("1.249 TL", "1.499 TL"), 17);
  assert.equal(discountPct("349 TL", "449 TL"), 22);
  assert.equal(discountPct("$39", "$49"), 20);
  // Shown from 5 to 90 %, only when the old price is the higher one and both are numbers.
  for (const [now, old] of [["449 TL", "349 TL"], ["349 TL", "349 TL"], ["348 TL", "349 TL"], ["1 TL", "999 TL"], ["349 TL", ""], ["Fiyat sor", "449 TL"], ["199 / 249", "449 TL"]])
    assert.equal(discountPct(now, old), null, `${now} / ${old}`);
});

test("endAt: the table of LOOK-V2 8.1 for all 18 cuts; the end card is 2.5-3.0 s long", () => {
  const table = {
    signature: 10, kutu: 8.5, fiyat: 7.875, ritim: 9, doruk: 10.125, stok: 7.2, "sakin-luks": 10.2, kanit: 7.5, kargo: 8.5,
    detay: 10.5, pop: 7, yorum: 8.4, lookbook: 7.5, renk: 7.5, kaydirma: 7.5, karusel: 7.5, neden: 9.6, vitrin: 7.5,
  };
  assert.deepEqual(Object.fromEntries(EDITORIAL_CUTS.map((c) => [c.id, endAt(c)])), Object.fromEntries(EDITORIAL_CUTS.map((c) => [c.id, table[c.id]])));
  for (const cut of EDITORIAL_CUTS) {
    const len = cutDuration(cut) - endAt(cut), half = 30 / cut.bpm;
    assert.ok(len >= 2.5 - 1e-9 && len <= 3 + 1e-9, `${cut.id} ${len}`);
    assert.ok(Math.abs(endAt(cut) / half - Math.round(endAt(cut) / half)) < 1e-3, `${cut.id} on its half-beat grid`);
    // Every cut has its look: one of three families.
    assert.ok(["retail", "quiet", "social"].includes(CUT_LOOK[cut.id].family), cut.id);
  }
  assert.deepEqual(
    ["retail", "quiet", "social"].map((f) => EDITORIAL_CUTS.filter((c) => cutLook(c.id).family === f).length),
    [6, 5, 7],
  );
});

test("fitDisplay never breaks a word and keeps two lines; fitPrice keeps one line inside 0.84 W", () => {
  for (const [name, font, tracking, plate] of [
    ["NEMLENDİRİCİ KREM", "impact", -0.04, false],
    ["NEMLENDİRİCİ KREM", "poster", 0, false],
    ["Kırmızı Stiletto", "modern", 0, true],
    ["Kırmızı Stiletto", "elegant", 0, false],
    ["Nemlendirici Krem", "script", 0, true],
  ]) {
    const size = fitDisplay(name, 0.2, 0.085, font, tracking, plate);
    const t = { text: name, start: 0, end: 1, y: 0.5, size, weight: "heavy", color: "#000000", fill: plate ? "#111111" : "", animation: "cut", font, tracking };
    assert.ok(textLines(t) <= 2, `${name} ${font}`);
    // No word wider than a line (a wider one would break inside).
    const longest = Math.max(...name.split(" ").map((w) => boxOf({ ...t, text: w, fill: "" }, ratioLayout("9:16")).w));
    assert.ok(longest <= (plate ? Math.min(0.78, 0.86 - 1.4 * size) : 0.84) + 1e-9, `${name} ${font} ${size}`);
    assert.ok(size >= 0.085, `${name} ${font} ${size}`);
  }
  for (const [price, font, tracking, pill] of [["899 TL", "impact", -0.04, true], ["1.249 TL", "impact", -0.04, true], ["349 TL", "modern", 0, false], ["899 TL", "poster", 0, false]]) {
    const size = fitPrice(price, font, tracking, pill);
    const b = boxOf({ text: price, start: 0, end: 1, y: 0.5, size, weight: "heavy", color: "#000000", fill: pill ? "#111111" : "", animation: "pop", font, tracking }, ratioLayout("9:16"));
    assert.ok(size >= 0.12 && size <= 0.2 && b.lines === 1, `${price} ${size}`);
    assert.ok(b.w <= 0.84 + 1e-9 && b.w >= 0.6, `${price} ${font} box ${b.w.toFixed(3)} W`);
  }
});

// MARK: The built videos

test("every cut x {lavender, one-photo sample} x shape x binary: valid; first frame a poster; nothing thin, tiny or a lockup", () => {
  matrix((spec, tag, { product, s4 }) => {
    assert.deepEqual(specProblems(spec), [], tag);
    assert.deepEqual(spec.scenes[0].transition, { kind: "cut", duration: 0 }, tag);
    const name = spec.texts[0];
    // Frame 0: the name at display size with `cut`.
    assert.ok(name.start === 0 && name.animation === "cut", `${tag} name on frame 0`);
    assert.ok(name.size >= 0.085 * ratioLayout(spec.ratio).text - 1e-9, `${tag} display size ${name.size}`);
    assert.ok(MATERIAL[product].name.toLocaleUpperCase("tr").includes(name.text.toLocaleUpperCase("tr")), tag);
    for (const t of spec.texts) {
      assert.equal(t.lockup, undefined, `${tag} ${t.text}`);
      assert.equal(t.weight, "heavy", `${tag} ${t.text}`);
      assert.ok(t.size >= 0.04, `${tag} ${t.text} ${t.size}`);
      assert.notEqual(t.font ?? "system", "system", `${tag} ${t.text}`);
      // Numbers never in Playfair or Cormorant (old-style figures) or script.
      if (/\d/.test(t.text)) assert.ok(["impact", "modern", "poster"].includes(t.font), `${tag} ${t.text} in ${t.font}`);
      if (!s4) {
        assert.equal(t.rotation, undefined, `${tag} ${t.text} rotation on the old binary`);
        assert.equal(t.fitWidth, undefined, `${tag} ${t.text} fitWidth on the old binary`);
        if (!strobe(t)) assert.ok(t.size <= 0.2, `${tag} ${t.text} size on the old binary`);
      }
    }
    // The cut-out stands on its grounds with a contact shadow; the grade lifts no blacks over them.
    assert.deepEqual([spec.shadow, spec.shadowStyle, spec.grade.fade], [true, "contact", 0], tag);
    // At least the price scene and the end card are stage scenes.
    assert.ok(spec.scenes.filter(isStage).length >= 2, tag);
  });
});

test("ladder: 6 texts on the old binary, 12 on the next, a place kept free with reserve; the hero price is the peak", () => {
  for (const reserve of [0, 1])
    matrix(
      (spec, tag, { cut, product, s4 }) => {
        tag += ` reserve ${reserve}`;
        assert.ok(spec.texts.length <= (s4 ? 12 : 6) - reserve, `${tag}: ${spec.texts.length} texts`);
        const used = drawn(cut, s4, product), m = MATERIAL[product];
        const l = ladderOf(spec, used, m);
        const d = spec.duration;
        // The hero: 0.60 W or wider, landing between 30 % and 56 %, in a number face.
        assert.ok(l.hero, `${tag} hero`);
        const box = boxOf(l.hero, ratioLayout(spec.ratio));
        // (0.60 W in 9:16; the short feed shapes, whose type band is lower, keep at least half the width)
        assert.ok(box.w >= (spec.ratio === "9:16" ? 0.6 : 0.5) && box.lines === 1, `${tag} hero ${box.w.toFixed(3)} W`);
        assert.ok(l.hero.start >= 0.3 * d - 1e-6 && l.hero.start <= 0.565 * d, `${tag} hero at ${l.hero.start}`);
        // Some price is on screen before 45 % (the hero, or a chip before it).
        // (a cut whose price scene comes late, 13, shows the price before it as a chip, the sixth text:
        // with a place taken away on the old binary there is none. No caller reserves a place any more: 14.)
        if (!(reserve && !s4 && l.hero.start >= 0.45 * d))
          assert.ok(spec.texts.some((t) => t.text === m.price && t.start < 0.45 * d), `${tag} price before 45 %`);
        // From the hero to the last frame a price is on screen on the next build (hero, chip, end card).
        if (s4) {
          const shown = spec.texts.filter((t) => t.text === m.price).sort((a, b) => a.start - b.start);
          let until = l.hero.start;
          for (const t of shown) if (t.start <= until + 0.5) until = Math.max(until, t.end);
          assert.equal(until, d, `${tag} price to the end`);
          // The old price and the saving join the offer.
          assert.ok(l.old.length >= 1, `${tag} old price`);
          // (the saving sticker needs room beside or under the hero: always in 9:16, in the feed shapes when it fits)
          if (spec.ratio === "9:16") assert.ok(spec.texts.some((t) => /%\d|\d ?%/.test(t.text)), `${tag} saving`);
        }
      },
      reserve ? { reserve } : {},
    );
});

test("contrast: every text reads on its fill or on the ground of every stage scene in its window; no pill dissolves into a ground", () => {
  matrix((spec, tag) => {
    spec.scenes.forEach((scene, i) => {
      if (!isStage(scene)) return;
      const end = spec.scenes[i + 1]?.start ?? spec.duration;
      const bg = scene.background;
      // A split ground has two colours; the pool's glow is lighter than its top.
      const grounds = [...new Set(bg.split ? [bg.top, bg.bottom] : [bg.top])];
      for (const t of spec.texts) {
        if (strobe(t) || t.end <= scene.start + 0.05 || t.start >= end - 0.05) continue;
        const at = `${tag} "${t.text}" on scene ${scene.start}`;
        if (t.fill) {
          assert.ok(contrast(t.color, t.fill) >= 4.5, `${at}: ${t.color} on its fill ${t.fill}`);
          for (const g of grounds) assert.ok(contrast(t.fill, g) >= 1.3, `${at}: pill ${t.fill} on ${g}`);
        } else
          for (const g of grounds) {
            assert.ok(contrast(t.color, g) >= 4.5, `${at}: ${t.color} on ${g}`);
            // Plain type above label size is light on a dark ground (the renderer's drop shadow, 5.3).
            if (t.size > 0.07) assert.ok(luminance(t.color) > luminance(g), `${at}: dark type on a light ground`);
          }
      }
    });
    // Over a picture every text is a pill or a plate.
    spec.scenes.forEach((scene, i) => {
      if (scene.mode === "cutout") return;
      const end = spec.scenes[i + 1]?.start ?? spec.duration;
      for (const t of spec.texts)
        if (!strobe(t) && t.start < end - 0.05 && t.end > scene.start + 0.05) assert.ok(t.fill, `${tag} "${t.text}" plain over a ${scene.mode} scene`);
    });
  });
});

test("end card: name, price and call line to the last frame, built by +0.6 s, the call pill above 0.78", () => {
  matrix((spec, tag, { cut, product, s4 }) => {
    const used = drawn(cut, s4, product), m = MATERIAL[product], e0 = cutWindows(used).end;
    const end = spec.texts.filter((t) => t.start >= e0 - 1e-6);
    const find = (s) => end.find((t) => t.text.toLocaleUpperCase("tr") === s.toLocaleUpperCase("tr") && !t.strike);
    const [name, price, cta] = [m.name, m.price, CTA].map(find);
    assert.ok(name && price && cta, `${tag} name, price, call line`);
    for (const t of end) assert.equal(t.end, spec.duration, `${tag} ${t.text}`);
    assert.equal(Math.max(...end.map((t) => t.start)), Math.round((e0 + 0.4) * 10000) / 10000, `${tag} last entrance`);
    const card = spec.scenes.at(-1);
    assert.ok(isStage(card) && Math.abs(card.start - e0) < 1e-6, tag);
    assert.ok((card.keys.at(-1).t > 0.6 ? card.keys.at(-2) : card.keys.at(-1)).t <= 0.6, `${tag} last product key`);
    const layout = ratioLayout(spec.ratio);
    const bottom = cta.y + boxOf(cta, layout).h / 2;
    assert.ok(bottom <= (layout.box ? 0.92 : 0.78) + 2e-3, `${tag} call pill bottom ${bottom.toFixed(3)}`);
    assert.ok(cta.fill && price.size >= 0.07, tag);
  });
});

test("no cut-out: the frame kit; no price: no price scene; a price list or a label never becomes a hero", () => {
  for (const cut of EDITORIAL_CUTS.filter((c) => !c.needs))
    for (const ratio of RATIOS) {
      const tag = `${cut.id} ${ratio}`;
      const kit = build("lavender", cut, { ratio, cutouts: [] });
      assert.deepEqual(specProblems(kit), [], tag);
      assert.ok(kit.scenes.every((s) => !isStage(s)), `${tag} no stage scene without a cut-out`);
      for (const t of kit.texts.filter((x) => !strobe(x))) assert.ok(t.fill, `${tag} "${t.text}" is a pill`);
      const w = cutWindows(cut);
      assert.equal(kit.scenes.find((s) => Math.abs(s.start - w.price[0]) < 1e-6).shade, 0.55, `${tag} price beat darkened`);
      assert.equal(kit.scenes.at(-1).shade, 0.45, `${tag} end card darkened`);
      const bare = build("lavender", cut, { ratio, price: "", oldPrice: "449 TL" });
      assert.deepEqual(specProblems(bare), [], tag);
      assert.ok(!bare.texts.some((t) => /\d/.test(t.text)), `${tag} no price, no old price`);
      // No price scene: besides the hook and the end card the only stage scenes are plain poses (a
      // picture's third turn, 12 F7; pop's own pop-in): three keys at most, no text of their own.
      const stages = bare.scenes.filter(isStage);
      assert.ok(isStage(bare.scenes.at(-1)), `${tag} end card`);
      for (const s of stages.slice(bare.scenes[0].mode === "cutout" ? 1 : 0, -1)) assert.ok(s.keys.length <= 3, `${tag} a pose at ${s.start}`);
      // A label ("Fiyat sor") is on the end card only; a list keeps its whole text there.
      for (const price of ["Fiyat sor", "199 / 249 / 299"]) {
        const spec = build("lavender", cut, { ratio, price });
        assert.deepEqual(specProblems(spec), [], tag);
        const shown = spec.texts.filter((t) => t.text === price);
        assert.equal(shown.length, 1, `${tag} "${price}" once`);
        assert.ok(shown[0].start >= cutWindows(cut, false).end, `${tag} "${price}" on the end card`);
      }
    }
});
