// LOOK V2, the fix pass after the visual reviews (docs/look-v2/fix): the rules it added, on the raw
// specs the renderer gets.
import assert from "node:assert/strict";
import test from "node:test";
import { setLook2Native, setSprint4Native } from "./native-gate.ts";
import { ratioLayout } from "./recipes/build.ts";
import { EDITORIAL_CUTS, buildEditorialSpec, cutById, editorialRoute } from "./recipes/editorial.ts";
import { boxOf, carries, cutLook, palFromBands } from "./recipes/look.ts";
import { STAGE_FILMS, cutoutTrusted, productBox, punchedBox, stageGeo } from "./recipes/stage.ts";
import { frameSize, specProblems } from "./product-templates.ts";
import { EDITORIAL_PHOTO, LAVENDER_CUTOUT, LAVENDER_LOOK, SAMPLE_PRODUCTS, sampleSources } from "./sample-products.ts";

const CAPS = ["textTiming", "shapes", "shake", "palette", "fade"];
/** Runs `fn` on the next build (`look2`: with the December additions too), then back on 1.2.0. */
function gate(s4, look2, fn) {
  setSprint4Native(s4);
  setLook2Native(look2 ? CAPS : []);
  try {
    return fn();
  } finally {
    setLook2Native([]);
    setSprint4Native(false);
  }
}
const BASE = { palette: "blush", music: null, watermark: false, quality: "720p", cta: "Hemen sipariş ver", lang: "tr" };
const sample = (p, over = {}) => ({
  ...BASE,
  ai: [null, null, null],
  photos: [p.id + ".jpg", p.id + "-2.jpg", p.id + "-3.jpg"],
  cutouts: [p.id + "-cutout.png", null, null],
  name: p.name.tr,
  price: p.price.tr,
  oldPrice: p.oldPrice.tr,
  look: p.look,
  ...sampleSources(p),
  ...over,
});
const lavender = (over = {}) => ({
  ...BASE,
  ai: ["ai-0.jpg", "ai-1.jpg", "ai-2.jpg"],
  photos: ["photo-0.jpg", "photo-1.jpg", "photo-2.jpg"],
  cutouts: ["cutout.png", null, null],
  name: "Lavanta Yağı",
  price: "349 TL",
  oldPrice: "449 TL",
  look: LAVENDER_LOOK,
  stands: true,
  sizes: { photos: [EDITORIAL_PHOTO, EDITORIAL_PHOTO, EDITORIAL_PHOTO], cutout: LAVENDER_CUTOUT },
  ...over,
});
const by = (id) => SAMPLE_PRODUCTS.find((p) => p.id === id);
const sceneEnd = (spec, i) => spec.scenes[i + 1]?.start ?? spec.duration;

test("no one-frame ghost: nothing with a hard exit ends on a later scene's start (the renderer keeps it while t <= end)", () => {
  for (const [s4, look2] of [[false, false], [true, false], [true, true]])
    gate(s4, look2, () => {
      for (const cut of EDITORIAL_CUTS)
        for (const input of [lavender(), sample(by("canta")), sample(by("kahve")), sample(by("mum"))]) {
          const spec = buildEditorialSpec(input, cut);
          assert.deepEqual(specProblems(spec), [], cut.id);
          const starts = spec.scenes.slice(1).map((s) => s.start);
          const onStart = (t) => starts.some((at) => Math.abs(at - t.end) < 1e-6);
          for (const t of spec.texts) if ((t.exit || t.animation) === "cut") assert.ok(!onStart(t), `${cut.id} "${t.text}" ends on a scene start at ${t.end}`);
          for (const s of [...(spec.shapes ?? []), ...(spec.insets ?? [])]) assert.ok(!onStart(s), `${cut.id} a shape or a card ends on a scene start at ${s.end}`);
          // Half a frame early is all it takes: it still shows on the frame before (30 fps).
          for (const t of spec.texts) for (const at of starts) if (Math.abs(at - 1 / 60 - t.end) < 2e-4) assert.ok(t.end > at - 1 / 30, cut.id);
        }
    });
});

