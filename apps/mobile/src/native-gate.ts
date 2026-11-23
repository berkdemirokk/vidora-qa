import { ratioHeight, textHeight, textWidth, type ProductLogo, type ProductVideoSpec } from "./product-templates.ts";

/**
 * Sprint 4 native features (split and grid scenes, karusel v2, logo,
 * particles, 12 texts / 4 insets). A binary from before them rejects such a
 * spec, and an OTA can reach it, so every opt-in goes through this gate.
 * product.ts turns it on when the native module says it has them; pure code
 * and tests leave it off unless they call `setSprint4Native(true)`.
 */
let sprint4 = false;
export const setSprint4Native = (on: boolean): void => {
  sprint4 = on;
};
export const sprint4Native = (): boolean => sprint4;

/** Texts a builder may emit: 12 with the new native build, else the old 6. */
export const textCap = (): number => (sprint4 ? 12 : 6);

/** The brand logo in the bottom-left corner (clear of the top lockup and of the watermark). */
export const BRAND_LOGO = { corner: "bl", size: 0.18, opacity: 1 } as const;

/**
 * The spec with the brand logo, or as is without a logo file, a multi-scene spec or the new native build.
 * `size` is the logo's pixel size (the brand kit stores it when the logo is picked).
 */
export function withLogo<T extends ProductVideoSpec>(
  spec: T,
  uri: string | null | undefined,
  size?: { width: number; height: number } | null,
): T {
  if (!uri || !sprint4 || !spec.scenes?.length) return spec;
  // The bottom-left corner holds the kanit proof card, the before/after caution line and the grid price pills.
  if (spec.insets?.length || spec.scenes.some((s) => s.mode === "split" || s.mode === "grid")) return spec;
  // Feed shapes re-band low titles into the logo's corner: no logo when a text box meets it.
  // The logo's real box; a kit saved before its size was stored counts as a square logo.
  const aspect = size && size.width > 0 && size.height > 0 ? size.height / size.width : 1;
  const ratio = spec.ratio ?? "9:16";
  const hw = ratioHeight(ratio);
  // Swift: w = size * W, h = w * aspect, both scaled down when h > 0.25 H.
  const fit = Math.min(1, (0.25 * hw) / (BRAND_LOGO.size * aspect));
  const bottom = 1 - (2.4 * 0.045) / hw; // Swift: H - 2.4 * 0.045 W
  const top = bottom - (BRAND_LOGO.size * aspect * fit) / hw;
  const right = 0.06 + BRAND_LOGO.size * fit;
  const hits = spec.texts.some((t) => {
    if (t.end - t.start <= 0.1) return false; // one-frame flash letters (doruk) cover the frame on purpose
    const half = textHeight(t, ratio) / 2;
    return (t.x ?? 0.5) - textWidth(t) / 2 < right && t.y + half > top && t.y - half < bottom;
  });
  if (hits) return spec;
  const logo: ProductLogo = { uri, ...BRAND_LOGO };
  return { ...spec, logo };
}
