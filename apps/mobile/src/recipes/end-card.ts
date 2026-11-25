import {
  type ProductBackground,
  type ProductKey,
  type ProductScene,
  type ProductShape,
  type ProductText,
} from "../product-templates.ts";
import { mixHex } from "./build.ts";
import {
  GAP,
  LABEL_FACE,
  LINE_PITCH,
  numberFace,
  SIZES,
  SIZE_FLOOR,
  ZONE,
  boxOf,
  ctaAnimation,
  ctaSize,
  fitLine,
  marked,
  nameStyle,
  pillOn,
  plainOn,
  readable,
  stackTop,
  typeOn,
  type LookContext,
} from "./look.ts";
import type { RecipeText } from "./types.ts";

/**
 * End card shared by the recipes, on a 9:16 frame (fractions of the height):
 * name at 0.144, price pill at 0.235, the product 0.31-0.76 (45 % of the
 * frame), the action at 0.80. Every text keeps 0.025 clear of the product
 * and 0.01 clear of the next text; buildRecipeSpec shrinks long names to fit.
 * The product settles 0.6 s after the cut, the last text enters at 0.5 s,
 * then the card is still.
 */
export function endCardKeys(): ProductKey[] {
  const key = (t: number, y: number, scale: number): ProductKey => ({
    t,
    x: 0.5,
    y,
    scale,
    rotation: 0,
    opacity: 1,
    yaw: 0,
    ease: "out",
  });
  return [key(0, 0.54, 0.4), key(0.6, 0.532, 0.45)];
}

/** Name, price pill and action, entering 0.3 / 0.4 / 0.5 s after `at`. */
export function endCardTexts(at: number, end: number): RecipeText[] {
  const t = (n: number) => Math.round((at + n) * 100) / 100;
  return [
    {
      field: "name",
      start: t(0.3),
      end,
      y: 0.144,
      size: 0.088,
      style: { weight: "heavy", font: "impact", animation: "rise", tracking: 0.02 },
    },
    {
      field: "price",
      start: t(0.4),
      end,
      y: 0.235,
      size: 0.09,
      style: { weight: "heavy", font: "impact", animation: "pop" },
      onAccent: true,
    },
    {
      field: "cta",
      start: t(0.5),
      end,
      y: 0.8,
      size: 0.045,
      style: { weight: "heavy", font: "modern", animation: "rise" },
    },
  ];
}

// MARK: The editorial end card (LOOK-V2 section 8)

const r4 = (n: number) => Math.round(n * 10000) / 10000;

export type EndCard = {
  name: ProductText | null;
  /** The name's second line as its own item (the side-by-side card, next build). */
  name2?: ProductText | null;
  price: ProductText | null;
  old: ProductText | null;
  cta: ProductText | null;
  /**
   * The product's box (frame heights) between the texts. Side by side: `x` is its centre, `wide` the
   * widest it may be drawn (frame widths), and it may be as tall as the box (`fill`).
   */
  box: { top: number; bottom: number; x?: number; wide?: number; fill?: boolean };
  /** December (LOOK-V2 16, S2): the tilted block under Retail's price. */
  shapes?: ProductShape[];
};

/**
 * The editorial end card's texts and product box in the family's arrangement (8.2): Retail a
 * stack (name, price tag, product, call pill), Quiet the price under the product, Social a row
 * (old price beside the price pill). Name +0 `cut`, price +0.15 `pop`, old price +0.3, call line
 * +0.4 `rise`; everything stays to the last frame. `ground` null = over the darkened photo (8.4).
 */