test("hue guard (3.2 rule 1): a coloured ground in the product's own hue does not carry it; its near-black and near-white tones do", () => {
  const shoe = palFromBands(by("ayakkabi").look), bag = palFromBands(by("canta").look), jar = palFromBands(by("krem").look);
  // The red shoe on dark red and on its mid red; the tan bag on terracotta.
  assert.equal(carries(shoe.deep, shoe), false);
  assert.equal(carries(shoe.tone, shoe), false);
  assert.equal(carries(bag.light, bag), false);
  for (const pal of [shoe, bag, jar]) assert.ok(carries(pal.cream, pal) && carries(pal.ink, pal));
  // The shoe's pink is its hue too, but 3.4:1 off it.
  assert.equal(carries(shoe.light, shoe), true);
  // In the films: pop's first scenes stand the shoe on cream and pink, never on a red.
  gate(true, true, () => {
    const spec = buildEditorialSpec(sample(by("ayakkabi")), cutById("pop"));
    assert.deepEqual(spec.scenes.slice(0, 2).map((s) => s.background.top), [shoe.cream, shoe.light]);
    for (const s of spec.scenes.filter((x) => x.mode === "cutout")) for (const c of [s.background.top, s.background.bottom]) assert.ok(carries(c, shoe), `shoe on ${c}`);
  });
});

test("a punch moves a product off the frame's middle toward it: the punched box, not the centred one, keeps the type's zone", () => {
  const g = stageGeo({ cutoutSize: { width: 800, height: 1000 }, frame: frameSize("9:16", "720p") });
  const key = { x: 0.5, y: 0.62, scale: 0.34, rotation: 0, yaw: 0 };
  const centred = productBox(key, g, 1.125), drawn = punchedBox(key, g, 1.125);
  assert.ok(drawn.top < centred.top - 0.02 && Math.abs(drawn.bottom - drawn.top - (centred.bottom - centred.top)) < 1e-9);
  assert.deepEqual(punchedBox(key, g, 1), productBox(key, g, 1));
});

test("a name plate keeps the side margins: the pill's padding counts, also where the renderer may keep one line", () => {
  gate(true, false, () => {
    for (const p of SAMPLE_PRODUCTS.filter((x) => cutoutTrusted(sampleSources(x).sizes.cutout, x.photo)))
      for (const cut of EDITORIAL_CUTS.filter((c) => cutLook(c.id).family === "social"))
        for (const ratio of ["9:16", "4:5", "1:1"]) {
          const spec = buildEditorialSpec(sample(p, { ratio }), cut);
          for (const t of spec.texts.filter((x) => x.fill && x.end - x.start > 0.1)) {
            const b = boxOf(t, ratioLayout(ratio)), x = t.x ?? 0.5;
            assert.ok(x - b.w / 2 >= 0.07 - 0.031 && x + b.w / 2 <= 0.93 + 0.031, `${cut.id} ${p.id} ${ratio} "${t.text}" ${(x - b.w / 2).toFixed(3)}..${(x + b.w / 2).toFixed(3)}`);
            // One line: the text itself plus 0.7 em a side.
            if (b.lines === 1 && !t.rotation) assert.ok(b.w <= 0.86 + 1e-6, `${cut.id} ${p.id} ${ratio} "${t.text}" ${b.w}`);
          }
        }
  });
});

