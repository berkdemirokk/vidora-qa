import type { ProductKey, ProductVideoSpec } from "../product-templates";

export const DARK_REVEAL = {
  id: "dark-reveal",
  title: "Dark Reveal",
  category: "perfume",
  duration: 10,
  previewSeconds: [4.5, 6.8, 9],
  openings: { reveal: 1.5, hero: 3.5, detail: 6, end: 8 },
} as const;

/** Preserve the 2D source across shots, with a grounded bottle during the push. */
function key(t: number, x: number, scale: number, base: number): ProductKey {
  return {
    t,
    x,
    y: base - scale / 2,
    scale,
    rotation: 0,
    opacity: 1,
    yaw: 0,
    ease: "inOut",
  };
}

/** Use native atmosphere for the reveal while the PNG remains the product layer. */
export function buildDarkReveal(input: {
  cutout: { uri: string; width: number; height: number };
  audioUri: string;
  title?: string;
  original?: boolean;
  watermark: boolean;
}): ProductVideoSpec {
  const { cutout, audioUri } = input;
  // A single 42-character line would shrink to fine print. Break only at a word boundary.
  let title = (input.title ?? "").trim().replace(/\s+/gu, " ").slice(0, 42).replace(/[\uD800-\uDBFF]$/u, "").trim();
  if (title.length > 22) {
    const spaces = [...title.matchAll(/ /gu)].map(m => m.index);
    const middle = title.length / 2;
    const split = spaces.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
    if (split !== undefined) title = title.slice(0, split) + "\n" + title.slice(split + 1);
  }
  // Reserve side margins even on the detail cut, including broad bottles.
  const scale = Math.min(
    0.51,
    ((9 / 16) * 0.66 * cutout.height) / cutout.width,
  );
  const bottleWidth = (scale * cutout.width * 16) / (cutout.height * 9);
  const detailZoom = Math.min(2.08, 0.86 / bottleWidth);
  const { reveal, hero, detail, end } = DARK_REVEAL.openings;
  const spec: ProductVideoSpec = {
    product: cutout.uri,
    cinematic: {
      preset: DARK_REVEAL.id,
      beam: 0.47,
      rearFog: 0.27,
      frontFog: 0.13,
      dust: 0.3,
    },
    quality: "1080p",
    ratio: "9:16",
    duration: DARK_REVEAL.duration,
    fps: 30,
    bitrate: "high",
    background: {
      top: "#090B10",
      bottom: "#17161A",
      glow: "#26323C",
      floor: true,
      image: "",
      imageX: 0,
      imageWidth: 1,
    },
    camera: { zoomFrom: 1, zoomTo: 1 },
    keys: [
      key(0, 0.5, scale * 0.8, 0.74),
      key(reveal, 0.5, scale * 0.83, 0.74),
      key(hero, 0.5, scale * 0.95, 0.74),
      key(detail, 0.5, scale, 0.74),
      key(end, 0.5, scale * 0.97, 0.74),
      key(10, 0.5, scale * 0.97, 0.74),
    ],
    shots: [
      { t: detail, zoom: detailZoom, focusX: 0, focusY: -0.25 },
      { t: end, zoom: 1, focusX: 0, focusY: 0 },
    ],
    shadow: true,
    shadowStyle: "contact",
    reflection: false,
    sweeps: [],
    sparkles: null,
    texts: title
      ? [
          {
            text: title,
            start: end + 0.1,
            end: 10,
            y: title.includes("\n") ? 0.14 : 0.16,
            size: 0.053,
            weight: "regular",
            color: "#F4DFCC",
            fill: "",
            animation: "fade",
            tracking: 0.065,
            fitWidth: 0.76,
          },
        ]
      : [],
    watermark: input.watermark,
    music: { uri: audioUri, volume: 1 },
    relief: 0,
    look: {
      grain: 0.05,
      vignette: 0.29,
      sceneBlur: 0,
      parallax: 0.6,
      harmonize: 0,
      edge: 0,
    },
  };
  if (!input.original) return spec;

  // A full photograph gets its own edit. Never pass an opaque rectangle to
  // the silhouette renderer or crop a guessed mask into a product.
  const height = Math.min(
    0.63,
    ((9 / 16) * 0.9 * cutout.height) / cutout.width,
  );
  const portrait = (
    start: number,
    length: number,
    from: number,
    to: number,
  ) => ({
    start,
    image: cutout.uri,
    mode: "cutout" as const,
    background: { ...spec.background, floor: false },
    keys: [
      key(0, 0.5, height * from, 0.54 + (height * from) / 2),
      key(length, 0.5, height * to, 0.54 + (height * to) / 2),
    ],
    transition: { kind: "blur" as const, duration: 0.28 },
  });
  const closeup = (start: number, y: number, from: number, to: number) => ({
    start,
    image: cutout.uri,
    mode: "photo" as const,
    keys: [
      { ...key(0, 0.5, from, 0), y },
      { ...key(start === 0 ? reveal : 2, 0.5, to, 0), y: 0.5 },
    ],
    transition: { kind: "cut" as const, duration: 0 },
  });
  return {
    ...spec,
    cinematic: undefined,
    shots: [],
    shadow: false,
    scenes: [
      { ...closeup(0, 0.38, 1.45, 1.18), shade: 0.48 },
      closeup(reveal, 0.54, 1, 1.12),
      portrait(hero, detail - hero, 0.91, 1),
      closeup(detail, 0.42, 1.16, 1.43),
      portrait(end, 10 - end, 1, 0.97),
    ],
  };
}
