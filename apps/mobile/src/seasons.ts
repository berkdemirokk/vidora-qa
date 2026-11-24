/**
 * Seasonal packs (WP8): a pack is an editorial cut plus a dressing (palette,
 * backdrop gradient, hook line, tinted leak, particles, music mood). The
 * "Sezon" shelf lists all packs all year; the one whose date window contains
 * today comes first. Pure, so `seasons.test.mjs` runs it in Node.
 */
import type { PaletteId, ProductText, ProductVideoSpec } from "./product-templates";
import { LIMITS } from "./product-templates.ts";
import { sprint4Native, textCap } from "./native-gate.ts";
import { nthSunday, seasonalSets } from "./product-catalog.ts";
import { EDITORIAL_CUTS } from "./recipes/editorial.ts";
import { estimateLines, ratioLayout, textHalfHeight } from "./recipes/build.ts";
import type { MoodId } from "./music/moods.ts";

export type SeasonPackId =
  | "yilbasi"
  | "sevgililer"
  | "ramazan"
  | "anneler"
  | "babalar"
  | "karacuma";

export type SeasonPack = {
  id: SeasonPackId;
  tr: string;
  en: string;
  /** The editorial cut the pack dresses. */
  cut: string;
  palette: PaletteId;
  /** Backdrop gradient (also the Sezon card's colours). */
  backdrop: { top: string; bottom: string; glow: string };
  hook: { tr: string; en: string };
  /** Text colour of the hook line. */
  ink: string;
  mood: MoodId;
  /** Tint of the film-burn over the finished frame. */
  leak: string;
  particles: {
    kind: "snow" | "confetti" | "sparkle";
    count: number;
    color: string;
    seed: number;
    speed?: number;
    size?: number;
  };
};

export const SEASON_PACKS: readonly SeasonPack[] = [
  {
    id: "yilbasi",
    tr: "Yılbaşı",
    en: "New Year",
    cut: "signature",
    palette: "emerald",
    backdrop: { top: "#0E3B2E", bottom: "#06150F", glow: "#E8C170" },
    hook: { tr: "Yeni yıla özel", en: "New Year special" },
    ink: "#F6E7BE",
    mood: "balanced",
    leak: "#E8C170",
    particles: { kind: "snow", count: 60, color: "#FFFFFF", seed: 11, speed: 0.8 },
  },
  {
    id: "sevgililer",
    tr: "Sevgililer Günü",
    en: "Valentine's Day",
    cut: "sakin-luks",
    palette: "blush",
    backdrop: { top: "#F4B6C2", bottom: "#B5445E", glow: "#FFD9E0" },
    hook: { tr: "Sevgiliye hediye", en: "A gift for your love" },
    ink: "#FFF4F6",
    mood: "calm",
    leak: "#FF7A99",
    particles: { kind: "sparkle", count: 30, color: "#FFD9E0", seed: 14, speed: 0.7 },
  },
  {
    id: "ramazan",
    tr: "Ramazan ve Bayram",
    en: "Ramadan and Eid",
    cut: "neden",
    palette: "noir",
    backdrop: { top: "#14213D", bottom: "#070B16", glow: "#E8C170" },
    hook: { tr: "Ramazan'a özel", en: "Ramadan special" },
    ink: "#F3E3B3",
    mood: "calm",
    leak: "#E8C170",
    particles: { kind: "sparkle", count: 28, color: "#E8C170", seed: 21, speed: 0.6 },
  },
  {
    id: "anneler",
    tr: "Anneler Günü",
    en: "Mother's Day",
    cut: "kargo",
    palette: "blush",
    backdrop: { top: "#FBD3D9", bottom: "#E58FA0", glow: "#FFF1F3" },
    hook: { tr: "Anneye en güzel hediye", en: "The best gift for mum" },
    ink: "#5A1E2B",
    mood: "calm",
    leak: "#FFB3C1",
    particles: { kind: "confetti", count: 36, color: "#F59DB0", seed: 5, speed: 0.7 },
  },
  {
    id: "babalar",
    tr: "Babalar Günü",
    en: "Father's Day",
    cut: "ritim",
    palette: "ocean",
    backdrop: { top: "#1D4E7A", bottom: "#0A1F33", glow: "#9CC9F0" },
    hook: { tr: "Babaya özel seçimler", en: "Picks for dad" },
    ink: "#EAF4FF",
    mood: "energetic",
    leak: "#6FB1F0",
    particles: { kind: "confetti", count: 30, color: "#9CC9F0", seed: 9, speed: 1 },
  },
  {
    id: "karacuma",
    tr: "Efsane Cuma ve indirim",
    en: "Black Friday and sales",
    cut: "stok",
    palette: "noir",
    backdrop: { top: "#1A1A1A", bottom: "#000000", glow: "#FF4D3D" },
    hook: { tr: "Fırsat bitmeden yakala", en: "Grab it before it ends" },
    ink: "#FFFFFF",
    mood: "energetic",
    leak: "#FF4D3D",
    particles: { kind: "confetti", count: 40, color: "#FF4D3D", seed: 31, speed: 1.2 },
  },
];

export const seasonById = (id: string | null | undefined): SeasonPack | null =>
  SEASON_PACKS.find((p) => p.id === id) ?? null;