test("end card: a tall product stands beside the texts at its box height; a wide one keeps 0.26 H under them", () => {
  for (const look2 of [false, true])
    gate(true, look2, () => {
      for (const cut of EDITORIAL_CUTS)
        for (const ratio of ["9:16", "4:5", "1:1"]) {
          const tag = `${cut.id} ${ratio} look2=${look2}`;
          // (a cut whose own end card is the stack, the row or the price under the product, CutLook.endForm, is not this card)
          if (!["stack", "row", "under"].includes(cutLook(cut.id).endForm ?? "")) {
            // The bottle (0.40 wide for its height): side by side.
            const tall = buildEditorialSpec(lavender({ ratio }), cut), card = tall.scenes.at(-1), rest = card.keys.at(-1);
            assert.equal(card.mode, "cutout", tag);
            assert.ok(rest.scale >= (ratio === "9:16" ? 0.34 : 0.4) - 1e-6, `${tag} bottle ${rest.scale} H`);
            assert.ok(Math.abs(rest.x - 0.5) > 0.2, `${tag} bottle at x ${rest.x}`);
            const g = stageGeo({ cutoutSize: LAVENDER_CUTOUT, frame: frameSize(ratio, "720p") }), box = productBox(rest, g);
            const layout = ratioLayout(ratio);
            for (const t of tall.texts.filter((x) => x.start >= card.start - 1e-6)) {
              const b = boxOf({ ...t, rotation: 0 }, layout), x = t.x ?? 0.5;
              const meets = box.left < x + b.w / 2 && box.right > x - b.w / 2 && box.top < t.y + b.h / 2 - 2e-3 && box.bottom > t.y - b.h / 2 + 2e-3;
              assert.ok(!meets, `${tag} "${t.text}" on the bottle`);
            }
          }
          // The bag (wider than tall): under the texts, never the smallest thing on its card.
          const wide = buildEditorialSpec(sample(by("canta"), { ratio }), cut);
          assert.ok(wide.scenes.at(-1).keys.at(-1).scale >= 0.26 - 1e-6, `${tag} bag ${wide.scenes.at(-1).keys.at(-1).scale} H`);
        }
    });
});

test("inside a family no two cuts share price ground and end ground (CutLook.priceGround / endGround / mirror)", () => {
  for (const fam of ["retail", "quiet", "social"]) {
    const cuts = EDITORIAL_CUTS.filter((c) => cutLook(c.id).family === fam);
    const forms = cuts.map((c) => {
      const l = cutLook(c.id);
      return [l.priceGround ?? "", l.endGround ?? "", l.mirror ? "m" : "", l.font, l.upper ? "U" : "", l.open, l.badge ?? ""].join("|");
    });
    assert.equal(new Set(forms).size, cuts.length, `${fam}: ${forms.join("  ")}`);
  }
  // The price scene and the end card (CutLook.priceForm / endForm): no two cuts of a family share both, for a tall product and for a wide one.
  for (const fam of ["retail", "quiet", "social"]) {
    const cuts = EDITORIAL_CUTS.filter((c) => cutLook(c.id).family === fam).map((c) => cutLook(c.id));
    const tallPairs = cuts.map((l) => `${l.priceForm}|${l.endForm}`), widePairs = cuts.map((l) => `${l.priceForm}|${l.endForm === "side" ? l.endWide : l.endForm}`);
    assert.equal(new Set(tallPairs).size, cuts.length, `${fam} tall: ${tallPairs.join(" ")}`);
    assert.equal(new Set(widePairs).size, cuts.length, `${fam} wide: ${widePairs.join(" ")}`);
  }
  // And no two one-photo films of a family share their blocking (the scene codes in order).
  for (const fam of ["retail", "quiet", "social"]) {
    const ids = EDITORIAL_CUTS.filter((c) => cutLook(c.id).family === fam).map((c) => c.id);
    const blocks = ids.map((id) => STAGE_FILMS[id].rows.map((r) => r[0]).join(""));
    assert.equal(new Set(blocks).size, ids.length, `${fam}: ${blocks.join(" ")}`);
  }
});