export function endCardLayout(c: LookContext, at: CardAt): EndCard {
  // The big call pill first; where it costs the card a text (the old price), the name its size or the product its room,
  // a smaller pill (down to the old size) is tried.
  const small = layCard(c, { ...at, cta: 1 });
  if (!c.cta) return small;
  const room = (k: EndCard) => k.box.bottom - k.box.top;
  for (const k of [CTA_BIG, 1.25, 1.1]) {
    const big = layCard(c, { ...at, cta: k });
    const lost = room(big) < Math.min(0.26, room(small)) - 1e-6 || (!big.old && !!small.old) || (!big.name2 && !!small.name2) || (small.name && big.name ? small.name.size > big.name.size + 1e-6 : false);
    if (!lost) return big;
  }
  return small;
}
/** The call pill's start size, as a factor on SIZES.cta (ctaSize grows it further for a short line). */
const CTA_BIG = 1.5;
type CardAt = {
    start: number;
    duration: number;
    ground: string | null;
    /** The cut-out's width / height: a tall product (under 0.75) stands beside the texts, not under them. */
    aspect?: number;
    /** Call pill factor (default CTA_BIG). */
    cta?: number;
};
/** The cut's end-card arrangement for a product of this width / height (next build only; absent = the family's own). */
function endFormOf(c: LookContext, aspect?: number): "stack" | "row" | "under" | "side" | undefined {
  const form = c.s4 ? c.look.endForm : undefined;
  return form === "side" && (aspect ?? 1) >= 0.75 ? c.look.endWide : form;
}
function layCard(c: LookContext, at: CardAt): EndCard {
  // A tall product (a bottle) under a stack of type is the smallest thing on its own card: side by side.
  // (CutLook.endForm "side" is the tall product's natural card; a wide product plays the cut's `endWide` card instead)
  const form = endFormOf(c, at.aspect);
  if (at.ground !== null && (form ? form === "side" : (at.aspect ?? 1) < 0.75)) return laySide(c, { ...at, ground: at.ground });
  let card = layEnd(c, at, false, 1);
  if (at.ground === null) return card;
  // A two-line name that squeezes the product: the name on one line, down to its smallest size.
  if (card.name && boxOf(card.name, c.layout, c.logo).lines >= 2 && !roomy(card)) {
    const one = layEnd(c, at, true, 1);
    if (one.name && boxOf(one.name, c.layout, c.logo).lines < 2) card = one;
  }
  // The product comes first: while its box is under 0.26 H the name gets smaller, then the old price
  // goes (a long name under a logo, the short type band of a square frame).
  for (const [scale, old] of [[0.85, true], [0.7, true], [0.7, false], [0.55, false], [0.45, false]] as const) {
    if (roomy(card)) break;
    card = layEnd(old ? c : { ...c, oldPrice: "" }, at, false, scale);
  }
  return card;
}
/** The product has its smallest box (0.26 H) between the texts. */
const roomy = (card: EndCard) => card.box.bottom - card.box.top > 0.26 - 1e-6 || !card.price;

/**
 * The side-by-side card (a tall product): the product at its full box height on one side (left; right
 * with `mirror`), name, old price and price stacked on the other, the call pill centred under both.
 */
