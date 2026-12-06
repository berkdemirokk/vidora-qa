"""Generate five controlled synthetic perfume inputs from one original model."""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

CONDITIONS = {
    "phone-style": ((1080, 1440), (166, 151, 132), (0.59, 0.53), 0.63, -5, 0.94, 3.1),
    "clean-studio": ((1200, 1600), (202, 202, 197), (0.5, 0.51), 0.69, 0, 1.0, 0.0),
    "complex-background": ((1200, 1600), (98, 103, 86), (0.45, 0.54), 0.64, 2, 1.02, 1.7),
    "low-light": ((1080, 1440), (34, 26, 30), (0.52, 0.52), 0.67, -2, 0.42, 5.1),
    "high-resolution": ((2600, 3600), (183, 184, 186), (0.5, 0.51), 0.60, 0, 1.02, 0.0),
}


def background(size, tint, condition):
    x, y = np.meshgrid(
        np.linspace(-0.5, 0.5, 200, dtype=np.float32),
        np.linspace(0, 1, 250, dtype=np.float32),
    )
    grad = 0.72 + 0.44 * np.exp(-((x + 0.25) ** 2 * 2.4 + (y - 0.24) ** 2 * 2.6))
    pixels = np.array(tint)[None, None, :] * grad[:, :, None]
    frame = Image.fromarray(np.uint8(np.clip(pixels, 0, 255))).convert("RGBA")
    draw = ImageDraw.Draw(frame)
    if condition == "phone-style":
        draw.polygon([(0, 163), (200, 184), (200, 250), (0, 250)], fill=(141, 127, 109))
        draw.line((0, 180, 200, 210), fill=(115, 104, 87), width=2)
    if condition == "complex-background":
        draw.rectangle((0, 145, 200, 250), fill=(139, 116, 90))
        draw.ellipse((96, 107, 230, 250), fill=(165, 151, 122))
        draw.rounded_rectangle((124, 69, 173, 191), 8, fill=(49, 70, 61))
        draw.rounded_rectangle((137, 53, 161, 75), 4, fill=(83, 120, 101))
        draw.rectangle((18, 34, 69, 153), fill=(65, 50, 46))
        draw.rectangle((24, 41, 65, 148), fill=(104, 73, 61))
        for i in range(6):
            draw.ellipse((2 + i * 24, 48 - i * 4, 38 + i * 24, 65 - i * 4), fill=(130, 135, 106))
    return frame.filter(ImageFilter.GaussianBlur(1.6)).resize(size, Image.Resampling.BICUBIC)


def place(product, condition):
    size, tint, center, scale, angle, brightness, grain = CONDITIONS[condition]
    frame = background(size, tint, condition)
    height = round(size[1] * scale)
    cutout = product.resize((round(product.width * height / product.height), height), Image.Resampling.LANCZOS)
    cutout = cutout.rotate(angle, Image.Resampling.BICUBIC, expand=True)
    rgb = ImageEnhance.Brightness(cutout).enhance(brightness)
    rgb.putalpha(cutout.getchannel("A"))
    x = round(size[0] * center[0] - cutout.width / 2)
    y = round(size[1] * center[1] - cutout.height / 2)
    shadow = Image.new("RGBA", size)
    floor = y + cutout.height
    ImageDraw.Draw(shadow).ellipse(
        (x - 0.05 * cutout.width, floor - 0.05 * height, x + 1.1 * cutout.width, floor + 0.01 * height),
        fill=(12, 8, 4, 110),
    )
    frame.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(size[0] * 0.028)))
    frame.alpha_composite(rgb, (x, y))
    frame = frame.convert("RGB")
    if grain:
        rng = np.random.default_rng(407)
        pixels = np.asarray(frame, dtype=np.float32) + rng.normal(0, grain, (*size[::-1], 1))
        frame = Image.fromarray(np.uint8(np.clip(pixels, 0, 255)))
    return frame


def load_cutout(path):
    with Image.open(path) as source:
        product = source.convert("RGBA")
    bounds = product.getbbox()
    if not bounds:
        raise ValueError(f"Empty cutout: {path}")
    return product.crop(bounds)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--high-resolution-source", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    base = load_cutout(args.source)
    high = load_cutout(args.high_resolution_source)
    high_height = round(CONDITIONS["high-resolution"][0][1] * CONDITIONS["high-resolution"][3])
    if high.height < high_height:
        parser.error("High-resolution fixture would upscale its source")
    args.output.mkdir(parents=True, exist_ok=True)
    fixtures = []
    for condition in CONDITIONS:
        product = high if condition == "high-resolution" else base
        image = place(product, condition)
        quality = 81 if condition == "phone-style" else 93
        destination = args.output / f"perfume-{condition}.jpg"
        image.save(destination, quality=quality, optimize=True)
        fixtures.append({
            "file": destination.name,
            "condition": condition,
            "width": image.width,
            "height": image.height,
            "sha256": hashlib.sha256(destination.read_bytes()).hexdigest(),
        })
    manifest = {
        "category": "perfume",
        "source": "Original synthetic FORM 07 bottle model and composite set created for Vidora",
        "source_script": "tools/vidora2/perfume_fixture.py",
        "third_party_photo_assets": [],
        "typography_license": "https://dejavu-fonts.github.io/License.html",
        "fixtures": fixtures,
    }
    (args.output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    main()