test("full material: pictures carry the film; pop, kaydirma and doruk show their sources", () => {
  gate(true, true, () => {
    const pictures = (id) => {
      const spec = buildEditorialSpec(lavender(), cutById(id));
      const per = new Map();
      let stage = 0;
      spec.scenes.forEach((s, i) => {
        const len = sceneEnd(spec, i) - s.start;
        if (s.mode === "cutout") stage += len;
        else for (const u of new Set([s.image, ...(s.images ?? [])])) per.set(u, (per.get(u) ?? 0) + len);
      });
      return { spec, sources: per.size, share: 1 - stage / spec.duration };
    };
    // pop showed one of six pictures for 1 s (9 of 10 s the cut-out on a flat ground); kaydirma two.
    assert.ok(pictures("pop").sources >= 4);
    assert.ok(pictures("kaydirma").sources >= 4);
    // Quiet's photo opens: the wide context picture under a one-line plate, 9:16 only.
    for (const id of ["signature", "sakin-luks", "lookbook"]) {
      const { spec, share } = pictures(id);
      assert.notEqual(spec.scenes[0].mode, "cutout", id);
      assert.equal(spec.scenes[0].image, "ai-0.jpg", id);
      const plate = spec.texts.find((t) => t.start === 0 && t.fill);
      assert.ok(plate && boxOf(plate, ratioLayout("9:16")).lines === 1 && plate.y < 0.2, id);
      assert.ok(share >= 0.55, `${id} pictures ${share}`);
      assert.equal(buildEditorialSpec(lavender({ ratio: "1:1" }), cutById(id)).scenes[0].mode, "cutout", `${id} 1:1 opens on the stage`);
      assert.equal(buildEditorialSpec(lavender({ kicker: "Yeni yıla özel" }), cutById(id)).scenes[0].mode, "cutout", `${id} under a season line opens on the stage`);
    }
    // The price scene is the peak, not the body: 2.5 s at most where the cut's own list is cut for it.
    for (const cut of EDITORIAL_CUTS.filter((c) => !c.priceAt)) {
      const spec = buildEditorialSpec(lavender(), cut);
      const hero = spec.texts.find((t) => t.text === "349 TL" && t.size >= 0.1 && t.end < spec.duration - 1);
      const i = spec.scenes.findIndex((s, j) => s.start <= hero.start + 1e-6 && sceneEnd(spec, j) > hero.start);
      assert.ok(sceneEnd(spec, i) - spec.scenes[i].start <= 2.5 + 1e-6, `${cut.id} price scene ${sceneEnd(spec, i) - spec.scenes[i].start} s`);
      // (0.3 s in; half-beats later where that keeps the peak past 30 % of the film: 4, rule 3. fiyat, whose
      // scene starts at 25 %: 0.75 s, with Retail's old price at display size on screen until then)
      assert.ok(hero.start - spec.scenes[i].start <= 0.76, `${cut.id} the price lands ${hero.start - spec.scenes[i].start} s in`);
    }
    // doruk: no 1-frame letters, no tinted wash.
    const doruk = buildEditorialSpec(lavender(), cutById("doruk"));
    assert.ok(doruk.texts.every((t) => t.end - t.start > 0.1) && !(doruk.leaks ?? []).some((l) => l.color));
  });
});