function laySide(c: LookContext, at: { start: number; duration: number; ground: string; cta?: number }): EndCard {
  const { look, pal, layout } = c,
    fam = look.family,
    num = numberFace(fam, c.s4 && !c.layout.box),
    tall = layout.tall;
  const Y = (y: number) => (layout.box ? layout.y(y) : y);
  const SZ = (size: number) => Math.max(SIZE_FLOOR, r4(size * layout.text));
  const perH = (9 / 16) * tall;
  // Two columns of 0.40 W with a gutter of 0.05 between them, inside the side margins.
  const tx = look.mirror ? 0.27 : 0.73,
    px = look.mirror ? 0.72 : 0.28,
    room = 0.4;
  const text = (t: string, delay: number, o: Partial<ProductText> & Pick<ProductText, "size" | "color" | "animation">): ProductText => ({
    text: t,
    start: r4(at.start + delay),
    end: at.duration,
    y: 0,
    x: tx,
    weight: "heavy",
    fill: "",
    exit: "cut",
    font: LABEL_FACE,
    tracking: 0,
    ...o,
  });
  const ground = at.ground,
    type = typeOn(ground, pal);
  const plate = look.font === "script" || !plainOn(c, ground);
  // [item, height, gap above] top-down.
  const stack: { t: ProductText; h: number; gap: number }[] = [];
  let name: ProductText | null = null,
    name2: ProductText | null = null;
  if (c.name) {
    const n = nameStyle(c, 0.16, 0.085, plate);
    const tracking = n.font === "script" ? 0 : n.tracking;
    const words = n.text.split(/\s+/).filter(Boolean),
      half = Math.ceil(words.length / 2);
    // Next build, plain type: one item per line, both at the longer line's size.
    const lines = c.s4 && !plate && words.length >= 2 ? [words.slice(0, half).join(" "), words.slice(half).join(" ")] : [n.text];
    const size = Math.min(...lines.map((l) => fitLine(l, n.font, tracking, plate, SZ(0.16), SIZE_FLOOR, room)));
    const colours = plate ? pillOn(ground, pal.ink, pal.cream, pal) : { fill: "", color: type };
    // (one name, a line per item: each kept inside its column by the renderer too)
    const items = lines.map((l) => text(l, 0, { size, font: n.font, tracking, animation: "cut", ...colours, ...(lines.length > 1 ? { fitWidth: room } : {}) }));
    [name, name2] = [items[0], items[1] ?? null];
    const pitch = ((LINE_PITCH[n.font] ?? 1.05) + (lines.slice(1).some(marked) ? 0.12 : 0)) * size * perH;
    items.forEach((t) => stack.push({ t, h: plate ? boxOf(t, layout).h : pitch, gap: 0 }));
  }
  let price: ProductText | null = null,
    old: ProductText | null = null;
  const shapes: ProductShape[] = [];
  if (c.price) {
    const oldText = c.s4 ? c.oldPrice : "";
    if (oldText) {
      old = text(oldText, 0.3, {
        size: fitLine(oldText, LABEL_FACE, 0, false, SZ(SIZES.endOld), SIZE_FLOOR, room),
        animation: "cut",
        strike: true,
        color: readable(mixHex(type, ground, 0.25), ground, pal),
      });
      stack.push({ t: old, h: boxOf(old, layout).h, gap: GAP.price * tall });
    }
    const gap = (old ? GAP.text : GAP.price) * tall;
    const block = fam === "retail" && !!c.l2?.shapes && !!c.l2.timing;
    if (fam === "quiet") {
      price = text(c.price, 0.15, { size: fitLine(c.price, num.font, num.tracking, false, SZ(0.13), SIZE_FLOOR, room), font: num.font, tracking: num.tracking, animation: "pop", color: type });
      stack.push({ t: price, h: boxOf(price, layout).h, gap });
    } else if (block) {
      // December (8.2): plain digits on an accent block as wide as the column, tilted 3 degrees.
      const size = fitLine(c.price, num.font, num.tracking, false, SZ(0.15), SIZE_FLOOR, room - 0.1);
      price = text(c.price, 0.15, { size, font: num.font, tracking: num.tracking, animation: "pop", color: pal.onAccent, rotation: -3 });
      const h = r4(1.45 * 0.86 * size * perH),
        lift = 0.012 * perH;
      stack.push({ t: price, h: h + 2 * lift, gap });
      shapes.push({ kind: "rect", x: tx, y: 0, width: room, height: h, rotation: -3, color: pal.accent, start: price.start, end: at.duration, animation: "pop", enter: 0.27 });
    } else {
      price = text(c.price, 0.15, {
        size: fitLine(c.price, num.font, num.tracking, true, SZ(0.125), SIZE_FLOOR, room),
        font: num.font,
        tracking: num.tracking,
        animation: "pop",
        ...pillOn(ground, pal.accent, pal.onAccent, pal),
        ...(c.s4 ? { rotation: -3 } : {}),
      });
      stack.push({ t: price, h: boxOf({ ...price, rotation: 0 }, layout).h + 0.012 * perH, gap });
    }
  }
  // Call line: the same pill as the stacked card's, centred under both columns.
  let cta: ProductText | null = null;
  let bottom = Y(ZONE.productBottom);
  if (c.cta) {
    const colours = fam === "quiet" ? pillOn(ground, pal.accent, pal.onAccent, pal) : type === pal.cream ? { fill: pal.cream, color: pal.ink } : { fill: pal.ink, color: pal.cream };
    cta = text(c.cta, 0.4, { size: ctaSize(layout, c.cta, SZ(SIZES.cta), at.cta), animation: ctaAnimation(c), ...colours, x: 0.5 });
    delete cta.x;
    const h = boxOf(cta, layout, c.logo).h;
    cta.y = r4(Math.min(Y(0.75), Y(ZONE.productBottom) - h / 2));
    bottom = cta.y - h / 2 - GAP.product * tall;
  }
  // The product's column: from the top of the type band (under a logo on its side) to the call line.
  const top = Math.max(Y(0.125), c.logo && !look.mirror ? stackTop(c) : 0);
  // The texts: centred on the product's box, never above the band (under a logo on their side).
  const total = stack.reduce((sum, it) => sum + it.h + it.gap, 0);
  let y = Math.max(c.logo && look.mirror ? stackTop(c) : Y(ZONE.top), (top + bottom) / 2 - total / 2);
  for (const it of stack) {
    y += it.gap;
    it.t.y = r4(y + it.h / 2);
    y += it.h;
  }
  if (shapes[0] && price) shapes[0].y = price.y;
  return { name, name2, price, old, cta, box: { top, bottom: Math.max(top + 0.12, bottom), x: px, wide: 0.4, fill: true }, ...(shapes.length ? { shapes } : {}) };
}

