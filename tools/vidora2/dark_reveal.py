"""Render an off-device, deterministic Dark Reveal art-direction reference."""

import argparse
import math
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

SIZE = 1080, 1920
STAGE = 270, 480
FPS = 30
DURATION = 10
FONTS = Path("/usr/share/fonts/truetype/dejavu")
X, Y = np.meshgrid(
    np.linspace(-0.5, 0.5, STAGE[0], dtype=np.float32),
    np.linspace(0, 1, STAGE[1], dtype=np.float32),
)
PETROL = np.array([41, 83, 103], dtype=np.float32)
SILVER = np.array([79, 117, 130], dtype=np.float32)
COPPER = np.array([131, 97, 64], dtype=np.float32)


def ease(start, end, t):
    p = max(0, min(1, (t - start) / (end - start)))
    return p * p * (3 - 2 * p)


def gaussian(x):
    return np.exp(-x * x)


def stage(t, hero_x, floor, exposure, macro):
    mist = (
        0.50 + 0.21 * np.sin(21 * X + 32 * Y + t * 1.8)
        + 0.14 * np.cos(45 * X - 54 * Y - t * 1.1)
        + 0.10 * np.sin(72 * X + 23 * Y - t * 2.5)
    )
    glow = gaussian((X + 0.10 - 0.03 * t) / 0.44) * gaussian((Y - 0.43) / 0.26)
    backlight = gaussian((X - 0.30 * (0.6 - Y)) / (0.07 + Y * 0.23))
    beam = backlight * gaussian((Y - 0.34) / 0.31) * mist
    ground_edge = np.clip((Y - floor + 0.014) / 0.035, 0, 1)
    ground = (
        ground_edge * ground_edge * (3 - 2 * ground_edge)
        * gaussian((Y - floor) / 0.14)
        * gaussian((X - hero_x - 0.06) / 0.42)
    )
    foot = gaussian((X - hero_x) / 0.24) * gaussian((Y - floor) / 0.009)
    smoke = gaussian((Y - floor + 0.025 + 0.029 * np.sin(X * 10 - t)) / 0.067)
    light = (
        np.array([6, 12, 17], dtype=np.float32)
        + glow[..., None] * PETROL * (0.14 + 0.24 * exposure)
        + beam[..., None] * SILVER * (0.08 + 0.27 * exposure)
        + ground[..., None] * SILVER * (0.10 + 0.28 * exposure)
        + (smoke * mist)[..., None] * SILVER * 0.15 * exposure
        - foot[..., None] * PETROL * 0.09 * exposure
    )
    sweep = ease(3.25, 3.55, t) * (1 - ease(4.1, 5.3, t))
    light += (
        gaussian((X - 0.21 + 0.16 * (t - 3.5)) / 0.50)
        * gaussian((Y - 0.43) / 0.4)
    )[..., None] * COPPER * (0.04 + 0.16 * sweep)
    vignette = np.clip(1 - (X ** 2 * 2.4 + (Y - 0.48) ** 2 * 1.55), 0.23, 1)
    light *= vignette[..., None]
    bg = Image.fromarray(np.uint8(np.clip(light, 0, 255))).resize(SIZE, Image.Resampling.BICUBIC)
    if macro:
        return bg.filter(ImageFilter.GaussianBlur(9))
    return bg


def layout(t):
    if t < 6:
        move = ease(1.0, 5.9, t)
        return 0.51 - 0.02 * move, 0.717, 0.44 + 0.075 * move
    if t < 8:
        move = ease(6, 8, t)
        return 0.53 - 0.05 * move, 1.18 - 0.03 * move, 1.02 + 0.035 * move
    move = ease(8, 10, t)
    return 0.5, 0.69, 0.52 - 0.024 * move


def star_points():
    rng = np.random.default_rng(730)
    return [
        (rng.uniform(0, 1), rng.uniform(0.12, 0.8), rng.uniform(0, math.tau),
         rng.uniform(0.5, 2.5), rng.uniform(0.009, 0.039))
        for _ in range(68)
    ]


STARS = star_points()


