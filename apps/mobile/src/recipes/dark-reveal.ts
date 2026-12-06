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
  watermark: boolean;
}): ProductVideoSpec {
  const { cutout, audioUri } = input;
  const title = input.title?.trim().replace(/\s+/gu, " ").slice(0, 42);
  // Reserve side margins even on the detail cut, including broad bottles.
  const scale = Math.min(0.51, ((9 / 16) * 0.66 * cutout.height) / cutout.width);
  const bottleWidth = (scale * cutout.width * 16) / (cutout.height * 9);
  const detailZoom = Math.min(2.08, 0.86 / bottleWidth);
  const { reveal, hero, detail, end } = DARK_REVEAL.openings;
  return {
    product: cutout.uri,
    cinematic: {
      preset: DARK_REVEAL.id,
      beam: 0.66,
      rearFog: 0.42,
      frontFog: 0.21,
      dust: 0.30,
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
      key(0, 0.5, scale * 0.80, 0.74),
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
    reflection: true,
    sweeps: [],
    sparkles: null,
    texts: title
      ? [
          {
            text: title,
            start: end + 0.1,
            end: 10,
            y: 0.16,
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
      reflectionStrength: 0.26,
    },
  };
}