function layEnd(
  c: LookContext,
  at: { start: number; duration: number; ground: string | null; cta?: number; aspect?: number },
  oneLine: boolean,
  /** Factor on the name's size range. */
  scale: number,
): EndCard {
  const { look, pal, layout } = c;
  // The arrangement (CutLook.endForm: stack = Retail's, row = Social's, under = Quiet's); the type is the family's own.
  const face = at.ground === null ? "retail" : look.family;
  const form = endFormOf(c, (at as CardAt).aspect);
  const fam = at.ground === null ? "retail" : form === "stack" ? "retail" : form === "row" ? "social" : form === "under" && plainOn(c, at.ground) ? "quiet" : look.family;
  const Y = (y: number) => (layout.box ? layout.y(y) : y);
  const SZ = (size: number) => Math.max(SIZE_FLOOR, r4(size * layout.text));
  const num = numberFace(face, c.s4 && !c.layout.box);
  const text = (
    t: string,
    delay: number,
    o: Partial<ProductText> & Pick<ProductText, "size" | "color" | "animation">,
  ): ProductText => ({
    text: t,
    start: r4(at.start + delay),
    end: at.duration,
    y: 0,
    weight: "heavy",
    fill: "",
    exit: "cut",
    font: LABEL_FACE,
    tracking: 0,
    ...o,
  });
  const put = (t: ProductText, top: number) => {
    const h = boxOf(t, layout, c.logo).h;
    t.y = r4(top + h / 2);
    return top + h;
  };
  const hasPrice = !!c.price;
  // Without a price the name moves down by 0.04 (7.1).
  let top = (c.logo ? stackTop(c) : Y(fam === "quiet" ? 0.115 : ZONE.top)) + (hasPrice ? 0 : 0.04 * layout.tall);

  // Name: plain cream on a dark ground, else a plate (5.3).
  let name: ProductText | null = null;
  if (c.name) {
    // December: dark type has no drop shadow, so it stands plain on a light ground (5.3).
    // (Social: a handwritten name in its plate; else plain where plain type may stand, like the hook)
    const plate = look.font === "script" || !plainOn(c, at.ground);
    const max = SZ(look.font === "impact" ? SIZES.endNameImpact : SIZES.endName);
    const min = SZ(look.alt ? Math.min(look.min, SIZES.endName) : look.font === "impact" ? 0.09 : 0.085);
    // The cut's face, case and fallbacks (look.ts nameStyle); a face with an alternate never goes under its own smallest size.
    const n = nameStyle(c, (max / layout.text) * scale, (min / layout.text) * scale, plate);
    const { text: shown, font, tracking } = n;
    let size = n.size;
    // Next build, plain type: the name on one line as wide as the frame allows (up to 0.16), where that
    // is no smaller than the two-line setting's floor.
    const wide = c.s4 && !plate ? fitLine(shown, font, tracking, false, SZ(0.16) * scale, SIZE_FLOOR) : 0;
    const fitted = wide >= SZ(0.085) * scale - 1e-9;
    if (fitted) size = wide;
    // On one line down to the face's smallest size.
    else if (oneLine)
      size = fitLine(shown, font, tracking, plate, size, Math.min(size, look.alt && font === look.font ? min : SZ(font === "impact" ? 0.09 : 0.07)));
    const colours = plate
      ? at.ground === null
        ? { fill: pal.cream, color: pal.ink }
        : pillOn(at.ground, pal.ink, pal.cream, pal)
      : { fill: "", color: typeOn(at.ground as string, pal) };
    name = text(shown, 0, { size, font, tracking: font === "script" ? 0 : tracking, animation: "cut", ...colours, ...(fitted ? { fitWidth: 0.84 } : {}) });
    top = put(name, top);
  }

  // Call line: a pill in the lower third, its bottom edge at or above 0.78.
  let cta: ProductText | null = null;
  let foot = Y(fam === "quiet" ? 0.57 : fam === "social" ? 0.69 : 0.705);
  if (c.cta) {
    const colours =
      fam === "quiet"
        ? pillOn(at.ground, pal.accent, pal.onAccent, pal)
        : at.ground !== null && typeOn(at.ground, pal) === pal.cream
          ? { fill: pal.cream, color: pal.ink }
          : { fill: pal.ink, color: pal.cream };
    cta = text(c.cta, 0.4, {
      size: ctaSize(layout, c.cta, SZ(SIZES.cta), at.cta),
      animation: ctaAnimation(c),
      ...colours,
    });
    const h = boxOf(cta, layout, c.logo).h;
    cta.y = r4(Math.min(Y(fam === "quiet" ? 0.735 : fam === "social" ? 0.745 : 0.75), Y(ZONE.productBottom) - h / 2));
    if (fam !== "quiet") foot = Math.min(foot, cta.y - h / 2 - GAP.product * layout.tall);
  }

  let price: ProductText | null = null,
    old: ProductText | null = null;
  const shapes: ProductShape[] = [];
  // The old price beside the end price is ladder step 11: the next build's 12 texts.
  const oldText = c.s4 && hasPrice ? c.oldPrice : "";
  const oldItem = (size: number): ProductText =>
    text(oldText, 0.3, {
      size: fitLine(oldText, LABEL_FACE, 0, at.ground === null, SZ(size), SIZE_FLOOR),
      animation: "cut",
      strike: true,
      ...(at.ground === null
        ? { fill: pal.cream, color: pal.ink }
        : { color: readable(mixHex(typeOn(at.ground, pal), at.ground, 0.25), at.ground, pal) }),
    });
  if (hasPrice && fam === "quiet") {
    // Price under the product, plain; the call pill under it.
    const ground = at.ground as string;
    price = text(c.price, 0.15, {
      size: fitLine(c.price, num.font, num.tracking, false, SZ(0.11), SIZE_FLOOR),
      font: num.font,
      tracking: num.tracking,
      animation: "pop",
      color: typeOn(ground, pal),
    });
    const h = boxOf(price, layout, c.logo).h;
    const ctaTop = cta ? cta.y - boxOf(cta, layout, c.logo).h / 2 : Y(ZONE.productBottom);
    price.y = r4(Math.min(Y(0.65), ctaTop - GAP.text * layout.tall - h / 2));
    foot = Math.min(foot, price.y - h / 2 - GAP.text * layout.tall);
    if (oldText) {
      old = oldItem(0.045);
      const oh = boxOf(old, layout, c.logo).h;
      old.y = r4(price.y - h / 2 - 0.006 * layout.tall - oh / 2);
      foot = Math.min(foot, old.y - oh / 2 - GAP.text * layout.tall);
    }
  } else if (hasPrice) {
    const row = fam === "social";
    const pill = (size: number, rotation = 0): ProductText =>
      text(c.price, 0.15, {
        size,
        font: num.font,
        tracking: num.tracking,
        animation: "pop",
        ...pillOn(at.ground, pal.accent, pal.onAccent, pal),
        ...(rotation ? { rotation } : {}),
      });
    // Grown or shrunk from its start size until the pill is 0.42-0.56 W wide.
    let size = SZ(row ? 0.11 : 0.125);
    const flat = (s: number) => boxOf(pill(s), layout);
    while (size > SIZE_FLOOR && (flat(size).w > 0.56 || flat(size).lines > 1)) size = Math.max(SIZE_FLOOR, r4(size - 0.0025));
    while (!row && size < SZ(0.17) && flat(size + 0.0025).w <= 0.56 && flat(size).w < 0.42) size = r4(size + 0.0025);
    price = pill(size, c.s4 && at.ground !== null ? -3 : 0);
    // December (8.2): Retail's price is plain digits on an accent block 0.56 W wide, tilted 3 degrees.
    const block = !row && at.ground !== null && !!c.l2?.shapes && !!c.l2.timing;
    const perH = (9 / 16) * layout.tall;
    if (block) {
      const plain = (s: number): ProductText =>
        text(c.price, 0.15, { size: s, font: num.font, tracking: num.tracking, animation: "pop", color: pal.onAccent, rotation: -3 });
      size = SZ(0.15);
      while (size > SIZE_FLOOR && (boxOf({ ...plain(size), rotation: 0 }, layout).w > 0.43 || boxOf(plain(size), layout).lines > 1))
        size = Math.max(SIZE_FLOOR, r4(size - 0.0025));
      price = plain(size);
    }
    const pb = boxOf(price, layout, c.logo);
    if (oldText && !row) {
      old = oldItem(SIZES.endOld);
      top = put(old, top + (name ? GAP.text * layout.tall : 0));
    }
    if (block) {
      // The block: one and a half capital heights tall; its tilt lifts its ends by 0.28 W x tan 3.
      const h = r4(1.45 * 0.86 * size * perH), lift = 0.015 * perH;
      top += (name || old ? (old ? GAP.text : GAP.price) * layout.tall : 0) + lift;
      price.y = r4(top + h / 2);
      top += h + lift;
      shapes.push({ kind: "rect", x: 0.5, y: price.y, width: 0.56, height: h, rotation: -3, color: pal.accent, start: price.start, end: at.duration, animation: "pop", enter: 0.27 });
    } else top = put(price, top + (name || old ? (old ? GAP.text : GAP.price) * layout.tall : 0));
    if (oldText && row) {
      old = oldItem(0.054);
      const ob = boxOf(old, layout, c.logo);
      if (ob.w + pb.w + 0.04 <= 0.86) {
        const left = 0.5 - (ob.w + pb.w + 0.04) / 2;
        old.x = r4(left + ob.w / 2);
        old.y = price.y;
        price.x = r4(left + ob.w + 0.04 + pb.w / 2);
      } else old = null;
    }
  }
  const boxTop = top + (name || price ? (fam === "quiet" ? GAP.name : GAP.product) * layout.tall : 0);
  return { name, price, old, cta, box: { top: boxTop, bottom: Math.max(boxTop + 0.12, foot) }, ...(shapes.length ? { shapes } : {}) };
}