def particles(frame, t, exposure):
    layer = Image.new("RGBA", SIZE)
    draw = ImageDraw.Draw(layer)
    for nx, ny, phase, radius, drift in STARS:
        x = ((nx + drift * t + 0.018 * math.sin(phase + t * 0.6)) % 1) * SIZE[0]
        y = (ny - t * drift * 0.4) * SIZE[1]
        weight = max(0, math.sin(phase + t * 1.25))
        opacity = int(70 * weight * exposure)
        draw.ellipse(
            (x - radius, y - radius, x + radius, y + radius),
            fill=(203, 221, 217, opacity),
        )
    frame.alpha_composite(layer.filter(ImageFilter.GaussianBlur(1.1)))


def product_layer(product, height, t, exposure):
    width = round(height * product.width / product.height)
    cutout = product.resize((width, height), Image.Resampling.LANCZOS)
    # Protect the original alpha and use multiplicative light on the photographed surface.
    sweep = (ease(3.28, 3.59, t) - ease(4.05, 4.66, t)) * 0.20
    coordinate = np.linspace(0, 1, width, dtype=np.float32)
    beam = gaussian((coordinate - ((t - 3.12) / 1.15)) / 0.19)
    brightness = np.clip(0.085 + 0.96 * exposure + sweep * beam, 0, 1.25)
    if sweep == 0:
        table = [min(255, int(value * brightness[0])) for value in range(256)]
        return cutout.point(table * 3 + list(range(256)))
    pixels = np.array(cutout)
    pixels[:, :, :3] = np.uint8(np.clip(pixels[:, :, :3] * brightness[None, :, None], 0, 255))
    return Image.fromarray(pixels)


def reflection(frame, cutout, x, floor, exposure):
    depth = max(1, round(cutout.height * 0.25))
    reflected = ImageOps.flip(cutout).resize((cutout.width, depth), Image.Resampling.BILINEAR)
    fade = np.linspace(1, 0, depth, dtype=np.float32) ** 2
    alpha = np.array(reflected.getchannel("A"), dtype=np.float32)
    alpha *= fade[:, None] * 0.18 * exposure
    reflected.putalpha(Image.fromarray(np.uint8(alpha)))
    frame.alpha_composite(reflected.filter(ImageFilter.GaussianBlur(7)), (x, floor))


