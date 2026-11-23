"""Generates Vidora's bundled studio backdrops (surfaces a product stands on).

    python tools/make_backdrops.py            # all backdrops
    python tools/make_backdrops.py marble-white oak   # only these

Writes apps/mobile/assets/backdrops/<id>.jpg (1296 x 2304, 9:16) and
apps/mobile/assets/backdrops/thumbs/<id>.jpg (300 x 400: the lower three
quarters of the image, so a picker tile shows the surface material).

Everything is computed here from noise functions (no photos, no AI images),
so the pictures carry no third-party rights and work offline in the app.

Geometry shared by every backdrop (fractions of the 9:16 height):
  - the surface meets the wall at SURFACE_Y (0.62),
  - the product's base is expected at 0.78 (see productPlacement in
    apps/mobile/src/cloud-rules.ts), i.e. on the surface, in front of the wall.
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

W, H = 1296, 2304
SURFACE_Y = 0.62  # where the surface meets the wall
EYE_Y = 0.36  # vanishing line of the surface (camera slightly above the product)
OUT = Path(__file__).resolve().parent.parent / "apps" / "mobile" / "assets" / "backdrops"

F32 = np.float32


def lattice(seed: int) -> np.ndarray:
    return np.random.default_rng(seed).random((256, 256)).astype(F32)


def vnoise(u: np.ndarray, v: np.ndarray, g: np.ndarray) -> np.ndarray:
    """Smooth value noise in 0..1."""
    ui = np.floor(u).astype(np.int64)
    vi = np.floor(v).astype(np.int64)
    fu = (u - ui).astype(F32)
    fv = (v - vi).astype(F32)
    su = fu * fu * (3 - 2 * fu)
    sv = fv * fv * (3 - 2 * fv)
    a = g[vi & 255, ui & 255]
    b = g[vi & 255, (ui + 1) & 255]
    c = g[(vi + 1) & 255, ui & 255]
    d = g[(vi + 1) & 255, (ui + 1) & 255]
    return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv


def fbm(u, v, g, octaves=5, base=1.0, foot=None, gain=0.5):
    """Fractal noise in about -0.5..0.5. `foot` is the size of one output pixel
    in (u, v) units: octaves finer than a pixel fade out (no shimmer far away)."""
    total = np.zeros_like(u, dtype=F32)
    amp, f, norm = 0.5, base, 0.0
    for i in range(octaves):
        n = vnoise(u * f + 17.3 * i, v * f + 9.1 * i, g) - 0.5
        if foot is not None:
            n = n * np.clip(1.5 - foot * f * 2.0, 0.0, 1.0)
        total += amp * n
        norm += amp
        amp *= gain
        f *= 2.0
    return total / norm


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t


def rgb(c):
    return np.array(c, dtype=F32) / 255.0


# --------------------------------------------------------------- surfaces --
# Each returns an (h, w, 3) float image in 0..1 for surface coordinates (u, v)
# where 1 unit is the width of the surface at its near edge.


def open_lines(t: np.ndarray) -> np.ndarray:
    """1 where the field `t` runs steadily, 0 near its local extrema.

    Vein lines are level lines of a warped field; around an extremum a level
    line closes into a small ring, which reads as a bubble on the stone.
    """
    gy, gx = np.gradient(t)
    slope = np.hypot(gx, gy)
    typical = np.median(slope, axis=1, keepdims=True) + 1e-9
    return smoothstep(0.45, 0.95, slope / typical)


def marble(u, v, foot, seed, base, vein, strength, sparse):
    g = lattice(seed)
    warp = fbm(u * 1.1, v * 1.1, g, 5, foot=foot) * 2.6
    t1 = u * 1.25 + v * 0.8 + warp
    veins = (1.0 - np.abs(np.sin(np.pi * t1))) ** sparse * open_lines(t1)
    warp2 = fbm(u * 2.3 + 40, v * 2.3 + 11, g, 4, foot=foot) * 2.2
    t2 = u * -2.1 + v * 2.6 + warp2
    fine = (1.0 - np.abs(np.sin(np.pi * t2))) ** (sparse * 1.8) * open_lines(t2)
    # Veins fade in and out along their length.
    presence = smoothstep(-0.12, 0.22, fbm(u * 0.8 + 7, v * 0.8 + 3, g, 3, foot=foot))
    amount = np.clip(veins * presence * strength + fine * strength * 0.35, 0, 1)
    cloud = fbm(u * 0.9 + 3, v * 0.9 + 5, g, 4, foot=foot)
    col = rgb(base)[None, None, :] * (1.0 + cloud[..., None] * 0.07)
    return mix(col, rgb(vein)[None, None, :], amount[..., None])


def travertine(u, v, foot, seed):
    g = lattice(seed)
    bands = fbm(u * 0.35, v * 5.5, g, 5, foot=foot)
    fine = fbm(u * 3.0, v * 22.0, g, 3, foot=foot)
    col = rgb((219, 203, 178))[None, None, :] * (1.0 + bands[..., None] * 0.22 + fine[..., None] * 0.06)
    pores = vnoise(u * 26.0, v * 70.0, g) * np.clip(1.5 - foot * 70 * 2, 0, 1)
    hole = smoothstep(0.86, 0.94, pores) * smoothstep(-0.05, 0.1, bands)
    return col * (1.0 - hole[..., None] * 0.14)


def wood(u, v, foot, seed, light, dark, plank=0.36):
    g = lattice(seed)
    # Planks run left to right; each has its own tone and grain offset.
    row = np.floor(v / plank)
    tone = vnoise(row * 7.13 + 3.1, row * 1.7 + 0.5, g) - 0.5
    shift = vnoise(row * 3.7 + 11.0, row * 5.3, g) * 40.0
    uu = u + shift
    grain = fbm(uu * 0.9, v * 34.0, g, 4, foot=foot)
    rings = np.sin((v * 46.0 + fbm(uu * 0.7, v * 3.0, g, 3, foot=foot) * 26.0)) * np.clip(1.5 - foot * 46 * 0.6, 0, 1)
    k = 0.5 + tone * 0.55 + grain * 0.55 + rings * 0.07
    col = mix(rgb(dark)[None, None, :], rgb(light)[None, None, :], np.clip(k, 0, 1)[..., None])
    # Thin dark seams between planks (only where a pixel can resolve them).
    edge = np.abs((v / plank) - np.round(v / plank)) * plank
    seam = 1.0 - smoothstep(0.0, np.maximum(foot * 1.2, 0.0025), edge)
    return col * (1.0 - seam[..., None] * 0.45)


def concrete(u, v, foot, seed):
    g = lattice(seed)
    big = fbm(u * 0.9, v * 0.9, g, 5, foot=foot)
    mid = fbm(u * 6.0 + 9, v * 6.0 + 2, g, 4, foot=foot)
    speck = vnoise(u * 120.0, v * 120.0, g) * np.clip(1.5 - foot * 120 * 2, 0, 1)
    k = 1.0 + big * 0.16 + mid * 0.08 - smoothstep(0.86, 0.96, speck) * 0.10
    return rgb((176, 174, 169))[None, None, :] * k[..., None]


def terrazzo(u, v, foot, seed):
    g = lattice(seed)
    rng = np.random.default_rng(seed)
    palette = np.array(
        [(196, 122, 96), (150, 166, 142), (214, 178, 108), (86, 84, 88), (226, 190, 180), (120, 138, 160)],
        dtype=F32,
    ) / 255.0
    scale = 15.0
    cu, cv = u * scale, v * scale
    iu, iv = np.floor(cu), np.floor(cv)
    best = np.full(u.shape, 9.0, dtype=F32)
    best_id = np.zeros(u.shape, dtype=np.int64)
    best_r = np.zeros(u.shape, dtype=F32)
    jitter = rng.random((64, 64, 4)).astype(F32)
    for dv in (-1, 0, 1):
        for du in (-1, 0, 1):
            ju = (iu + du).astype(np.int64) & 63
            jv = (iv + dv).astype(np.int64) & 63
            j = jitter[jv, ju]
            px = iu + du + j[..., 0]
            py = iv + dv + j[..., 1]
            # Chips are slightly elongated at a per-chip angle.
            ang = j[..., 2] * np.pi
            dx, dy = cu - px, cv - py
            rx = dx * np.cos(ang) + dy * np.sin(ang)
            ry = -dx * np.sin(ang) + dy * np.cos(ang)
            dist = np.sqrt((rx * 1.0) ** 2 + (ry * 1.7) ** 2)
            closer = dist < best
            best = np.where(closer, dist, best)
            best_id = np.where(closer, ((ju * 31 + jv * 17) % len(palette)), best_id)
            best_r = np.where(closer, 0.10 + j[..., 3] * 0.24, best_r)
    soft = np.maximum(foot * scale * 1.5, 0.02)
    chip = 1.0 - smoothstep(best_r - soft, best_r + soft, best)
    base = rgb((238, 233, 224))[None, None, :] * (1.0 + fbm(u * 3, v * 3, g, 3, foot=foot)[..., None] * 0.05)
    return mix(base, palette[best_id], chip[..., None] * 0.78)


def linen(u, v, foot, seed):
    g = lattice(seed)
    freq = 150.0
    fade = np.clip(1.5 - foot * freq * 0.7, 0, 1)
    wob = fbm(u * 5, v * 5, g, 3, foot=foot) * 1.4
    warp = np.sin((u * freq + wob) * np.pi * 2)
    weft = np.sin((v * freq + wob) * np.pi * 2)
    weave = (warp * weft) * 0.06 * fade
    slub = fbm(u * 2.0, v * 60.0, g, 3, foot=foot) * 0.03 + fbm(u * 60.0, v * 2.0, g, 3, foot=foot) * 0.03
    folds = fbm(u * 1.2 + 4, v * 1.2 + 8, g, 3, foot=foot) * 0.10
    return rgb((224, 213, 196))[None, None, :] * (1.0 + weave + slub + folds)[..., None]


def plain(u, v, foot, seed, color):
    g = lattice(seed)
    return rgb(color)[None, None, :] * (1.0 + fbm(u * 2.0, v * 2.0, g, 3, foot=foot)[..., None] * 0.025)


# ---------------------------------------------------------------- backdrops --

BACKDROPS = {
    # id: (surface function, wall colour, gloss, seamless paper sweep?)
    "marble-white": (lambda u, v, f: marble(u, v, f, 11, (243, 241, 237), (150, 153, 160), 0.55, 9.0), (233, 228, 220), 0.30, False),
    "marble-black": (lambda u, v, f: marble(u, v, f, 23, (26, 26, 29), (214, 205, 188), 0.80, 14.0), (52, 49, 47), 0.42, False),
    "travertine": (lambda u, v, f: travertine(u, v, f, 31), (229, 217, 199), 0.10, False),
    "oak": (lambda u, v, f: wood(u, v, f, 41, (214, 182, 138), (176, 138, 96)), (234, 230, 223), 0.12, False),
    "walnut": (lambda u, v, f: wood(u, v, f, 53, (124, 86, 58), (62, 40, 28)), (86, 80, 72), 0.18, False),
    "concrete": (lambda u, v, f: concrete(u, v, f, 61), (206, 204, 200), 0.05, False),
    "terrazzo": (lambda u, v, f: terrazzo(u, v, f, 71), (233, 207, 198), 0.22, False),
    "linen": (lambda u, v, f: linen(u, v, f, 83), (218, 205, 186), 0.0, False),
    "paper-blush": (lambda u, v, f: plain(u, v, f, 91, (236, 206, 198)), (236, 206, 198), 0.0, True),
    "paper-sage": (lambda u, v, f: plain(u, v, f, 93, (190, 201, 182)), (190, 201, 182), 0.0, True),
    "paper-sand": (lambda u, v, f: plain(u, v, f, 95, (224, 210, 188)), (224, 210, 188), 0.0, True),
    "paper-night": (lambda u, v, f: plain(u, v, f, 97, (30, 36, 54)), (30, 36, 54), 0.0, True),
}


def render(name: str) -> Image.Image:
    surface_fn, wall_color, gloss, seamless = BACKDROPS[name]
    ys, xs = np.mgrid[0:H, 0:W].astype(F32)
    y_s = SURFACE_Y * H
    y_e = EYE_Y * H
    g = lattice(hash(name) % 1000 + 7)

    # --- wall: matte paint with slight unevenness and a soft key light
    uw, vw = xs / W, ys / W
    wall = rgb(wall_color)[None, None, :] * (
        1.0 + fbm(uw * 3.0, vw * 3.0, g, 4)[..., None] * 0.035 + fbm(uw * 90.0, vw * 90.0, g, 2)[..., None] * 0.012
    )
    key = np.exp(-(((xs - 0.36 * W) / (0.60 * W)) ** 2 + ((ys - 0.30 * H) / (0.42 * H)) ** 2))
    wall = wall * (0.84 + 0.24 * key)[..., None]

    # --- surface in perspective: depth grows towards the wall
    dy = np.maximum(ys - y_e, 1.0)
    z = (H - y_e) / dy  # 1 at the near edge
    u = (xs - W / 2) / W * z
    v = z * 1.15
    foot = z / W * (1.0 + (z * (H - y_e)) / dy * 0.25)  # wider towards the wall
    surf = surface_fn(u, v, foot.astype(F32))
    pool = np.exp(-(((xs - 0.5 * W) / (0.62 * W)) ** 2 + ((ys - 0.80 * H) / (0.24 * H)) ** 2))
    surf = surf * (0.80 + 0.30 * pool)[..., None]

    if gloss > 0:
        # Polished surfaces mirror the wall at grazing angles (strongest at the back).
        rows = np.clip(np.round(y_s - 1 - (ys[:, 0] - y_s) * 0.9), 0, H - 1).astype(np.int64)
        mirror = wall[rows]
        mirror_img = Image.fromarray((np.clip(mirror, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(14))
        mirror = np.asarray(mirror_img).astype(F32) / 255.0
        t = np.clip((ys - y_s) / (H - y_s), 0, 1)
        fres = (1.0 - t) ** 2.2 * gloss
        surf = mix(surf, mirror, fres[..., None])

    if seamless:
        # Paper sweep: wall and floor are one sheet; only a soft bend shows.
        bend = np.exp(-(((ys - y_s) / (0.055 * H)) ** 2))
        img = mix(wall, surf, smoothstep(y_s - 0.07 * H, y_s + 0.07 * H, ys)[..., None]) * (1.0 - 0.06 * bend)[..., None]
    else:
        img = np.where((ys >= y_s)[..., None], surf, wall)
        # Contact darkening where the surface meets the wall.
        above = np.clip((y_s - ys) / (0.030 * H), 0, 1)
        below = np.clip((ys - y_s) / (0.016 * H), 0, 1)
        occl = np.where(ys < y_s, 1.0 - 0.16 * (1 - above) ** 2, 1.0 - 0.20 * (1 - below) ** 2)
        img = img * occl[..., None]

    # --- gentle vignette
    r2 = ((xs - W / 2) / (W * 0.75)) ** 2 + ((ys - H * 0.55) / (H * 0.75)) ** 2
    img = img * (1.0 - 0.10 * np.clip(r2, 0, 1.5))[..., None]

    sharp = Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8))
    # --- depth of field: the wall and the far surface are soft, the area the
    # product stands on is sharp, the very front is slightly soft again.
    soft = sharp.filter(ImageFilter.GaussianBlur(7))
    yy = ys[:, 0] / H
    amount = np.maximum(1.0 - smoothstep(SURFACE_Y - 0.01, SURFACE_Y + 0.10, yy), smoothstep(0.90, 1.0, yy) * 0.7)
    mask = Image.fromarray((np.repeat(amount[:, None], W, axis=1) * 255).astype(np.uint8))
    return Image.composite(soft, sharp, mask)


def main() -> None:
    names = sys.argv[1:] or list(BACKDROPS)
    (OUT / "thumbs").mkdir(parents=True, exist_ok=True)
    for name in names:
        image = render(name)
        image.save(OUT / f"{name}.jpg", "JPEG", quality=88, optimize=True)
        thumb = image.crop((0, H - W * 4 // 3, W, H)).resize((300, 400), Image.LANCZOS)
        thumb.save(OUT / "thumbs" / f"{name}.jpg", "JPEG", quality=84)
        print(name, (OUT / f"{name}.jpg").stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
