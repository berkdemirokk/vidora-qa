import { EDITORIAL_CUTS, type EditorialCut } from "./recipes/editorial.ts";
import type { BrandKit } from "./brand-kit.ts";
import type { FontStyle } from "./product-templates.ts";

/**
 * Cuts a batch can use: no AI shots exist here, so the cuts that need two
 * (the photo card), three images (the carousel) or the Sprint 4 scenes
 * (before/after, grid) are left out.
 */
export const BATCH_CUTS = EDITORIAL_CUTS.filter(
  (c) => !c.inset && !c.needs && !c.shots.some((x) => x.layout === "carousel"),
);

/**
 * The cut with the brand kit's type family (a cut is data, so this is a copy): `kitFont` is what
 * the builder reads, as the DISPLAY face of the name (recipes/look.ts; a handwritten name, Kutu
 * and Yorum, keeps its own face, it is the cut's look). The cut's older text blocks carry it too.
 * The accent goes in as EditorialInput.brandAccent, the logo on the spec with withLogo (native-gate.ts).
 */
export function withKitFont(cut: EditorialCut, kit: Pick<BrandKit, "font"> | null): EditorialCut {
  const font = kit?.font;
  if (!font) return cut;
  const set = <T extends { font: FontStyle }>(text: T): T =>
    text.font === "script" ? text : { ...text, font };
  return {
    ...cut,
    kitFont: font,
    ...(cut.title ? { title: set(cut.title) } : {}),
    ...(cut.sub ? { sub: set(cut.sub) } : {}),
    ...(cut.end ? { end: set(cut.end) } : {}),
  };
}