/**
 * The end card's scene (8.2): the cut-out settles in its box in 0.4 s and then stands still.
 * `from` is the pose the scene before left it in (a match cut); without it the product starts
 * a little large and tilted.
 */
export function endCardScene(at: {
  start: number;
  image: string;
  ground: ProductBackground;
  box: EndCard["box"];
  from?: ProductKey | null;
  /** "fade": Quiet's colour flood (December, look2("fade")): the product holds its pose through the dissolve. */
  join?: "flash" | "fade";
  /** The cut-out's hero scale cap (look.ts scaleCap): the renderer's own fit must not rescale `from`. */
  cap?: number;
  /** Cut-out width / height and frame width / height: a box with `wide` keeps the product that narrow. */
  aspect?: number;
  frame?: number;
  /** The card's length: with it the product keeps growing slowly to its full size to the last frame (no frozen end hold). */
  until?: number;
}): ProductScene {
  const h = at.box.bottom - at.box.top;
  const width = at.box.wide && at.aspect && at.frame ? (at.box.wide * at.frame) / at.aspect : 9;
  const scale = r4(Math.min(at.box.fill ? h : 0.42, h, at.cap ?? 1, width));
  const y = r4((at.box.top + at.box.bottom) / 2);
  const hold = at.join === "fade" && at.from ? 0.27 : 0;
  // Drift: it settles at 0.88 of its box size and ends at the full size, so the last two sampled frames differ.
  const drift = at.until !== undefined && at.until > hold + 0.4 + 0.8;
  const rest: ProductKey = { t: r4(hold + 0.4), x: at.box.x ?? 0.5, y, scale: drift ? r4(scale * 0.88) : scale, rotation: 0, opacity: 1, yaw: 0, ease: "out" };
  const first: ProductKey = at.from
    ? { ...at.from, t: 0, ease: "linear" }
    : { ...rest, t: 0, scale: r4(Math.min(1.08 * scale, at.box.fill ? 9 : 0.45)), rotation: -6, ease: "linear" };
  return {
    start: at.start,
    image: at.image,
    mode: "cutout",
    keys: [...(hold ? [first, { ...first, t: hold }, rest] : [first, rest]), ...(drift ? [{ ...rest, t: r4(at.until!), scale, ease: "linear" as const }] : [])],
    transition:
      at.join === "flash" ? { kind: "flash", duration: 0 } : at.join === "fade" ? { kind: "fade", duration: 0.27 } : { kind: "cut", duration: 0 },
    background: at.ground,
  };
}