test("one-photo films: a detail keeps 70 % of the product in frame; a product that stands tilts 2 degrees at most; the seal is off the product", () => {
  gate(true, true, () => {
    for (const p of SAMPLE_PRODUCTS.filter((x) => cutoutTrusted(sampleSources(x).sizes.cutout, x.photo)))
      for (const cut of EDITORIAL_CUTS) {
        const input = sample(p), spec = buildEditorialSpec(input, cut), tag = `${cut.id} ${p.id}`;
        assert.notEqual(editorialRoute(input, cut).route, "photo", tag);
        const g = stageGeo({ cutoutSize: p.cutout, frame: frameSize("9:16", "720p") });
        spec.scenes.forEach((s, i) => {
          if (s.mode !== "cutout") return;
          if (input.stands) for (const k of s.keys) assert.ok(Math.abs(k.rotation) <= 2 + 1e-9, `${tag} scene ${i} tilts ${k.rotation}`);
          const shot = (s.shots ?? []).at(-1);
          if (shot && shot.zoom > 1.2) {
            // The view is 1 / zoom of the frame around the focus (kept inside the frame).
            const k = s.keys[0], b = productBox(k, g), half = 0.5 / shot.zoom;
            const part = (c, lo, hi) => {
              const mid = Math.max(half, Math.min(1 - half, c));
              return Math.max(0, Math.min(mid + half, hi) - Math.max(mid - half, lo)) / (hi - lo);
            };
            const seen = part(k.x + shot.focusX * b.w, b.left, b.right) * part(k.y + shot.focusY * b.h, b.top, b.bottom);
            assert.ok(seen >= 0.7 - 1e-6 || shot.zoom <= 1.25 + 1e-9, `${tag} scene ${i}: ${(100 * seen).toFixed(0)} % of the product in the detail`);
          }
          // A seal (the saving's disc) never lies on the product.
          for (const disc of (spec.shapes ?? []).filter((x) => x.kind === "disc" && x.start < sceneEnd(spec, i) && x.end > s.start)) {
            const r = (disc.width / 2) * (9 / 16);
            for (const k of s.keys.slice(1)) {
              const b = productBox(k, g);
              assert.ok(disc.y + r <= b.top + 2e-3 || disc.x - disc.width / 2 >= b.right || disc.x + disc.width / 2 <= b.left, `${tag} scene ${i}: the seal on the product`);
            }
          }
        });
      }
  });
});

test("photo-first: taki and mum (a mask that cannot stand on a ground) play the photo big, a framed card only as one middle scene, in every cut and shape", () => {
  for (const s4 of [false, true])
    gate(s4, s4, () => {
      for (const id of ["taki", "mum"]) {
        const p = by(id);
        for (const cut of EDITORIAL_CUTS)
          for (const ratio of ["9:16", "4:5", "1:1"]) {
            const inp = sample(p, { ratio }), spec = buildEditorialSpec(inp, cut), tag = `${cut.id} ${id} ${ratio} s4=${s4}`;
            assert.equal(editorialRoute(inp, cut).route, "lead", tag);
            assert.deepEqual(specProblems(spec), [], tag);
            // The pictures are the photo and its sharp crop; the cut-out file is never drawn; no inset cards.
            for (const s of spec.scenes) assert.ok([id + ".jpg", id + "-2.jpg"].includes(s.image), `${tag} ${s.image}`);
            assert.equal(spec.insets, undefined, tag);
            // Photo scenes carry the film; the cut-out scenes are the invisible-product colour ground and (run-50 fix) the
            // photo itself as a framed card on a second ground.
            const ground = spec.scenes.filter((s) => s.mode === "cutout");
            assert.ok(ground.length <= 3 && ground.filter((s) => s.keys.every((k) => k.opacity === 0)).length <= 1, tag);
            assert.ok(spec.scenes.filter((s) => s.mode === "photo" || s.mode === "depth").length >= 4, tag);
            // The end hold: the last scene starts 2.5 to 3.0 s before the end.
            const hold = spec.duration - spec.scenes.at(-1).start;
            assert.ok(hold >= 2.4 && hold <= 3.1, `${tag} end card ${hold}`);
            // No photo is drawn above 1.5 frame pixels per source pixel.
            const frame = frameSize(ratio, "720p");
            const px = { [id + ".jpg"]: p.photo, [id + "-2.jpg"]: p.card };
            for (const s of spec.scenes.filter((x) => x.mode === "photo" || x.mode === "depth")) {
              const size = px[s.image], cover = Math.max(frame.width / size.width, frame.height / size.height);
              for (const k of s.keys) assert.ok(cover * k.scale * (s.mode === "depth" ? 1.06 : 1) <= 1.5 + 1e-3, `${tag} ${s.image} zoom ${k.scale} = ${(cover * k.scale).toFixed(2)} px per px`);
            }
          }
      }
    });
});
