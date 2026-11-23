"""Works out the `quality` the native cut-out would report for the bundled sample.

    python tools/sample_cutout_quality.py            # print the numbers
    python tools/sample_cutout_quality.py --check    # also compare with the app

The app's bundled cut-out (apps/mobile/assets/sample-product-cutout.png) is used
when the on-device cut-out fails. It must look to the rest of the app exactly
like a native result: {uri, width, height, quality}. `quality` is what
`ProductImages.quality(cutout:photo:)` returns in
apps/mobile/modules/karevia-editor/ios/KareviaProductModule.swift; this script
repeats that function in Python, step by step, for the PNG and the photo
(apps/mobile/assets/sample-product.jpg):

sharpness
    The cut-out is drawn at scale min(1, 512 / longest side) (here 202 x 512)
    into a premultiplied RGBA buffer. Over every pixel whose alpha and whose
    four neighbours' alpha are all >= 242, the 4-neighbour Laplacian of the
    Rec. 709 luma (0.2126 R + 0.7152 G + 0.0722 B, on 0..255 values) is taken;
    sharpness is its population variance (sum of squares / n - mean^2). Fewer
    than 500 such pixels give -1. The app only logs it ("blurry" is hidden).

brightness
    The whole photo (as decoded upright, at most 2048 px, never enlarged; the
    sample has no EXIF rotation, so 1080 x 1440) is drawn at scale
    min(1, 128 / longest side) (here 96 x 128). brightness = sum(luma x alpha) /
    sum(alpha) / 255 over the premultiplied pixels, i.e. the mean luma of the
    opaque photo, 0...1. (Native uses it only when at least 5 % is opaque.)

Caveat: Core Graphics' "medium" interpolation is not available here, so the
down-scaling is done with Pillow filters; every filter is printed and the
value used is the BILINEAR one (a triangle filter scaled to the reduction,
the closest of Pillow's to Core Graphics' medium). sharpness depends a little
on the filter; brightness does not. The values are estimates of what an
iPhone reports, and only brightness (the "dark" hint, below 0.2) and the
size (the "small" hint, below 600 px) can change anything the user sees.

Re-run whenever the sample photo or the cut-out changes, then copy the two
numbers into SAMPLE_CUTOUT.quality in apps/mobile/src/sample-cutout.ts.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "apps" / "mobile" / "assets"
CUTOUT = ASSETS / "sample-product-cutout.png"
PHOTO = ASSETS / "sample-product.jpg"
CONSTANTS = ROOT / "apps" / "mobile" / "src" / "sample-cutout.ts"

FILTERS = {
    "BOX": Image.Resampling.BOX,
    "BILINEAR": Image.Resampling.BILINEAR,
    "BICUBIC": Image.Resampling.BICUBIC,
    "LANCZOS": Image.Resampling.LANCZOS,
}
USED = "BILINEAR"


def premultiplied_resize(image: Image.Image, size: tuple[int, int], resample) -> np.ndarray:
    """RGBA bytes of `image` drawn at `size` into a premultiplied buffer."""
    rgba = np.asarray(image.convert("RGBA"), dtype=np.float64)
    alpha = rgba[..., 3:4] / 255.0
    pre = np.concatenate([rgba[..., :3] * alpha, rgba[..., 3:4]], axis=2)
    channels = []
    for c in range(4):
        plane = Image.fromarray(pre[..., c].astype(np.float32))
        channels.append(np.asarray(plane.resize(size, resample), dtype=np.float64))
    return np.clip(np.rint(np.stack(channels, axis=2)), 0, 255)


def luma(px: np.ndarray) -> np.ndarray:
    return 0.2126 * px[..., 0] + 0.7152 * px[..., 1] + 0.0722 * px[..., 2]


def sharpness(cutout: Image.Image, resample) -> float:
    longest = max(cutout.width, cutout.height)
    scale = min(1.0, 512 / max(1, longest))
    size = (max(1, round(cutout.width * scale)), max(1, round(cutout.height * scale)))
    px = premultiplied_resize(cutout, size, resample)
    if size[0] < 3 or size[1] < 3:
        return -1.0
    y = luma(px)
    a = px[..., 3]
    solid = a >= 242
    inner = solid[1:-1, 1:-1] & solid[:-2, 1:-1] & solid[2:, 1:-1] & solid[1:-1, :-2] & solid[1:-1, 2:]
    lap = 4 * y[1:-1, 1:-1] - y[:-2, 1:-1] - y[2:, 1:-1] - y[1:-1, :-2] - y[1:-1, 2:]
    values = lap[inner]
    if values.size < 500:
        return -1.0
    mean = values.mean()
    return float(max(0.0, (values**2).mean() - mean * mean))


def brightness(photo: Image.Image, resample) -> float:
    longest = max(photo.width, photo.height)
    scale = min(1.0, 128 / max(1, longest))
    size = (max(1, round(photo.width * scale)), max(1, round(photo.height * scale)))
    px = premultiplied_resize(photo, size, resample)
    alpha_sum = px[..., 3].sum()
    if alpha_sum / (255 * size[0] * size[1]) < 0.05:
        return 0.5
    return float(luma(px).sum() / alpha_sum)


def main() -> int:
    cutout = Image.open(CUTOUT)
    photo = Image.open(PHOTO)
    if cutout.mode != "RGBA":
        print(f"cut-out is {cutout.mode}, expected RGBA")
        return 1
    print(f"cut-out {cutout.width} x {cutout.height}, {CUTOUT.stat().st_size} bytes")
    print(f"photo   {photo.width} x {photo.height}")
    results = {}
    for name, resample in FILTERS.items():
        results[name] = (sharpness(cutout, resample), brightness(photo, resample))
        print(f"  {name:9s} sharpness {results[name][0]:9.3f}  brightness {results[name][1]:.5f}")
    used_sharp, used_bright = results[USED]
    print()
    print(f"used ({USED}): sharpness {used_sharp:.1f}, brightness {used_bright:.3f}")
    print(f"paste into SAMPLE_CUTOUT.quality: {{ sharpness: {used_sharp:.1f}, brightness: {used_bright:.3f} }}")
    if "--check" in sys.argv:
        source = CONSTANTS.read_text(encoding="utf-8")
        found = re.search(r"sharpness:\s*([-0-9.]+),\s*brightness:\s*([-0-9.]+)", source)
        if not found:
            print("no quality constants found in sample-cutout.ts")
            return 1
        have = (float(found.group(1)), float(found.group(2)))
        ok = abs(have[0] - round(used_sharp, 1)) < 0.05 and abs(have[1] - round(used_bright, 3)) < 0.0005
        print("constants in the app:", have, "OK" if ok else "DIFFER")
        return 0 if ok else 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