def draw_plinth(frame, center, floor, product_width, exposure):
    width = min(840, max(590, round(product_width * 1.48)))
    depth, rise = 105, 141
    left = center - width // 2
    top = floor - depth // 2
    display = Image.new("RGBA", (width, depth + rise))
    edge = Image.new("RGBA", display.size)
    shape = Image.new("L", display.size)
    mask = ImageDraw.Draw(shape)
    mask.rectangle((0, depth // 2, width - 1, rise + depth // 2), fill=255)
    mask.ellipse((0, rise, width - 1, rise + depth - 1), fill=255)
    x = np.linspace(0, 1, width, dtype=np.float32)
    y = np.linspace(0, 1, depth + rise, dtype=np.float32)
    highlight = gaussian((x - 0.26) / 0.24)[None, :] * (1 - y[:, None] * 0.62)
    tone = np.array([7, 11, 14]) + highlight[..., None] * np.array([41, 51, 55])
    display.paste(Image.fromarray(np.uint8(tone)), (0, 0))
    display.putalpha(shape)
    outline = ImageDraw.Draw(edge)
    outline.ellipse((0, 0, width - 1, depth - 1), fill=(24, 33, 37, 255),
                    outline=(98, 79, 58, 244), width=3)
    outline.arc((2, 3, width - 3, depth - 2), 187, 324, fill=(128, 148, 154, 250), width=2)
    display.alpha_composite(edge)
    contact = Image.new("RGBA", display.size)
    span = min(product_width * 0.47, width * 0.38)
    ImageDraw.Draw(contact).ellipse((width / 2 - span, depth / 2 - 7,
                                    width / 2 + span, depth / 2 + 19),
                                   fill=(2, 4, 5, 215))
    display.alpha_composite(contact.filter(ImageFilter.GaussianBlur(7)))
    display.putalpha(display.getchannel("A").point(lambda p: round(p * (0.18 + 0.82 * exposure))))
    frame.alpha_composite(display, (left, top))


def typography(product_name, descriptor, y_offset=0):
    layer = Image.new("RGBA", SIZE)
    draw = ImageDraw.Draw(layer)
    title = ImageFont.truetype(str(FONTS / "DejaVuSerif.ttf"), 78)
    caption = ImageFont.truetype(str(FONTS / "DejaVuSans.ttf"), 24)
    draw.text((540, 1430 + y_offset), product_name, font=title, fill=(234, 229, 212, 255), anchor="mm")
    draw.line((466, 1499 + y_offset, 614, 1499 + y_offset), fill=(167, 138, 92, 228), width=1)
    draw.text(
        (540, 1544 + y_offset), " ".join(descriptor),
        font=caption, fill=(207, 202, 183, 255), anchor="mm",
    )
    return layer


def frame_at(product, title, t, plinth=False):
    hero_x, floor, height = layout(t)
    macro = 6 <= t < 8
    exposure = 0.11 + 0.89 * ease(1.38, 3.37, t)
    frame = stage(t, hero_x - 0.5, floor, exposure, macro).convert("RGBA")
    cutout = product_layer(product, round(height * SIZE[1]), t, exposure)
    x = round(hero_x * SIZE[0] - cutout.width / 2)
    bottom = round(floor * SIZE[1])
    if not macro:
        if plinth:
            draw_plinth(frame, round(hero_x * SIZE[0]), bottom, cutout.width, exposure)
        else:
            reflection(frame, cutout, x, bottom, exposure)
    frame.alpha_composite(cutout, (x, bottom - cutout.height))
    particles(frame, t, exposure * (1 - 0.84 * ease(8, 8.7, t)))
    if t > 8.05:
        typography_layer = title.copy()
        opacity = ease(8.05, 8.72, t)
        typography_layer.putalpha(title.getchannel("A").point(lambda p: round(opacity * p)))
        frame.alpha_composite(typography_layer)
    return frame.convert("RGB")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("product", type=Path, help="RGBA product cutout from perfume_fixture.py")
    parser.add_argument("--title", default="FORM 07", help="Closing product name")
    parser.add_argument("--descriptor", default="EXTRAIT DE PARFUM", help="Closing product descriptor")
    parser.add_argument("--plinth", action="store_true", help="Use an illuminated display plinth")
    parser.add_argument("--audio", type=Path, help="10-second PCM mix")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--still", type=float, help="Render the given second as a PNG instead")
    args = parser.parse_args()
    with Image.open(args.product) as art:
        product = art.convert("RGBA")
    bounds = product.getbbox()
    if not bounds:
        raise ValueError("Product image has an empty alpha matte")
    product = product.crop(bounds)
    title = typography(args.title, args.descriptor, 205 if args.plinth else 0)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    if args.still is not None:
        if not 0 <= args.still < DURATION:
            parser.error("--still must be between 0 and 10 seconds")
        frame_at(product, title, args.still, args.plinth).save(args.output)
        return
    if not args.audio or not args.audio.is_file():
        parser.error("--audio is required for a video export")
    ffmpeg = [
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
        "-f", "rawvideo", "-pixel_format", "rgb24", "-video_size", "1080x1920",
        "-framerate", str(FPS), "-i", "-", "-i", str(args.audio),
        "-map", "0:v:0", "-map", "1:a:0", "-af", "apad",
        "-c:v", "libx264", "-threads", "2", "-crf", "17", "-preset", "fast",
        "-vf", "scale=out_color_matrix=bt709,format=yuv420p",
        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t", str(DURATION),
        "-movflags", "+faststart",
        "-metadata", f"title={args.title} — Dark Reveal art-direction reference",
        str(args.output),
    ]
    with subprocess.Popen(ffmpeg, stdin=subprocess.PIPE) as encoder:
        assert encoder.stdin is not None
        for index in range(FPS * DURATION):
            encoder.stdin.write(frame_at(product, title, index / FPS, args.plinth).tobytes())
        encoder.stdin.close()
        if encoder.wait() != 0:
            raise RuntimeError("FFmpeg failed to encode the reference")


if __name__ == "__main__":
    main()