/** Pack ids whose date window contains `today` (device calendar), pack order. */
export function activeSeasonIds(today: Date): SeasonPackId[] {
  const at = (today.getMonth() + 1) * 100 + today.getDate(),
    year = today.getFullYear(),
    out = new Set<SeasonPackId>();
  if (at >= 1201 || at === 101) out.add("yilbasi");
  if (at >= 125 && at <= 214) out.add("sevgililer");
  if (at >= 601 && at <= 600 + nthSunday(year, 5, 3)) out.add("babalar");
  // Efsane Cuma, 11.11, Anneler Günü and Ramazan: the catalogue's windows.
  for (const set of seasonalSets(today, "tr")) {
    if (set.id === "blackFriday" || set.id === "singles") out.add("karacuma");
    if (set.id === "mothers") out.add("anneler");
    if (set.id === "ramadan") out.add("ramazan");
  }
  return SEASON_PACKS.filter((p) => out.has(p.id)).map((p) => p.id);
}

/** The Sezon shelf: every pack, the active ones first (never fewer than all six). */
export function seasonShelf(
  today: Date,
): { pack: SeasonPack; active: boolean; testID: string }[] {
  const on = new Set(activeSeasonIds(today));
  return [...SEASON_PACKS]
    .sort((a, b) => Number(on.has(b.id)) - Number(on.has(a.id)))
    .map((pack) => ({ pack, active: on.has(pack.id), testID: "season-" + pack.id }));
}

/** The beat's mood and climax with the pack's mood instead of the cut's. */
export const seasonMusic = <T extends { mood: MoodId }>(
  options: T,
  pack: SeasonPack | null,
): T => (pack ? { ...options, mood: pack.mood } : options);

/** The same words whatever the case and the language's dotted / dotless i. */
const sameWords = (a: string, b: string) => {
  const n = (t: string) => t.trim().toUpperCase().replace(/İ/g, "I");
  return n(a) === n(b);
};

/**
 * What the editorial builder takes from a pack (LOOK-V2 14): the hook line as the kicker, a pill
 * in the pack's colour above the name on frame 0. Spread into EditorialInput; null pack = nothing.
 */
export const seasonKicker = (pack: SeasonPack | null, hookText?: string): { kicker?: string; kickerFill?: string } =>
  pack ? { kicker: hookText ?? pack.hook.tr, kickerFill: pack.leak } : {};

/**
 * The pack's dressing over a built editorial spec: backdrop gradient, tinted
 * leak and particles. The hook line is the builder's kicker pill (seasonKicker);
 * a spec built without it gets the line as a plain text at the top. Existing
 * fields only; with no pack the spec is returned as is. The palette is the
 * caller's (pack.palette goes into the builder's input).
 */
export function dressSpec<T extends ProductVideoSpec>(
  spec: T,
  pack: SeasonPack | null,
  lang: "tr" | "en" = "tr",
  /** The hook already in the app language; the baked-in line follows the UI, not just tr/en. */
  hookText?: string,
): T {
  if (!pack) return spec;
  const d = spec.duration;
  const texts: ProductText[] = [...spec.texts];
  const hook = hookText ?? (lang === "tr" ? pack.hook.tr : pack.hook.en);
  // No text of its own when the spec already says the line (the kicker).
  if (!texts.some((t) => sameWords(t.text, hook)) && texts.length < Math.min(LIMITS.maxTexts, textCap())) {
    // Feed shapes: the cut texts' type factor and the whole box inside FEED_BAND.
    // 9:16 stays at 0.1, above the titles that start at 0.2 (0.14 would touch them).
    const layout = ratioLayout(spec.ratio === "2:3" ? undefined : spec.ratio); // editorial specs are never 2:3
    const size = Math.round(0.06 * layout.text * 10000) / 10000;
    const half = textHalfHeight(estimateLines(hook, size), size, false, layout.tall);
    const y = layout.box ? Math.ceil((layout.top + half) * 10000) / 10000 : 0.1;
    texts.push({
      text: hook,
      start: 0.2,
      end: Math.min(2, d),
      y,
      size,
      weight: "bold",
      color: pack.ink,
      fill: "",
      animation: "rise",
      shadow: 0.6,
    });
  }
  const leaks = [...(spec.leaks ?? [])];
  // From the first scene cut on, and light: the product keeps its colour on frame 0.
  const at = Math.min(spec.scenes?.[1]?.start ?? 0.4, d);
  if (leaks.length < 4 && d - at >= 0.3)
    leaks.push({ start: at, end: Math.min(at + 1.2, d), strength: 0.3, color: pack.leak });
  return {
    ...spec,
    background: { ...spec.background, ...pack.backdrop, floor: false, image: "" },
    // Half as many, larger: confetti, not sensor noise.
    ...(sprint4Native() ? { particles: { ...pack.particles, count: Math.max(1, Math.round(pack.particles.count / 2)), size: 1.4 } } : {}),
    leaks,
    texts,
  };
}

/** Packs name real cuts. */
export const packCutsExist = (): boolean =>
  SEASON_PACKS.every((p) => EDITORIAL_CUTS.some((c) => c.id === p.cut));
