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

/**
 * LOOK V2 native additions (LOOK-V2.md 16), each on its own name so one can be dropped alone:
 * "textTiming" (enter, exitDuration, noShadow, stamp, 24 texts), "shapes" (shapes[], background.panel),
 * "shake" (shakes[], strikeIn), "palette" (productPalette), "fade" (transition "fade", scene bleed), "productCrop" (cut-out scene productCrop), "photo3d" (depth scene shot3d: camera arc around the product).
 * product.ts sets the list the native module reports (look2Features); a binary without that
 * function gets none of these fields. Pure code and tests leave it empty unless they call setLook2Native.
 */
export type Look2Cap = "textTiming" | "shapes" | "shake" | "palette" | "fade" | "productCrop" | "photo3d";
let look2Caps: ReadonlySet<string> = new Set();
export const setLook2Native = (caps: readonly string[] | null | undefined): void => {
  look2Caps = new Set(Array.isArray(caps) ? caps.filter((c) => typeof c === "string") : []);
};
/** True when the binary draws LOOK V2 addition `cap`. They build on the Sprint 4 fields: never without them. */
export const look2 = (cap: Look2Cap): boolean => sprint4 && look2Caps.has(cap);

/** Texts a builder may emit: 24 with the LOOK V2 build, 12 with the Sprint 4 one, else the old 6. */
export const textCap = (): number => (look2("textTiming") ? 24 : sprint4 ? 12 : 6);

/**
 * The brand logo in the top-left corner (LOOK-V2 8.5): Swift draws it from x 0.06 W, y 0.08 H, and
 * the editorial builder starts its name stacks under it (EditorialInput.logo).
 */
export const BRAND_LOGO = { corner: "tl", size: 0.11, opacity: 1 } as const;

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
  // No logo when a text box meets its corner (a spec built without `logo`, a name too tall for the band).
  // The logo's real box; a kit saved before its size was stored counts as a square logo.
  const aspect = size && size.width > 0 && size.height > 0 ? size.height / size.width : 1;
  const ratio = spec.ratio ?? "9:16";
  const hw = ratioHeight(ratio);
  // Swift: w = size * W, h = w * aspect, both scaled down when h > 0.25 H.
  const fit = Math.min(1, (0.25 * hw) / (BRAND_LOGO.size * aspect));
  const top = Math.max(0.045 / hw, 0.08); // Swift: max(0.045 W, 0.08 H)
  const bottom = top + (BRAND_LOGO.size * aspect * fit) / hw;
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
