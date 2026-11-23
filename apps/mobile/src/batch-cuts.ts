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
 * The cut with the brand kit's type family on its texts (a cut is data, so
 * this is a copy); a handwritten text ("script": Kutu, Lookbook) keeps its
 * own face, it is the cut's look. The accent colour has no editorial hook yet.
 * The brand logo goes on the spec with withLogo (native-gate.ts).
 */
export function withKitFont(cut: EditorialCut, kit: Pick<BrandKit, "font"> | null): EditorialCut {
  const font = kit?.font;
  if (!font) return cut;
  const set = <T extends { font: FontStyle }>(text: T): T =>
    text.font === "script" ? text : { ...text, font };
  return {
    ...cut,
    ...(cut.title ? { title: set(cut.title) } : {}),
    ...(cut.sub ? { sub: set(cut.sub) } : {}),
    ...(cut.end ? { end: set(cut.end) } : {}),
  };
}
